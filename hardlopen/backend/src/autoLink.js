const Stats = require('../../frontend/js/stats');
const Workout = require('../../frontend/js/workout');

// Automatisch koppelen (sinds 0.12): een nieuw Strava-loopje dat niet via de
// app-timer ging, komt als loopje bij de voorgestelde training te staan
// (Stats.suggestLink). Die telt dan als gedaan in schema, weekoverzicht en
// planning. Alleen loopjes van de laatste dagen, zodat de eerste import
// (een jaar terug) niet het hele schema afvinkt. Het record heeft een vast
// id `auto-<activiteit>`: na Ontkoppelen blijft de tombstone staan en wordt
// hetzelfde loopje nooit opnieuw gekoppeld.

const RECENT_MS = 3 * 86400000;

function autoLinkId(activityId) {
  return `auto-${activityId}`.slice(0, 64);
}

// Pure functie: welke history-records moeten erbij? `existingIds` = alle
// history-id's, ook van verwijderde records.
function planAutoLinks({ snapshot, now, timeZone, existingIds = new Set() }) {
  const history = (snapshot.history || []).filter((h) => !h.deleted);
  const trainings = snapshot.trainings || [];
  const activities = (snapshot.activities || []).filter((a) => !a.deleted && a.source !== 'health' && now - a.startedAt <= RECENT_MS && a.startedAt <= now);
  const profile = (snapshot.profile || []).find((p) => p.id === 'athlete' && !p.deleted) || {};
  const matched = new Set([...Stats.matchActivities(history, activities).values()].map((a) => a.id));
  const out = [];
  for (const activity of activities.sort((a, b) => a.startedAt - b.startedAt)) {
    const id = autoLinkId(activity.id);
    if (matched.has(activity.id) || existingIds.has(id)) continue;
    const day = Stats.dayOf(activity.startedAt, timeZone);
    const pick = Stats.suggestLink({ day, trainings, history: history.concat(out), programs: Workout.PROGRAMS, activeProgram: profile.activeProgram || null, timeZone });
    if (!pick) continue;
    const training = pick.presetId ? Workout.findPreset(pick.presetId) : trainings.find((t) => t.id === pick.trainingId && !t.deleted);
    if (!training) continue;
    const trainingId = pick.presetId ? `preset-${pick.presetId}` : training.fromPreset ? `preset-${training.fromPreset}` : training.id;
    out.push({
      id,
      trainingId,
      name: training.name,
      startedAt: activity.startedAt,
      elapsed: Math.min(24 * 3600, Math.round(activity.movingTime || activity.elapsedTime || 0)),
      planned: Workout.totalDuration(training),
      completed: true,
      distance: activity.distance >= 100 ? Math.round(activity.distance) : null,
      avgHr: activity.avgHr >= 60 && activity.avgHr <= 230 ? Math.round(activity.avgHr) : null,
      activityId: activity.id,
    });
  }
  return out;
}

// Voert het plan uit op de opslag. Geeft het aantal gekoppelde loopjes.
async function autoLink({ store, timeZone, now = Date.now(), warn = console.warn }) {
  const snapshot = await store.snapshot();
  // De snapshot bevat ook tombstones: een ontkoppeld loopje blijft weg.
  const existingIds = new Set((snapshot.history || []).map((h) => h.id));
  let linked = 0;
  for (const record of planAutoLinks({ snapshot, now, timeZone, existingIds })) {
    try {
      await store.upsert('history', record, { create: true });
      linked++;
    } catch (err) {
      if (err.status !== 409) warn(`Automatisch koppelen mislukt: ${err.message}`);
    }
  }
  return linked;
}

module.exports = { autoLink, planAutoLinks, autoLinkId, RECENT_MS };
