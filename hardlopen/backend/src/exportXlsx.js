const Workout = require('../../frontend/js/workout');
const Stats = require('../../frontend/js/stats');
const Progress = require('../../frontend/js/progress');
const Analysis = require('../../frontend/js/analysis');
const Zones = require('../../frontend/js/zones');
const { writeXlsx, wallClockMs, dayMs } = require('./xlsx');

// Excel-export van geschiedenis, planning en weekoverzicht (route
// api/export.xlsx). Tijden in de tijdzone van de gebruiker: de container
// draait meestal in UTC.
const DEFAULT_TZ = 'Europe/Amsterdam';

function buildExportSheets(snapshot, { timeZone = DEFAULT_TZ, today, streams = new Map() } = {}) {
  const trainings = snapshot.trainings.filter((t) => !t.deleted);
  const history = snapshot.history.filter((h) => !h.deleted).sort((a, b) => b.startedAt - a.startedAt);
  const byId = new Map(trainings.map((t) => [t.id, t]));
  const day = today || Stats.dayOf(Date.now(), timeZone);

  const activities = (snapshot.activities || []).filter((a) => !a.deleted).sort((a, b) => b.startedAt - a.startedAt);
  const runs = Stats.combinedRuns(history, activities);

  const historySheet = {
    name: 'Geschiedenis',
    columns: [
      { header: 'Datum en tijd', type: 'datetime', width: 17 },
      { header: 'Training', width: 34 },
      { header: 'Gelopen', type: 'duration', width: 10 },
      { header: 'Gepland', type: 'duration', width: 10 },
      { header: 'Afgerond', type: 'bool', width: 10 },
      { header: 'RPE (1-10)', type: 'integer', width: 11 },
      { header: 'Gevoel', width: 15 },
      { header: 'Pijn', width: 18 },
      { header: 'Pijnscore (1-10)', type: 'integer', width: 15 },
      { header: 'Notitie', width: 50 },
      { header: 'Afstand (km)', type: 'number', width: 12 },
      { header: 'Tempo (/km)', type: 'duration', width: 11 },
      { header: 'Gem. hartslag', type: 'integer', width: 13 },
    ],
    rows: history.map((h) => [
      wallClockMs(h.startedAt, timeZone),
      h.name,
      h.elapsed,
      h.planned,
      h.completed,
      h.rpe ?? null,
      h.rpe ? Stats.RPE_LABELS[h.rpe] : null,
      h.painArea ? Stats.painLabel(h.painArea) : null,
      h.painLevel ?? null,
      h.note || null,
      h.distance ? Math.round(h.distance / 10) / 100 : null,
      h.distance && h.elapsed ? Math.round(Stats.paceOf(h.distance, h.elapsed)) : null,
      h.avgHr ?? null,
    ]),
  };

  const runsByKey = new Set(history.map((h) => `${h.trainingId}|${Stats.dayOf(h.startedAt, timeZone)}`));
  const planned = trainings
    .flatMap((t) => (t.plannedDates || []).map((d) => ({ d, t })))
    .sort((a, b) => a.d.localeCompare(b.d) || a.t.name.localeCompare(b.t.name, 'nl'));
  const planSheet = {
    name: 'Planning',
    columns: [
      { header: 'Datum', type: 'date', width: 12 },
      { header: 'Training', width: 34 },
      { header: 'Duur', type: 'duration', width: 10 },
      { header: 'Opbouw', width: 50 },
      { header: 'Status', width: 12 },
    ],
    rows: planned.map(({ d, t }) => [
      dayMs(d),
      t.name,
      Workout.totalDuration(t),
      Workout.outline(t),
      runsByKey.has(`${t.id}|${d}`) ? 'Gedaan' : d < day ? 'Niet gedaan' : 'Gepland',
    ]),
  };

  const weeks = Stats.weekSummaries({ history: runs, trainings: [...byId.values()], weeks: 52, today: day, timeZone }).filter((w) => w.runs || w.planned);
  const weekSheet = {
    name: 'Weken',
    columns: [
      { header: 'Week vanaf', type: 'date', width: 12 },
      { header: 'Weeknummer', type: 'integer', width: 12 },
      { header: 'Loopjes', type: 'integer', width: 9 },
      { header: 'Looptijd', type: 'duration', width: 10 },
      { header: 'Kilometers', type: 'number', width: 11 },
      { header: 'Gepland', type: 'integer', width: 9 },
      { header: 'Gepland en gedaan', type: 'integer', width: 17 },
      { header: 'Gem. RPE', type: 'number', width: 10 },
      { header: 'Keer pijn', type: 'integer', width: 10 },
    ],
    rows: weeks.map((w) => [dayMs(w.start), w.week, w.runs, w.seconds, w.km, w.planned, w.plannedDone, w.avgRpe, w.pain]),
  };

  const sheets = [historySheet, planSheet, weekSheet, ...progressSheets(runs, { trainings, profile: (snapshot.profile || []).find((p) => !p.deleted) || {}, timeZone, today: day })];
  if (activities.length) {
    sheets.push({
      name: 'Strava',
      columns: [
        { header: 'Datum en tijd', type: 'datetime', width: 17 },
        { header: 'Naam', width: 34 },
        { header: 'Afstand (km)', type: 'number', width: 12 },
        { header: 'Beweegtijd', type: 'duration', width: 11 },
        { header: 'Tempo (/km)', type: 'duration', width: 11 },
        { header: 'Hoogtemeters', type: 'integer', width: 12 },
        { header: 'Gem. hartslag', type: 'integer', width: 13 },
        { header: 'Max. hartslag', type: 'integer', width: 13 },
      ],
      rows: activities.map((a) => [
        wallClockMs(a.startedAt, timeZone),
        a.name,
        a.distance ? Math.round(a.distance / 10) / 100 : null,
        a.movingTime,
        Stats.paceOf(a.distance, a.movingTime) ? Math.round(Stats.paceOf(a.distance, a.movingTime)) : null,
        a.elevation,
        a.avgHr,
        a.maxHr,
      ]),
    });
  }
  const intervals = intervalSheet(runs, { streams, trainings, profile: (snapshot.profile || []).find((p) => !p.deleted) || {}, timeZone });
  if (intervals) sheets.push(intervals);
  return sheets;
}

// Geplande trainingen bij een loopje (zelfde volgorde als het analysescherm).
function stepsFor(run, trainings, timeZone) {
  if (run.stepLog && run.stepLog.steps?.length) return { steps: run.stepLog.steps, stepLog: run.stepLog };
  const id = run.trainingId;
  if (id) {
    const t = id.startsWith('preset-') ? Workout.findPreset(id.slice(7)) : trainings.find((x) => x.id === id);
    if (t && t.items) return { steps: Workout.flatten(t) };
  }
  const day = Stats.dayOf(run.startedAt, timeZone);
  const planned = trainings.find((t) => (t.plannedDates || []).includes(day));
  return planned ? { steps: Workout.flatten(planned) } : null;
}

// Blad Intervallen (sinds 0.9): per stap van elk loopje met per-seconde
// data het plan naast wat je liep. `streams` = Map activiteit-id -> streams.
function intervalSheet(runs, { streams, trainings, profile, timeZone }) {
  const vdot = profile.raceDistance && profile.raceTime ? Zones.vdotFromRace(profile.raceDistance, profile.raceTime) : null;
  const targetFor = (step) => (step.target && vdot ? Zones.targetPace(vdot, step.target) : null);
  const rows = [];
  const sorted = runs.filter((r) => r.activity && streams.has(r.activity.id)).sort((a, b) => b.startedAt - a.startedAt);
  for (const run of sorted) {
    const plan = stepsFor(run, trainings, timeZone);
    if (!plan) continue;
    const result = Analysis.analyse({ steps: plan.steps, streams: streams.get(run.activity.id), laps: run.activity.laps, stepLog: plan.stepLog, activityStart: run.activity.startedAt, targetFor });
    result.segments.forEach((seg, i) => {
      rows.push([
        wallClockMs(run.startedAt, timeZone),
        run.name,
        i + 1,
        seg.step.label || Workout.KINDS[seg.step.kind]?.label || seg.step.kind,
        seg.step.rep ? `${seg.step.rep}/${seg.step.reps}` : null,
        seg.step.duration,
        seg.step.distance || null,
        seg.target ? Math.round(seg.target.fast) : null,
        seg.target ? Math.round(seg.target.slow) : null,
        seg.duration,
        seg.distance,
        seg.pace,
        seg.avgHr,
        seg.maxHr,
        { ok: 'binnen doel', slow: 'te traag', fast: 'te snel' }[seg.verdict] || null,
        { laps: 'rondes', app: 'app', plan: 'plan (geschat)' }[result.source] || null,
      ]);
    });
  }
  if (!rows.length) return null;
  return {
    name: 'Intervallen',
    columns: [
      { header: 'Datum en tijd', type: 'datetime', width: 17 },
      { header: 'Loopje', width: 30 },
      { header: 'Stap', type: 'integer', width: 6 },
      { header: 'Soort', width: 18 },
      { header: 'Herhaling', width: 10 },
      { header: 'Gepland', type: 'duration', width: 10 },
      { header: 'Geplande afstand (m)', type: 'integer', width: 19 },
      { header: 'Doel snel (/km)', type: 'duration', width: 14 },
      { header: 'Doel rustig (/km)', type: 'duration', width: 15 },
      { header: 'Gelopen', type: 'duration', width: 10 },
      { header: 'Afstand (m)', type: 'integer', width: 11 },
      { header: 'Tempo (/km)', type: 'duration', width: 11 },
      { header: 'Gem. hartslag', type: 'integer', width: 13 },
      { header: 'Max. hartslag', type: 'integer', width: 13 },
      { header: 'Oordeel', width: 12 },
      { header: 'Stapgrenzen uit', width: 15 },
    ],
    rows,
  };
}

// Records en de maandtrend (tempo bij gelijke hartslag, beste VDOT). Alleen
// als er loopjes met afstand zijn.
function progressSheets(runs, { trainings, profile, timeZone, today }) {
  const now = Date.parse(`${today}T12:00:00Z`);
  const sum = Progress.summary(runs, { profile, timeZone, now, months: 12, isSteady: Progress.steadyFilter(trainings, Workout.findPreset) });
  if (!sum.counted) return [];
  const monthMs = (month) => dayMs(`${month}-01`);
  const vdotByMonth = new Map(sum.vdotTrend.map((v) => [v.month, v]));
  return [
    {
      name: 'Records',
      columns: [
        { header: 'Afstand', width: 16 },
        { header: 'Tijd', type: 'duration', width: 10 },
        { header: 'Tempo (/km)', type: 'duration', width: 11 },
        { header: 'Datum', type: 'datetime', width: 17 },
        { header: 'Loopje', width: 34 },
        { header: 'Gelopen afstand (km)', type: 'number', width: 19 },
        { header: 'Precies deze afstand', type: 'bool', width: 19 },
      ],
      rows: sum.records.map((r) => [r.label, r.time, r.pace, wallClockMs(r.run.startedAt, timeZone), r.run.name, r.run.meters ? Math.round(r.run.meters / 10) / 100 : null, r.exact]),
    },
    {
      name: 'Progressie',
      columns: [
        { header: 'Maand', type: 'date', width: 12 },
        { header: `Tempo bij ${sum.trend.refHr} bpm (/km)`, type: 'duration', width: 22 },
        { header: 'Loopjes met hartslag', type: 'integer', width: 19 },
        { header: 'Beste VDOT', type: 'number', width: 11 },
        { header: 'Voorspelde 5 km', type: 'duration', width: 15 },
      ],
      rows: sum.trend.series.map((s) => [monthMs(s.month), s.pace, s.runs, vdotByMonth.get(s.month)?.vdot ?? null, vdotByMonth.get(s.month)?.time5k ?? null]),
    },
  ];
}

function buildExport(snapshot, opts) {
  return writeXlsx(buildExportSheets(snapshot, opts));
}

module.exports = { buildExport, buildExportSheets, DEFAULT_TZ };
