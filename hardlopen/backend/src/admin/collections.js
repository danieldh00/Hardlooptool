const crypto = require('crypto');
const Workout = require('../../../frontend/js/workout');
const Stats = require('../../../frontend/js/stats');
const Zones = require('../../../frontend/js/zones');
const { httpError, changedAtOf, ID_RE } = require('../store');

// Register van de collecties in de admin-API. Eén bron van waarheid:
// /meta, openapi.json, validatie van de invoer en de routes worden hier
// allemaal uit afgeleid. Een nieuwe entiteit = één blok in COLLECTIONS.
//
// Versiebeleid (zie DOCS.md): een veld of collectie toevoegen = minor
// (CONTRACT_VERSION 1.x.0). Een veld verwijderen, hernoemen of van type
// veranderen = nieuwe major onder /api/admin/v2; v1 blijft dan een tijd
// naast v2 bestaan.
const CONTRACT_VERSION = '1.8.0';

// Vaste lijst; uitbreiden = minor-versie.
const FIELD_TYPES = ['text', 'textarea', 'number', 'integer', 'boolean', 'datetime', 'duration', 'enum', 'reference', 'json'];

const { LIMITS } = Workout;

// --- Gedeelde schema's (JSON Schema, voor velden van type json) -------------

// Afgeleid van KINDS en LIMITS in workout.js, zodat het schema meeloopt met
// de validatie in sanitizeTraining.
function trainingItemsSchema() {
  const step = {
    type: 'object',
    required: ['type', 'kind', 'duration'],
    additionalProperties: false,
    properties: {
      type: { const: 'step' },
      kind: { type: 'string', enum: Object.keys(Workout.KINDS), description: 'Soort stap' },
      duration: { type: 'integer', minimum: LIMITS.minStep, maximum: LIMITS.maxStep, description: 'Duur in seconden' },
      label: { type: 'string', maxLength: LIMITS.labelLength },
      target: { type: 'string', enum: Object.keys(Workout.TARGETS), description: 'Optioneel doeltempo (trainingszone)' },
    },
  };
  if (LIMITS.minDistance) {
    step.properties.distance = { type: 'integer', minimum: LIMITS.minDistance, maximum: LIMITS.maxDistance, description: 'Optioneel doel in meters' };
  }
  const repeat = {
    type: 'object',
    required: ['type', 'times', 'steps'],
    additionalProperties: false,
    properties: {
      type: { const: 'repeat' },
      times: { type: 'integer', minimum: 1, maximum: LIMITS.maxRepeat },
      steps: { type: 'array', minItems: 1, maxItems: LIMITS.maxInnerSteps, items: { $ref: '#/components/schemas/TrainingStep' } },
    },
  };
  return {
    TrainingStep: step,
    TrainingRepeat: repeat,
    TrainingItems: {
      type: 'array',
      minItems: 1,
      maxItems: LIMITS.maxItems,
      description: `Stappen en herhaalblokken (één niveau diep), samen maximaal ${LIMITS.maxTotal / 3600} uur`,
      items: { oneOf: [{ $ref: '#/components/schemas/TrainingStep' }, { $ref: '#/components/schemas/TrainingRepeat' }] },
    },
  };
}

function programTrainingsSchema() {
  return {
    BestEfforts: { type: ['object', 'null'], additionalProperties: { type: 'integer', minimum: 1 }, description: 'Sleutel = afstand in meters (400, 1000, 3000, 5000, 10000, 21098), waarde = snelste tijd in seconden' },
  ProgramTrainings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          presetId: { type: 'string' },
          trainingId: { type: 'string', description: "Zoals in history.trainingId: 'preset-<presetId>'" },
          week: { type: 'integer' },
          session: { type: 'integer' },
          name: { type: 'string' },
          summary: { type: 'string' },
          totalDuration: { type: 'integer', description: 'Seconden' },
          completed: { type: 'boolean' },
          completedAt: { type: ['integer', 'null'], description: 'Epoch ms van het laatste afgeronde loopje' },
        },
      },
    },
  };
}

// --- Hulpfuncties -----------------------------------------------------------

function badField(field, message) {
  return httpError(400, 'invalid_request', `Veld '${field.name}' ${message}`);
}

// Controleert alleen het type volgens het contract; de inhoudelijke
// validatie (grenzen, verplichte stappen) blijft in store/workout.js.
function checkType(field, value) {
  if (value === null && !field.required && field.type !== 'boolean') return;
  switch (field.type) {
    case 'text':
    case 'textarea':
    case 'reference':
      if (typeof value !== 'string') throw badField(field, 'moet tekst zijn');
      if (field.maxLength && value.length > field.maxLength) throw badField(field, `mag maximaal ${field.maxLength} tekens zijn`);
      // Zelfde regel als de opslag (store.js); anders zou een ongeldige
      // verwijzing daar stil null worden terwijl de API 200 geeft.
      if (field.type === 'reference' && !ID_RE.test(value)) throw badField(field, 'is geen geldig id');
      break;
    case 'boolean':
      if (typeof value !== 'boolean') throw badField(field, 'moet true of false zijn');
      break;
    case 'number':
    case 'integer':
    case 'datetime':
    case 'duration':
      if (typeof value !== 'number' || !Number.isFinite(value)) throw badField(field, 'moet een getal zijn');
      if (field.type !== 'number' && !Number.isInteger(value)) throw badField(field, 'moet een geheel getal zijn');
      if (field.min !== undefined && value < field.min) throw badField(field, `moet minstens ${field.min} zijn`);
      if (field.max !== undefined && value > field.max) throw badField(field, `mag hoogstens ${field.max} zijn`);
      break;
    case 'enum':
      if (!field.options.some((o) => o.value === value)) throw badField(field, 'heeft een onbekende waarde');
      break;
    default:
      break; // json: inhoud wordt door de opslaglaag gevalideerd
  }
}

// Neemt alleen velden met editable: true over; alle andere sleutels
// (id, version, berekende velden, onbekende velden) worden genegeerd. Zo
// kan het dashboard een opgehaald item ongewijzigd terugsturen.
function pickEditable(fields, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw httpError(400, 'invalid_request', 'Verwacht een JSON-object');
  const out = {};
  for (const field of fields) {
    if (!field.editable || !Object.prototype.hasOwnProperty.call(body, field.name)) continue;
    checkType(field, body[field.name]);
    out[field.name] = body[field.name];
  }
  return out;
}

const newId = () => crypto.randomBytes(12).toString('base64url');

function tombstone(record) {
  return { id: record.id, version: record.updatedAt, updatedAt: record.updatedAt, changedAt: changedAtOf(record), deleted: true };
}

function envelope(record, item) {
  return { id: record.id, version: record.updatedAt, updatedAt: record.updatedAt, changedAt: changedAtOf(record), ...item };
}

// Collectie die direct op een opslagcollectie (store.js / pgStore.js) zit.
function storeCollection({ name, toItem, fields, ...rest }) {
  const toApi = (record) => (record.deleted ? tombstone(record) : envelope(record, toItem(record)));
  // Ontdoet een opgeslagen record van de velden die de opslag zelf zet.
  // eslint-disable-next-line no-unused-vars
  const stripMeta = ({ id, updatedAt, changedAt, deleted, ...data }) => data;
  // Bij een versieconflict het huidige item in API-vorm meegeven.
  const withCurrent = (err) => {
    if (err.code === 'version_conflict' && err.current) err.current = toApi(err.current);
    throw err;
  };

  return {
    name,
    fields,
    writable: true,
    creatable: true,
    deletable: true,
    ...rest,
    async count({ store }) {
      return store.count(name);
    },
    async list({ store }, query) {
      const page = await store.list(name, query);
      return { ...page, items: page.items.map(toApi) };
    },
    async get({ store }, id) {
      const record = await store.get(name, id);
      return record ? toApi(record) : null;
    },
    async create({ store }, body) {
      const data = pickEditable(fields, body);
      return toApi(await store.upsert(name, { ...data, id: newId() }, { create: true }));
    },
    async update({ store }, id, body, ifMatch) {
      const data = pickEditable(fields, body);
      const existing = await store.get(name, id);
      if (!existing || existing.deleted) throw httpError(404, 'not_found', 'Record niet gevonden');
      // Bestaande velden behouden (ook velden die de API niet kent), dan
      // de bewerkte velden erover. Versiecontrole gebeurt atomisch in de opslag.
      return toApi(await store.upsert(name, { ...stripMeta(existing), ...data, id }, { ifMatch }).catch(withCurrent));
    },
    async remove({ store }, id, ifMatch) {
      await store.remove(name, id, { ifMatch }).catch(withCurrent);
    },
  };
}

// Collectie die alleen gelezen kan worden en uit andere data berekend wordt.
// `all(ctx)` geeft alle items (met changedAt); paginering gaat generiek.
function computedCollection({ all, ...rest }) {
  const sortKey = (a, b) => a.changedAt - b.changedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return {
    writable: false,
    creatable: false,
    deletable: false,
    ...rest,
    async count(ctx) {
      return (await all(ctx)).length;
    },
    async list(ctx, { since = 0, after = null, limit = 100 } = {}) {
      const items = (await all(ctx)).filter((i) => i.changedAt >= since && (!after || sortKey(i, after) > 0)).sort(sortKey);
      return { items: items.slice(0, limit), more: items.length > limit, serverTime: Date.now() };
    },
    async get(ctx, id) {
      return (await all(ctx)).find((i) => i.id === id) || null;
    },
  };
}

// --- Het register -----------------------------------------------------------

const COLLECTIONS = [
  storeCollection({
    name: 'trainings',
    label: 'Trainingen',
    titleField: 'name',
    fields: [
      { name: 'name', label: 'Naam', type: 'text', required: true, editable: true, maxLength: LIMITS.nameLength },
      { name: 'notes', label: 'Notities', type: 'textarea', editable: true, maxLength: LIMITS.notesLength },
      { name: 'items', label: 'Stappen', type: 'json', required: true, editable: true, schemaRef: '#/components/schemas/TrainingItems' },
      { name: 'totalDuration', label: 'Totale duur', type: 'duration', editable: false },
    ],
    toItem: (r) => ({ name: r.name, notes: r.notes || '', items: r.items, totalDuration: Workout.totalDuration(r) }),
  }),

  storeCollection({
    name: 'history',
    label: 'Geschiedenis',
    titleField: 'name',
    fields: [
      { name: 'name', label: 'Naam', type: 'text', editable: true, maxLength: 80 },
      { name: 'startedAt', label: 'Gestart', type: 'datetime', required: true, editable: true, min: 1 },
      { name: 'elapsed', label: 'Gelopen tijd', type: 'duration', required: true, editable: true, min: 0, max: 24 * 3600 },
      { name: 'planned', label: 'Geplande tijd', type: 'duration', required: true, editable: true, min: 0, max: 24 * 3600 },
      { name: 'completed', label: 'Afgerond', type: 'boolean', editable: true },
      {
        name: 'trainingId',
        label: 'Training',
        type: 'reference',
        collection: 'trainings',
        editable: true,
        maxLength: 64,
        description: "Id uit trainings, of 'preset-<presetId>' voor een voorbeeld- of schematraining (zie programs)",
      },
      // Loopdagboek (sinds contract 1.1.0); null = niet ingevuld.
      { name: 'rpe', label: 'Inspanning (RPE)', type: 'integer', editable: true, min: 1, max: 10, description: 'Ervaren inspanning 1-10, of null' },
      { name: 'note', label: 'Notitie', type: 'textarea', editable: true, maxLength: Stats.NOTE_LENGTH },
      {
        name: 'painArea',
        label: 'Pijn',
        type: 'enum',
        editable: true,
        options: Stats.PAIN_AREAS.map((a) => ({ value: a.value, label: a.label })),
        description: 'Plek van pijn of klachten, of null (geen pijn)',
      },
      { name: 'painLevel', label: 'Pijnscore', type: 'integer', editable: true, min: 1, max: 10, description: 'Alleen met painArea; 1-10' },
      // Progressie (sinds contract 1.5.0); null = niet ingevuld.
      { name: 'distance', label: 'Afstand (m)', type: 'integer', editable: true, min: 100, max: 200000, description: 'Gelopen afstand in meters, of null' },
      { name: 'avgHr', label: 'Gem. hartslag', type: 'integer', editable: true, min: 60, max: 230, description: 'Gemiddelde hartslag (slagen/min), of null' },
      // Sinds contract 1.8.0: met de hand gekoppelde activiteit.
      { name: 'activityId', label: 'Gekoppelde activiteit', type: 'text', editable: false, description: "Id uit activities (bijv. 'strava-123') als het loopje met de hand aan een training is gekoppeld, anders null" },
    ],
    toItem: (r) => ({
      name: r.name,
      startedAt: r.startedAt,
      elapsed: r.elapsed,
      planned: r.planned,
      completed: r.completed,
      trainingId: r.trainingId,
      rpe: r.rpe ?? null,
      note: r.note ?? null,
      painArea: r.painArea ?? null,
      painLevel: r.painLevel ?? null,
      distance: r.distance ?? null,
      avgHr: r.avgHr ?? null,
      activityId: r.activityId ?? null,
    }),
  }),

  // Profiel van de loper (sinds contract 1.2.0): één record met id 'athlete'.
  storeCollection({
    name: 'profile',
    label: 'Profiel',
    // Het profiel ontstaat in de app (id 'athlete'); via de API alleen wijzigen.
    creatable: false,
    deletable: false,
    titleField: 'goalName',
    fields: [
      { name: 'raceDistance', label: 'Wedstrijdafstand (m)', type: 'integer', editable: true, min: 400, max: 100000, description: 'Recente wedstrijd/tijdrit voor de zones (VDOT)' },
      { name: 'raceTime', label: 'Wedstrijdtijd', type: 'duration', editable: true, min: 60, max: 24 * 3600 },
      { name: 'raceDate', label: 'Wedstrijddatum', type: 'text', editable: true, maxLength: 10, description: 'JJJJ-MM-DD' },
      { name: 'maxHr', label: 'Max. hartslag', type: 'integer', editable: true, min: 120, max: 230 },
      { name: 'restHr', label: 'Rusthartslag', type: 'integer', editable: true, min: 30, max: 110 },
      { name: 'goalName', label: 'Doel', type: 'text', editable: true, maxLength: 60 },
      { name: 'goalDistance', label: 'Doelafstand (m)', type: 'integer', editable: true, min: 400, max: 100000 },
      { name: 'goalDate', label: 'Doeldatum', type: 'text', editable: true, maxLength: 10, description: 'JJJJ-MM-DD' },
      { name: 'goalTime', label: 'Streeftijd', type: 'duration', editable: true, min: 60, max: 24 * 3600 },
      { name: 'daysPerWeek', label: 'Loopdagen per week', type: 'integer', editable: true, min: 2, max: 6 },
      { name: 'activeProgram', label: 'Actief schema', type: 'text', editable: true, maxLength: 40, description: "Sinds contract 1.7.0: id van het schema dat de loper volgt (bv. 'souplesse5k'), 'custom' = schema op maat, null = geen keuze" },
      { name: 'vdot', label: 'VDOT', type: 'number', editable: false, description: 'Berekend uit raceDistance en raceTime' },
    ],
    toItem: (r) => ({
      ...Object.fromEntries(['raceDistance', 'raceTime', 'raceDate', 'maxHr', 'restHr', 'goalName', 'goalDistance', 'goalDate', 'goalTime', 'daysPerWeek', 'activeProgram'].map((k) => [k, r[k] ?? null])),
      vdot: r.raceDistance && r.raceTime ? Zones.vdotFromRace(r.raceDistance, r.raceTime) : null,
    }),
  }),

  // Strava-loopjes (sinds contract 1.3.0): alleen-lezen, de server haalt ze op.
  storeCollection({
    name: 'activities',
    label: 'Activiteiten (Strava)',
    titleField: 'name',
    writable: false,
    creatable: false,
    deletable: false,
    fields: [
      { name: 'name', label: 'Naam', type: 'text', editable: false },
      { name: 'sport', label: 'Soort', type: 'text', editable: false },
      { name: 'startedAt', label: 'Gestart', type: 'datetime', editable: false },
      { name: 'distance', label: 'Afstand (m)', type: 'integer', editable: false },
      { name: 'movingTime', label: 'Beweegtijd', type: 'duration', editable: false },
      { name: 'elapsedTime', label: 'Totale tijd', type: 'duration', editable: false },
      { name: 'elevation', label: 'Hoogtemeters', type: 'integer', editable: false },
      { name: 'avgHr', label: 'Gem. hartslag', type: 'integer', editable: false },
      { name: 'maxHr', label: 'Max. hartslag', type: 'integer', editable: false },
      { name: 'gearId', label: 'Schoen (Strava-id)', type: 'text', editable: false },
      // Sinds contract 1.6.0: herkomst (strava/health) en snelste stukken.
      { name: 'source', label: 'Bron', type: 'text', editable: false, description: "'strava' of 'health' (import uit Apple Health)" },
      { name: 'bestEfforts', label: 'Snelste stukken', type: 'json', editable: false, schemaRef: '#/components/schemas/BestEfforts', description: 'Snelste tijd (s) per afstand in meters, uit de per-seconde data; of null' },
    ],
    toItem: (r) => ({ ...Object.fromEntries(['name', 'sport', 'startedAt', 'distance', 'movingTime', 'elapsedTime', 'elevation', 'avgHr', 'maxHr', 'gearId', 'bestEfforts'].map((k) => [k, r[k] ?? null])), source: r.source || 'strava' }),
  }),

  computedCollection({
    name: 'programs',
    label: 'Schema’s',
    titleField: 'name',
    fields: [
      { name: 'name', label: 'Naam', type: 'text', editable: false },
      { name: 'description', label: 'Omschrijving', type: 'textarea', editable: false },
      { name: 'trainingCount', label: 'Aantal trainingen', type: 'integer', editable: false, min: 0 },
      { name: 'completedCount', label: 'Afgerond', type: 'integer', editable: false, min: 0 },
      { name: 'nextTraining', label: 'Volgende training', type: 'text', editable: false },
      { name: 'trainings', label: 'Trainingen', type: 'json', editable: false, schemaRef: '#/components/schemas/ProgramTrainings' },
    ],
    // Voortgang zoals de app hem telt: een afgerond loopje met
    // trainingId 'preset-<presetId>'. Hernoem daarom nooit een presetId.
    async all({ store }) {
      const { history } = await store.snapshot();
      const done = new Map(); // trainingId -> { at, changedAt }
      for (const h of history) {
        if (h.deleted || !h.completed || !h.trainingId) continue;
        const prev = done.get(h.trainingId);
        if (!prev || h.startedAt > prev.at) done.set(h.trainingId, { at: h.startedAt, changedAt: Math.max(changedAtOf(h), prev?.changedAt || 0) });
        else prev.changedAt = Math.max(prev.changedAt, changedAtOf(h));
      }
      return Workout.PROGRAMS.map((p) => {
        let changedAt = 1;
        const trainings = p.trainings.map((t) => {
          const trainingId = `preset-${t.presetId}`;
          const d = done.get(trainingId);
          if (d) changedAt = Math.max(changedAt, d.changedAt);
          return {
            presetId: t.presetId,
            trainingId,
            week: t.week,
            session: t.session,
            name: t.name,
            summary: t.summary || t.notes || '',
            totalDuration: Workout.totalDuration(t),
            completed: Boolean(d),
            completedAt: d ? d.at : null,
          };
        });
        const next = trainings.find((t) => !t.completed);
        return {
          id: p.id,
          version: changedAt,
          updatedAt: changedAt,
          changedAt,
          name: p.name,
          description: p.description,
          trainingCount: trainings.length,
          completedCount: trainings.filter((t) => t.completed).length,
          nextTraining: next ? next.name : null,
          trainings,
        };
      });
    },
  }),
];

const SCHEMAS = { ...trainingItemsSchema(), ...programTrainingsSchema() };

function findCollection(name) {
  return COLLECTIONS.find((c) => c.name === name) || null;
}

// Publieke beschrijving van een veld (zonder interne sleutels).
function describeField(f) {
  const out = { name: f.name, label: f.label, type: f.type, editable: Boolean(f.editable) };
  for (const key of ['required', 'maxLength', 'min', 'max', 'options', 'collection', 'schemaRef', 'description']) {
    if (f[key] !== undefined) out[key] = f[key];
  }
  if (out.required === undefined) out.required = false;
  return out;
}

function describeCollection(c) {
  return {
    name: c.name,
    label: c.label,
    writable: c.writable,
    creatable: c.creatable,
    deletable: c.deletable,
    titleField: c.titleField,
    fields: c.fields.map(describeField),
  };
}

// Bij het laden controleren dat het register klopt; een fout hier is een
// programmeerfout en moet direct bij het starten (en in de tests) opvallen.
for (const c of COLLECTIONS) {
  for (const f of c.fields) {
    if (!FIELD_TYPES.includes(f.type)) throw new Error(`Onbekend veldtype ${f.type} in ${c.name}.${f.name}`);
    if (f.type === 'json' && !SCHEMAS[String(f.schemaRef).split('/').pop()]) throw new Error(`schemaRef ontbreekt voor ${c.name}.${f.name}`);
    if (f.type === 'reference' && !f.collection) throw new Error(`collection ontbreekt voor ${c.name}.${f.name}`);
    if (f.type === 'enum' && !Array.isArray(f.options)) throw new Error(`options ontbreekt voor ${c.name}.${f.name}`);
  }
}

module.exports = { CONTRACT_VERSION, FIELD_TYPES, COLLECTIONS, SCHEMAS, findCollection, describeCollection, describeField, pickEditable };
