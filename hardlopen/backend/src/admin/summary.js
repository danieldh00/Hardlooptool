const Stats = require('../../../frontend/js/stats');
const Coach = require('../../../frontend/js/coach');
const Progress = require('../../../frontend/js/progress');

// Platte samenvatting voor Home Assistant en dashboards (GET
// /api/admin/v1/summary): deze week, belasting, laatste loopje, voorspelling.
// Alleen cijfers, geen notities of pijnmeldingen.
function buildSummary(snapshot, { timeZone, now = Date.now() } = {}) {
  const history = (snapshot.history || []).filter((h) => !h.deleted);
  const activities = (snapshot.activities || []).filter((a) => !a.deleted);
  const trainings = (snapshot.trainings || []).filter((t) => !t.deleted);
  const profile = (snapshot.profile || []).find((p) => !p.deleted) || {};
  const runs = Stats.combinedRuns(history, activities);
  const today = Stats.dayOf(now, timeZone);

  const [week] = Stats.weekSummaries({ history: runs, trainings, weeks: 1, today, timeZone });
  const load = Coach.loadSummary({ history: runs, today, timeZone });
  const last = runs.slice().sort((a, b) => b.startedAt - a.startedAt)[0] || null;
  const lastPace = last && last.distance ? Stats.paceOf(last.distance, last.activity?.movingTime || last.elapsed) : null;
  const pred = Progress.prediction(runs, { now, profile });
  const next = trainings
    .flatMap((t) => (t.plannedDates || []).filter((d) => d >= today).map((d) => ({ date: d, name: t.name })))
    .sort((a, b) => a.date.localeCompare(b.date))[0] || null;

  return {
    generatedAt: now,
    weekKm: week?.km ?? 0,
    weekRuns: week?.runs ?? 0,
    weekMinutes: week ? Math.round(week.seconds / 60) : 0,
    weekPlanned: week?.planned ?? 0,
    weekPlannedDone: week?.plannedDone ?? 0,
    streakWeeks: Stats.weekStreak({ history: runs, today, timeZone }),
    acwr: load.ratio,
    loadStatus: load.status,
    lastRunAt: last ? last.startedAt : null,
    lastRunName: last ? last.name : null,
    lastRunKm: last && last.distance ? Math.round(last.distance / 10) / 100 : null,
    lastRunPace: lastPace ? Math.round(lastPace) : null,
    lastRunAvgHr: last ? last.avgHr || null : null,
    predicted5k: pred?.time ?? null,
    nextTrainingDate: next ? next.date : null,
    nextTrainingName: next ? next.name : null,
  };
}

module.exports = { buildSummary };
