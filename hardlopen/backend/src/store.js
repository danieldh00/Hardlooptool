const fs = require('fs');
const path = require('path');
const { sanitizeTraining, cleanText, isDate, KINDS } = require('../../frontend/js/workout');
const { cleanLog } = require('../../frontend/js/stats');

// Opslag als JSON-bestand in /data (de add-on-opslag die Supervisor
// meeneemt in back-ups). Standalone met DATABASE_URL gaat dezelfde data naar
// PostgreSQL (zie pgStore.js); validatie en merge-regels zijn voor beide
// gelijk en staan hier.
//
// Synchronisatie is "laatste wijziging wint" per record op `updatedAt`
// (door de client gezet, in ms). Verwijderen is een tombstone
// (`deleted: true`), zodat een verwijdering op het ene toestel ook op een
// toestel doorkomt dat op dat moment offline was.

const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const MAX_TRAININGS = 500;
const MAX_HISTORY = 5000;
const MAX_PROFILE = 1;
// Het profiel is één record met een vast id.
const PROFILE_ID = 'athlete';

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  err.code = 'invalid_request';
  return err;
}

function checkMeta(input) {
  if (!input || typeof input !== 'object') throw badRequest('Ongeldig record');
  if (!ID_RE.test(String(input.id))) throw badRequest('Ongeldig id');
  const updatedAt = Number(input.updatedAt);
  // Niet verder dan een dag in de toekomst: anders kan één toestel met een
  // verkeerde klok een record voorgoed "vastzetten".
  if (!Number.isFinite(updatedAt) || updatedAt <= 0 || updatedAt > Date.now() + 24 * 3600 * 1000) {
    throw badRequest('Ongeldige updatedAt');
  }
  return { id: String(input.id), updatedAt: Math.round(updatedAt) };
}

function cleanTraining(input) {
  const meta = checkMeta(input);
  if (input.deleted) return { ...meta, deleted: true };
  return { ...meta, ...sanitizeTraining(input) };
}

function cleanHistory(input) {
  const meta = checkMeta(input);
  if (input.deleted) return { ...meta, deleted: true };
  const startedAt = Number(input.startedAt);
  const elapsed = Math.round(Number(input.elapsed));
  const planned = Math.round(Number(input.planned));
  if (!Number.isFinite(startedAt) || startedAt <= 0) throw badRequest('Ongeldige starttijd');
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > 24 * 3600) throw badRequest('Ongeldige duur');
  if (!Number.isFinite(planned) || planned < 0 || planned > 24 * 3600) throw badRequest('Ongeldige geplande duur');
  // Loopdagboek (gevoel, pijn, notitie); null = niet ingevuld.
  let log;
  try {
    log = cleanLog(input, cleanText);
  } catch (err) {
    throw badRequest(err.message);
  }
  return {
    ...meta,
    trainingId: ID_RE.test(String(input.trainingId)) ? String(input.trainingId) : null,
    name: cleanText(input.name || 'Training', 80) || 'Training',
    startedAt: Math.round(startedAt),
    elapsed,
    planned,
    completed: Boolean(input.completed),
    ...log,
    // Progressie (sinds 0.6): afstand en gemiddelde hartslag, handmatig of
    // van het horloge; null = niet ingevuld.
    distance: optionalInt(input.distance, 100, 200000, 'afstand'),
    avgHr: optionalInt(input.avgHr, 60, 230, 'gemiddelde hartslag'),
    // Analyse (sinds 0.9): echte stapgrenzen uit de app.
    stepLog: cleanStepLog(input.stepLog),
    // Sinds 0.11: vaste koppeling met een activiteit (Strava/Health), als
    // een loopje met de hand aan een training is gekoppeld.
    activityId: ID_RE.test(String(input.activityId ?? '')) ? String(input.activityId) : null,
  };
}

function optionalInt(value, min, max, label) {
  if (value === null || value === undefined || value === '') return null;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < min || n > max) throw badRequest(`Ongeldige ${label}`);
  return n;
}

// Profiel van de loper (sinds 0.5): racetijd voor de zones (VDOT),
// hartslag, wedstrijddoel en voorkeuren voor het schema op maat. Elk veld is
// optioneel (null = niet ingevuld).
const PROFILE_INTS = {
  raceDistance: [400, 100000],
  raceTime: [60, 24 * 3600],
  maxHr: [120, 230],
  restHr: [30, 110],
  goalDistance: [400, 100000],
  goalTime: [60, 24 * 3600],
  daysPerWeek: [2, 6],
};

function cleanProfile(input) {
  const meta = checkMeta(input);
  if (input.deleted) return { ...meta, deleted: true };
  const out = { ...meta };
  for (const [key, [min, max]] of Object.entries(PROFILE_INTS)) {
    const v = input[key];
    if (v === null || v === undefined || v === '') {
      out[key] = null;
      continue;
    }
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw badRequest(`Ongeldige waarde voor ${key}`);
    out[key] = n;
  }
  for (const key of ['raceDate', 'goalDate']) {
    const v = input[key];
    if (v === null || v === undefined || v === '') out[key] = null;
    else if (isDate(v)) out[key] = v;
    else throw badRequest(`Ongeldige datum voor ${key}`);
  }
  out.goalName = cleanText(input.goalName, 60) || null;
  // Schema dat de loper nu volgt (sinds 0.10): id uit PROGRAMS, 'custom'
  // (schema op maat) of null (geen keuze: alles tonen). Alleen de vorm wordt
  // gecontroleerd, zodat een later verdwenen schema de sync niet breekt.
  const program = input.activeProgram;
  if (program === null || program === undefined || program === '') out.activeProgram = null;
  else if (typeof program === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(program)) out.activeProgram = program;
  else throw badRequest('Ongeldige waarde voor activeProgram');
  return out;
}

// Strava-activiteiten (sinds 0.5): alleen de server schrijft ze (bij het
// ophalen uit Strava); clients krijgen ze via de snapshot, alleen-lezen.
const MAX_ACTIVITIES = 10000;

const num = (v, digits = 1) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.round(Number(v) * 10 ** digits) / 10 ** digits : null);

function cleanActivity(input) {
  const meta = checkMeta(input);
  if (input.deleted) return { ...meta, deleted: true };
  const startedAt = Number(input.startedAt);
  if (!Number.isFinite(startedAt) || startedAt <= 0) throw badRequest('Ongeldige starttijd');
  return {
    ...meta,
    source: 'strava',
    name: cleanText(input.name || 'Loopje', 120) || 'Loopje',
    sport: cleanText(input.sport, 30) || 'Run',
    startedAt: Math.round(startedAt),
    distance: num(input.distance, 0), // m
    movingTime: num(input.movingTime, 0), // s
    elapsedTime: num(input.elapsedTime, 0), // s
    elevation: num(input.elevation, 0), // m
    avgHr: num(input.avgHr, 0),
    maxHr: num(input.maxHr, 0),
    gearId: input.gearId ? cleanText(input.gearId, 40) : null,
    // Sinds 0.9: herkomst, rondes, snelste stukken en of de per-seconde
    // data (streams) is opgehaald ('ok', 'none' = Strava heeft er geen).
    ...(input.source === 'health' ? { source: 'health' } : {}),
    laps: cleanLaps(input.laps),
    bestEfforts: cleanEfforts(input.bestEfforts),
    detail: ['ok', 'none'].includes(input.detail) ? input.detail : null,
  };
}

function cleanLaps(laps) {
  if (!Array.isArray(laps) || !laps.length) return null;
  return laps.slice(0, 300).map((l) => ({
    start: num(l?.start, 0) ?? 0,
    end: num(l?.end, 0) ?? 0,
    distance: num(l?.distance, 0) ?? 0,
    name: l?.name ? cleanText(l.name, 40) : null,
  }));
}

function cleanEfforts(input) {
  if (!input || typeof input !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    const meters = Number(k);
    const sec = Math.round(Number(v));
    if (Number.isInteger(meters) && meters >= 100 && meters <= 100000 && Number.isFinite(sec) && sec > 0 && sec < 24 * 3600) out[meters] = sec;
  }
  return Object.keys(out).length ? out : null;
}

// Stappenlogboek van een loopje uit de app (sinds 0.9): de gelopen stappen
// en de momenten waarop de klok liep/stilstond, zodat de analyse de echte
// stapgrenzen kent. Zie Analysis.stepLogFromRun.
const STEP_KINDS = new Set(Object.keys(KINDS));

function cleanStepLog(input) {
  if (input === null || input === undefined) return null;
  if (typeof input !== 'object' || !Array.isArray(input.steps) || !Array.isArray(input.marks)) throw badRequest('Ongeldig stappenlogboek');
  if (input.steps.length > 300 || input.marks.length > 400) throw badRequest('Stappenlogboek te groot');
  const steps = input.steps.map((x) => {
    const duration = Math.round(Number(x?.duration));
    if (!STEP_KINDS.has(x?.kind) || !Number.isFinite(duration) || duration < 1 || duration > 6 * 3600) throw badRequest('Ongeldige stap in stappenlogboek');
    const out = { kind: x.kind, duration };
    if (x.label) out.label = cleanText(x.label, 60);
    if (x.distance) out.distance = optionalInt(x.distance, 10, 100000, 'stapafstand');
    if (x.target) out.target = cleanText(x.target, 20);
    if (Number.isInteger(x.rep) && Number.isInteger(x.reps) && x.rep >= 1 && x.reps <= 100) {
      out.rep = x.rep;
      out.reps = x.reps;
    }
    return out;
  });
  const marks = input.marks.map((m) => {
    if (!Array.isArray(m) || m.length !== 3) throw badRequest('Ongeldig moment in stappenlogboek');
    const [wall, el, running] = m.map(Number);
    if (!Number.isFinite(wall) || wall <= 0 || !Number.isFinite(el) || Math.abs(el) > 24 * 3600 * 1000) throw badRequest('Ongeldig moment in stappenlogboek');
    return [Math.round(wall), Math.round(el), running ? 1 : 0];
  });
  return { steps, marks };
}

// Per opslagcollectie: hoe een record wordt opgeschoond en hoeveel er mogen
// zijn. Gedeeld door de JSON- en de Postgres-opslag en door de admin-API.
const STORE_COLLECTIONS = {
  trainings: { clean: cleanTraining, limit: MAX_TRAININGS },
  history: { clean: cleanHistory, limit: MAX_HISTORY },
  profile: { clean: cleanProfile, limit: MAX_PROFILE },
  activities: { clean: cleanActivity, limit: MAX_ACTIVITIES, serverOnly: true },
};

function httpError(status, code, message, extra = {}) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function collectionDef(name) {
  const def = STORE_COLLECTIONS[name];
  if (!def) throw httpError(404, 'not_found', 'Onbekende collectie');
  return def;
}

// Een wijziging vanaf de server (admin-API) moet altijd "nieuwer" zijn dan
// wat er ligt, ook als een toestel met een voorlopende klok het record
// eerder schreef: anders gooit de PWA hem bij de volgende sync weg.
function nextVersion(existing, now = Date.now()) {
  return Math.max(now, existing ? existing.updatedAt + 1 : 0);
}

function checkVersion(existing, ifMatch) {
  if (ifMatch === undefined || ifMatch === null) throw httpError(428, 'precondition_required', 'If-Match met de versie is verplicht');
  if (Number(ifMatch) !== existing.updatedAt) {
    throw httpError(412, 'version_conflict', 'Het record is intussen gewijzigd', { current: existing });
  }
}

// Bouwt het nieuwe record voor upsert(); `existing` is wat er nu ligt (of
// null). Validatie loopt via dezelfde clean-functies als /api/sync.
function prepareUpsert(name, input, existing, { create = false, ifMatch } = {}) {
  const def = collectionDef(name);
  if (create) {
    if (existing) throw httpError(409, 'conflict', 'Er bestaat al een record met dit id');
  } else {
    if (!existing || existing.deleted) throw httpError(404, 'not_found', 'Record niet gevonden');
    checkVersion(existing, ifMatch);
  }
  // eslint-disable-next-line no-unused-vars
  const { deleted, changedAt, ...rest } = input || {};
  return def.clean({ ...rest, id: input?.id, updatedAt: nextVersion(existing) });
}

function prepareRemove(name, id, existing, { ifMatch } = {}) {
  collectionDef(name);
  if (!existing || existing.deleted) throw httpError(404, 'not_found', 'Record niet gevonden');
  checkVersion(existing, ifMatch);
  return { id, updatedAt: nextVersion(existing), deleted: true };
}

// `changedAt` is de servertijd (ms) van de laatste wijziging, strikt
// oplopend per opslag. `updatedAt` komt van de klok van het toestel en een
// toestel dat offline was kan een oudere waarde insturen; wie "alles sinds
// X" wil ophalen (het dashboard) moet dus op changedAt filteren.
const changedAtOf = (r) => r.changedAt || r.updatedAt;

function compareChanged(a, b) {
  return changedAtOf(a) - changedAtOf(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function createStore(dataDir) {
  const file = path.join(dataDir, 'hardlopen.json');
  let state = { trainings: {}, history: {}, profile: {}, activities: {} };
  let meta = {};
  const metaFile = path.join(dataDir, 'integrations.json');
  let lastChange = 0;

  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    state = { trainings: parsed.trainings || {}, history: parsed.history || {}, profile: parsed.profile || {}, activities: parsed.activities || {} };
  } catch (err) {
    if (err.code !== 'ENOENT') {
      // Kapot bestand niet stil overschrijven: apart zetten voor handmatig herstel.
      const backup = `${file}.corrupt-${Date.now()}`;
      console.error(`Kon ${file} niet lezen (${err.message}); bewaard als ${backup}`);
      try {
        fs.renameSync(file, backup);
      } catch {
        /* niets meer aan te doen */
      }
    }
  }

  try {
    meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  } catch {
    meta = {};
  }

  for (const coll of Object.values(state)) for (const r of Object.values(coll)) lastChange = Math.max(lastChange, changedAtOf(r));

  function stamp(record) {
    lastChange = Math.max(Date.now(), lastChange + 1);
    return { ...record, changedAt: lastChange };
  }

  function persist() {
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state));
    fs.renameSync(tmp, file); // atomisch: nooit een half geschreven bestand
  }

  function mergeInto(collection, records, limit) {
    let changed = false;
    for (const record of records) {
      const existing = collection[record.id];
      if (existing && existing.updatedAt >= record.updatedAt) continue;
      if (!existing && Object.keys(collection).length >= limit) throw badRequest('Maximum aantal records bereikt');
      collection[record.id] = stamp(record);
      changed = true;
    }
    return changed;
  }

  // Past de wijzigingen van een client toe en geeft de volledige, actuele
  // stand terug (inclusief tombstones, zodat de client ze kan verwerken).
  // Eerst alles valideren, dan pas toepassen: een ongeldig record in de
  // batch laat de opslag ongewijzigd.
  // Zelfde interface als pgStore: alles async.
  async function sync(body) {
    const { trainings, history, profile } = validateBatch(body);
    const changedT = mergeInto(state.trainings, trainings, MAX_TRAININGS);
    const changedH = mergeInto(state.history, history, MAX_HISTORY);
    const changedP = mergeInto(state.profile, profile, MAX_PROFILE);
    if (changedT || changedH || changedP) persist();
    return snapshot();
  }

  async function snapshot() {
    return {
      trainings: Object.values(state.trainings),
      history: Object.values(state.history),
      profile: Object.values(state.profile),
      activities: Object.values(state.activities),
      serverTime: Date.now(),
    };
  }

  // Records die alleen de server schrijft (Strava-activiteiten): zelfde
  // merge-regel, maar zonder versiecontrole.
  async function putServer(name, records) {
    const def = collectionDef(name);
    const cleaned = dedupe(records.map(def.clean));
    if (mergeInto(state[name], cleaned, def.limit)) persist();
  }

  // Geheime instellingen van koppelingen (versleuteld door de aanroeper),
  // niet in de snapshot en niet in de admin-API. Apart bestand, alleen
  // leesbaar voor de eigenaar.
  async function getMeta(key) {
    return Object.prototype.hasOwnProperty.call(meta, key) ? meta[key] : null;
  }

  async function setMeta(key, value) {
    if (value === null || value === undefined) delete meta[key];
    else meta[key] = String(value);
    fs.mkdirSync(dataDir, { recursive: true });
    const tmp = `${metaFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(meta), { mode: 0o600 });
    fs.renameSync(tmp, metaFile);
  }

  // Per-seconde data per activiteit (sinds 0.9): groot, dus niet in
  // hardlopen.json en niet in de snapshot, maar één bestand per activiteit.
  const streamDir = path.join(dataDir, 'streams');

  async function getStream(id) {
    if (!ID_RE.test(String(id))) return null;
    try {
      return JSON.parse(fs.readFileSync(path.join(streamDir, `${id}.json`), 'utf8'));
    } catch {
      return null;
    }
  }

  async function putStream(id, data) {
    if (!ID_RE.test(String(id))) throw badRequest('Ongeldig id');
    fs.mkdirSync(streamDir, { recursive: true });
    const file = path.join(streamDir, `${id}.json`);
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  }

  // --- Losse records (admin-API) ---------------------------------------
  // Synchroon onder de motorkap: tussen lezen, versie controleren en
  // wegschrijven zit geen await, dus geen race met een gelijktijdige sync.

  async function get(name, id) {
    collectionDef(name);
    return state[name][id] || null;
  }

  function write(name, record) {
    const def = collectionDef(name);
    const coll = state[name];
    if (!coll[record.id] && Object.keys(coll).length >= def.limit) throw badRequest('Maximum aantal records bereikt');
    coll[record.id] = stamp(record);
    persist();
    return coll[record.id];
  }

  async function upsert(name, input, opts = {}) {
    collectionDef(name);
    const record = prepareUpsert(name, input, state[name][input?.id] || null, opts);
    return write(name, record);
  }

  async function remove(name, id, opts = {}) {
    collectionDef(name);
    return write(name, prepareRemove(name, id, state[name][id] || null, opts));
  }

  // Op changedAt + id, oplopend, inclusief tombstones. `since` is inclusief;
  // `after` ({ changedAt, id }) is de cursor van de vorige pagina.
  async function list(name, { since = 0, after = null, limit = 100 } = {}) {
    collectionDef(name);
    const items = Object.values(state[name])
      .filter((r) => changedAtOf(r) >= since && (!after || compareChanged(r, after) > 0))
      .sort(compareChanged);
    return { items: items.slice(0, limit), more: items.length > limit, serverTime: Date.now() };
  }

  async function count(name) {
    collectionDef(name);
    return Object.values(state[name]).filter((r) => !r.deleted).length;
  }

  return { kind: 'json', sync, snapshot, get, list, count, upsert, remove, putServer, getMeta, setMeta, getStream, putStream, file, health: async () => true, close: async () => {} };
}

// Valideert een hele batch vooraf: één ongeldig record laat de opslag
// ongewijzigd. Geeft de opgeschoonde records terug.
function validateBatch({ trainings = [], history = [], profile = [] } = {}) {
  if (!Array.isArray(trainings) || !Array.isArray(history) || !Array.isArray(profile)) throw badRequest('Ongeldig verzoek');
  if (trainings.length > MAX_TRAININGS || history.length > MAX_HISTORY || profile.length > 5) throw badRequest('Te veel records in één keer');
  // Profiel altijd onder het vaste id, wat de client ook stuurt.
  const profiles = dedupe(profile.map((p) => cleanProfile({ ...p, id: PROFILE_ID })));
  return { trainings: dedupe(trainings.map(cleanTraining)), history: dedupe(history.map(cleanHistory)), profile: profiles };
}

// Hetzelfde id twee keer in één batch: alleen de nieuwste (hoogste
// updatedAt) houden. PostgreSQL weigert anders de hele upsert ("ON CONFLICT
// DO UPDATE command cannot affect row a second time").
function dedupe(records) {
  const byId = new Map();
  for (const record of records) {
    const existing = byId.get(record.id);
    if (!existing || record.updatedAt > existing.updatedAt) byId.set(record.id, record);
  }
  return [...byId.values()];
}

module.exports = {
  createStore,
  cleanTraining,
  cleanHistory,
  cleanProfile,
  cleanActivity,
  cleanStepLog,
  PROFILE_ID,
  PROFILE_INTS,
  validateBatch,
  badRequest,
  httpError,
  collectionDef,
  prepareUpsert,
  prepareRemove,
  changedAtOf,
  STORE_COLLECTIONS,
  MAX_TRAININGS,
  MAX_HISTORY,
  ID_RE,
};
