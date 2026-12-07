const Workout = require('../../frontend/js/workout');
const Stats = require('../../frontend/js/stats');
const { writeXlsx, wallClockMs, dayMs } = require('./xlsx');

// Excel-export van geschiedenis, planning en weekoverzicht (route
// api/export.xlsx). Tijden in de tijdzone van de gebruiker: de container
// draait meestal in UTC.
const DEFAULT_TZ = 'Europe/Amsterdam';

function buildExportSheets(snapshot, { timeZone = DEFAULT_TZ, today } = {}) {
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

  const sheets = [historySheet, planSheet, weekSheet];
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
  return sheets;
}

function buildExport(snapshot, opts) {
  return writeXlsx(buildExportSheets(snapshot, opts));
}

module.exports = { buildExport, buildExportSheets, DEFAULT_TZ };
