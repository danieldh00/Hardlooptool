// Loopdagboek: gevoel (RPE), pijn en het weekoverzicht. Gedeeld tussen de
// browser (als gewoon <script>, zet `window.Stats`) en de backend
// (`require()` vanuit store.js voor validatie en exportXlsx.js). Geen DOM,
// alleen pure functies.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Stats = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Ervaren inspanning (RPE, schaal 1-10) na een loopje.
  const RPE_LABELS = {
    1: 'Heel licht',
    2: 'Licht',
    3: 'Rustig',
    4: 'Comfortabel',
    5: 'Iets zwaar',
    6: 'Pittig',
    7: 'Zwaar',
    8: 'Heel zwaar',
    9: 'Bijna maximaal',
    10: 'Maximaal',
  };

  // Volgorde = volgorde in de keuzelijst. Waarden nooit hernoemen: ze staan
  // in de geschiedenis en in de admin-API (enum).
  const PAIN_AREAS = [
    { value: 'voet', label: 'Voet' },
    { value: 'enkel', label: 'Enkel' },
    { value: 'achilles', label: 'Achillespees' },
    { value: 'kuit', label: 'Kuit' },
    { value: 'scheen', label: 'Scheenbeen' },
    { value: 'knie', label: 'Knie' },
    { value: 'hamstring', label: 'Hamstring' },
    { value: 'bovenbeen', label: 'Bovenbeen (voorkant)' },
    { value: 'heup', label: 'Heup of lies' },
    { value: 'rug', label: 'Onderrug' },
    { value: 'anders', label: 'Anders' },
  ];

  const NOTE_LENGTH = 500;

  function painLabel(value) {
    const area = PAIN_AREAS.find((a) => a.value === value);
    return area ? area.label : '';
  }

  function intIn(value, min, max) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
  }

  // Valideert de dagboekvelden van een history-record. Geeft { rpe, note,
  // painArea, painLevel } terug (null = niet ingevuld) of gooit bij onzin.
  // `cleanText` komt uit workout.js (gedeelde tekstopschoning).
  function cleanLog(input, cleanText) {
    const rpe = intIn(input.rpe, 1, 10);
    if (rpe === undefined) throw new Error('Ongeldige RPE (1-10)');
    const painArea = input.painArea ? String(input.painArea) : null;
    if (painArea && !PAIN_AREAS.some((a) => a.value === painArea)) throw new Error('Onbekende pijnplek');
    let painLevel = intIn(input.painLevel, 1, 10);
    if (painLevel === undefined) throw new Error('Ongeldige pijnscore (1-10)');
    if (!painArea) painLevel = null;
    else if (painLevel === null) painLevel = 1;
    const note = input.note ? cleanText(String(input.note), NOTE_LENGTH) : '';
    return { rpe, note: note || null, painArea, painLevel };
  }

  // ---------- datums (lokale kalenderdagen als 'JJJJ-MM-DD') ----------

  const pad = (n) => String(n).padStart(2, '0');

  // Kalenderdag in een tijdzone (standaard die van het toestel). De server
  // draait vaak in UTC, dus daar altijd een zone meegeven.
  function dayOf(ms, timeZone) {
    if (!timeZone) {
      const d = new Date(ms);
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
    const get = (t) => parts.find((p) => p.type === t).value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  }

  // Rekenen met kalenderdagen via UTC-middernacht: geen gedoe met zomertijd.
  function toUtc(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  }

  function fromUtc(ms) {
    const d = new Date(ms);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }

  function addDays(iso, n) {
    return fromUtc(toUtc(iso) + n * 86400000);
  }

  // Maandag van de week waarin `iso` valt.
  function weekStart(iso) {
    const dow = (new Date(toUtc(iso)).getUTCDay() + 6) % 7; // ma = 0
    return addDays(iso, -dow);
  }

  // ISO-weeknummer (week 1 = de week met de eerste donderdag).
  function isoWeek(iso) {
    const thursday = addDays(weekStart(iso), 3);
    const yearStart = Date.UTC(Number(thursday.slice(0, 4)), 0, 1);
    return Math.floor((toUtc(thursday) - yearStart) / (7 * 86400000)) + 1;
  }

  // ---------- Strava-activiteiten ----------

  // Koppelt loopjes uit de app aan Strava-activiteiten. Eerst de vaste
  // koppelingen (`activityId`, sinds 0.11: een Strava-loopje dat je met de
  // hand aan een training koppelde), daarna automatisch: dezelfde loop als
  // de start binnen 20 minuten ligt (de Watch start meestal iets eerder of
  // later dan de timer). Geeft Map historyId -> activiteit.
  const MATCH_MS = 20 * 60 * 1000;

  function matchActivities(history = [], activities = []) {
    const free = activities.filter((a) => !a.deleted).slice().sort((a, b) => a.startedAt - b.startedAt);
    const byId = new Map(free.map((a) => [a.id, a]));
    const used = new Set();
    const out = new Map();
    const live = history.filter((x) => !x.deleted);
    for (const h of live) {
      const a = h.activityId ? byId.get(h.activityId) : null;
      if (a && !used.has(a.id)) {
        used.add(a.id);
        out.set(h.id, a);
      }
    }
    for (const h of live.slice().sort((a, b) => a.startedAt - b.startedAt)) {
      if (out.has(h.id)) continue;
      let best = null;
      for (const a of free) {
        if (used.has(a.id)) continue;
        const diff = Math.abs(a.startedAt - h.startedAt);
        if (diff <= MATCH_MS && (!best || diff < Math.abs(best.startedAt - h.startedAt))) best = a;
      }
      if (best) {
        used.add(best.id);
        out.set(h.id, best);
      }
    }
    return out;
  }

  // Alle loopjes voor statistiek en belasting: loopjes uit de app (met de
  // Strava-gegevens erbij) plus Strava-loopjes die niet via de app gingen.
  function combinedRuns(history = [], activities = []) {
    const matches = matchActivities(history, activities);
    const usedIds = new Set([...matches.values()].map((a) => a.id));
    const runs = history.filter((h) => !h.deleted).map((h) => {
      const a = matches.get(h.id);
      // Handmatig ingevulde afstand/hartslag gaat voor: die is bewust gezet.
      return a ? { ...h, distance: h.distance || a.distance, avgHr: h.avgHr || a.avgHr || null, activity: a } : h;
    });
    for (const a of activities) {
      if (a.deleted || usedIds.has(a.id)) continue;
      runs.push({ id: a.id, name: a.name, startedAt: a.startedAt, elapsed: a.movingTime || a.elapsedTime || 0, distance: a.distance, avgHr: a.avgHr || null, activity: a, fromStrava: true, completed: true });
    }
    return runs;
  }

  // Welke training hoort bij een los loopje op `day` ('JJJJ-MM-DD')? Zelfde
  // regel voor het voorstel in het analysescherm en het automatisch
  // koppelen (sinds 0.12): eerst een ingeplande kopie van het gevolgde
  // schema, dan de eerstvolgende niet-gedane training van dat schema, dan
  // een training die die dag gepland stond en nog niet gedaan is.
  // Geeft { presetId } of { trainingId } of null.
  function suggestLink({ day, trainings = [], history = [], programs = [], activeProgram = null, timeZone } = {}) {
    const live = history.filter((h) => !h.deleted);
    const done = new Set(live.filter((h) => h.completed && h.trainingId).map((h) => h.trainingId));
    const doneThatDay = new Set(live.filter((h) => h.trainingId && dayOf(h.startedAt, timeZone) === day).map((h) => h.trainingId));
    const plannedThatDay = trainings.filter((t) => !t.deleted && (t.plannedDates || []).includes(day));
    const program = programs.find((p) => p.id === activeProgram);
    if (program) {
      const inProgram = new Set(program.trainings.map((t) => t.presetId));
      const copy = plannedThatDay.find((t) => t.fromPreset && inProgram.has(t.fromPreset) && !done.has(`preset-${t.fromPreset}`));
      if (copy) return { presetId: copy.fromPreset };
      const next = program.trainings.find((t) => !done.has(`preset-${t.presetId}`));
      if (next) return { presetId: next.presetId };
    }
    const planned = plannedThatDay.find((t) => !doneThatDay.has(t.id) && !(t.fromPreset && doneThatDay.has(`preset-${t.fromPreset}`)));
    return planned ? { trainingId: planned.id } : null;
  }

  // Tempo in s/km uit afstand (m) en tijd (s).
  const paceOf = (meters, seconds) => (meters > 0 && seconds > 0 ? (seconds / meters) * 1000 : null);

  // ---------- weekoverzicht ----------

  // Per week (nieuwste eerst): geplande trainingen, hoeveel daarvan gedaan
  // (een loopje van díe training op díe dag), alle loopjes, looptijd,
  // gemiddelde RPE en het aantal keer pijn. `today` is 'JJJJ-MM-DD'.
  function weekSummaries({ history = [], trainings = [], weeks = 6, today, timeZone } = {}) {
    const current = weekStart(today || dayOf(Date.now(), timeZone));
    const runs = history.filter((h) => !h.deleted).map((h) => ({ ...h, day: dayOf(h.startedAt, timeZone) }));
    const doneKeys = new Set(runs.map((h) => `${h.trainingId}|${h.day}`));
    // Een ingeplande schematraining (kopie met fromPreset) is gedaan als er
    // een loopje van die kopie óf van het voorbeeld zelf ('preset-<id>') is.
    const isDone = (t, day) => doneKeys.has(`${t.id}|${day}`) || Boolean(t.fromPreset && doneKeys.has(`preset-${t.fromPreset}|${day}`));
    const planned = trainings.filter((t) => !t.deleted).flatMap((t) => (t.plannedDates || []).map((day) => ({ day, done: isDone(t, day) })));

    const out = [];
    for (let i = 0; i < weeks; i++) {
      const start = addDays(current, -7 * i);
      const end = addDays(start, 7);
      const inWeek = (day) => day >= start && day < end;
      const weekRuns = runs.filter((h) => inWeek(h.day));
      const weekPlanned = planned.filter((p) => inWeek(p.day));
      const rpes = weekRuns.map((h) => h.rpe).filter((r) => Number.isInteger(r));
      const meters = weekRuns.reduce((s, h) => s + (h.distance || 0), 0);
      out.push({
        start,
        week: isoWeek(start),
        current: i === 0,
        planned: weekPlanned.length,
        plannedDone: weekPlanned.filter((p) => p.done).length,
        runs: weekRuns.length,
        seconds: weekRuns.reduce((s, h) => s + (h.elapsed || 0), 0),
        km: meters ? Math.round(meters / 100) / 10 : null,
        avgRpe: rpes.length ? Math.round((rpes.reduce((a, b) => a + b, 0) / rpes.length) * 10) / 10 : null,
        pain: weekRuns.filter((h) => h.painArea).length,
      });
    }
    return out;
  }

  // Aantal weken op rij met minstens één loopje, tot en met deze week. Een
  // week zonder loopje die nog bezig is breekt de reeks niet.
  function weekStreak({ history = [], today, timeZone } = {}) {
    const weeksWithRuns = new Set(history.filter((h) => !h.deleted).map((h) => weekStart(dayOf(h.startedAt, timeZone))));
    let week = weekStart(today || dayOf(Date.now(), timeZone));
    if (!weeksWithRuns.has(week)) week = addDays(week, -7);
    let streak = 0;
    while (weeksWithRuns.has(week)) {
      streak++;
      week = addDays(week, -7);
    }
    return streak;
  }

  return { RPE_LABELS, PAIN_AREAS, NOTE_LENGTH, painLabel, cleanLog, matchActivities, combinedRuns, suggestLink, paceOf, dayOf, addDays, weekStart, isoWeek, weekSummaries, weekStreak };
});
