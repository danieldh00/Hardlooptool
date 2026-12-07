// Progressie: persoonlijke records, tempo bij gelijke hartslag en de
// voorspelde 5 km-tijd. Gedeeld tussen browser (`window.Progress`) en backend
// (require vanuit exportXlsx.js). Geen DOM, alleen pure functies.
//
// Werkt op "runs" zoals Stats.combinedRuns ze geeft: per loopje afstand (m),
// tijd (s) en eventueel gemiddelde hartslag. Die komen nu uit het
// loopdagboek (handmatig) of een Strava-activiteit; komt er later een
// koppeling met per-seconde data (streams), dan kan `bestEfforts` hier echte
// snelste stukken binnen een loop gaan gebruiken zonder dat de schermen
// veranderen.
(function (root, factory) {
  const Zones = typeof module === 'object' && module.exports ? require('./zones.js') : root.Zones;
  const api = factory(Zones);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Progress = api;
})(typeof self !== 'undefined' ? self : this, function (Zones) {
  'use strict';

  const RECORD_DISTANCES = [
    // 400 m alleen uit per-seconde data (best efforts), nooit uit een heel loopje.
    { meters: 400, label: '400 m', effortsOnly: true },
    { meters: 1000, label: '1 km' },
    { meters: 3000, label: '3 km' },
    { meters: 5000, label: '5 km' },
    { meters: 10000, label: '10 km' },
    { meters: 21098, label: 'Halve marathon' },
  ];

  // GPS en handmatige afstanden zijn nooit exact: 4,9 km telt als 5 km.
  const DISTANCE_TOLERANCE = 0.02;
  // Hoe lang een loop meetelt voor de voorspelling.
  const PREDICTION_WEEKS = 12;
  const MIN_RUN_METERS = 1000;
  const MIN_RUN_SECONDS = 4 * 60;

  // Afstand, tijd en hartslag van een loopje; null als er geen afstand is.
  // Bij een Strava-activiteit telt de beweegtijd (stilstaan bij een
  // stoplicht is geen trager tempo).
  function metrics(run) {
    if (!run || run.deleted) return null;
    const meters = Number(run.distance) || 0;
    const seconds = Number(run.activity?.movingTime) || Number(run.elapsed) || 0;
    if (meters < MIN_RUN_METERS || seconds < MIN_RUN_SECONDS) return null;
    const pace = (seconds / meters) * 1000;
    if (pace < 150 || pace > 1200) return null; // 2:30 tot 20:00 /km, anders een tikfout
    const hr = Number(run.avgHr ?? run.activity?.avgHr) || null;
    return { id: run.id, name: run.name, startedAt: run.startedAt, meters, seconds, pace, avgHr: hr && hr >= 60 && hr <= 230 ? hr : null };
  }

  // Beste prestatie per recordafstand: het snelste gemiddelde tempo over een
  // loop van minstens die afstand, omgerekend naar de tijd op die afstand.
  // `exact` = de loop was (bijna) precies die afstand; anders is het een
  // ondergrens (je liep minstens zo snel). `recent` = binnen 14 dagen.
  function records(runs = [], { now = Date.now() } = {}) {
    const list = runs.map(metrics).filter(Boolean);
    // Snelste stukken binnen een loopje (sinds 0.9, uit de streams): echte
    // tijden op precies die afstand, ook als het loopje langer was.
    const efforts = [];
    for (const run of runs) {
      const be = run && !run.deleted && run.activity && run.activity.bestEfforts;
      if (!be) continue;
      for (const [k, sec] of Object.entries(be)) efforts.push({ meters: Number(k), seconds: sec, run: { id: run.id, name: run.name, startedAt: run.startedAt, meters: Number(run.distance) || null } });
    }
    const out = [];
    for (const d of RECORD_DISTANCES) {
      let best = null;
      if (!d.effortsOnly) {
        for (const m of list) {
          if (m.meters < d.meters * (1 - DISTANCE_TOLERANCE)) continue;
          const time = (m.pace * d.meters) / 1000;
          if (!best || time < best.time || (time === best.time && m.startedAt < best.run.startedAt)) {
            best = { time, pace: m.pace, exact: Math.abs(m.meters - d.meters) <= d.meters * DISTANCE_TOLERANCE, run: m };
          }
        }
      }
      for (const e of efforts) {
        if (e.meters !== d.meters) continue;
        // Een echte tijd op de afstand wint van een gemiddelde bij gelijke tijd.
        if (!best || e.seconds < best.time || (e.seconds === Math.round(best.time) && !best.exact)) {
          best = { time: e.seconds, pace: (e.seconds / d.meters) * 1000, exact: true, run: e.run, effort: true };
        }
      }
      if (!best) continue;
      const { effortsOnly, ...rest } = d; // eslint-disable-line no-unused-vars
      out.push({
        ...rest,
        time: Math.round(best.time),
        pace: Math.round(best.pace),
        exact: best.exact,
        recent: now - best.run.startedAt <= 14 * 86400000,
        run: best.run,
        ...(best.effort ? { effort: true } : {}),
      });
    }
    return out;
  }

  // Referentiehartslag voor "tempo bij gelijke hartslag": 70% van je
  // hartslagreserve (bovenkant zone 2, Karvonen), of 145 zonder profiel.
  function referenceHr(profile = {}) {
    const max = profile.maxHr;
    const rest = profile.restHr > 25 && profile.restHr < 110 ? profile.restHr : 60;
    if (max > 120 && max > rest) return Math.round(rest + 0.7 * (max - rest));
    return 145;
  }

  // Tempo omgerekend naar de referentiehartslag. Aanname: binnen het
  // aerobe bereik loopt je snelheid ongeveer recht evenredig op met je
  // hartslag boven rust. Een benadering, bedoeld voor de trend, niet als
  // absoluut getal.
  function paceAtHr(m, refHr, restHr) {
    if (!m || !m.avgHr) return null;
    const rest = restHr > 25 && restHr < 110 ? restHr : 60;
    if (m.avgHr - rest < 20 || refHr - rest < 20) return null;
    const speed = m.meters / m.seconds; // m/s
    const speedAtRef = speed * ((refHr - rest) / (m.avgHr - rest));
    return 1000 / speedAtRef;
  }

  const median = (xs) => {
    const s = xs.slice().sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  };

  // 'JJJJ-MM' van een tijdstip in een tijdzone (standaard die van het toestel).
  function monthOf(ms, timeZone) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' }).formatToParts(new Date(ms));
    const get = (t) => parts.find((p) => p.type === t).value;
    return `${get('year')}-${get('month')}`;
  }

  function lastMonths(count, now, timeZone) {
    const [y, m] = monthOf(now, timeZone).split('-').map(Number);
    const out = [];
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(y, m - 1 - i, 1));
      out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    }
    return out;
  }

  // Trend van het tempo bij de referentiehartslag, per maand (mediaan).
  // Alleen rustige, gelijkmatige loopjes: `isSteady(run)` bepaalt dat
  // (intervallen met wandelpauzes geven een vertekend gemiddelde).
  // `change` = verschil in s/km tussen de eerste en laatste maand met
  // gegevens; negatief = sneller bij dezelfde hartslag.
  function efficiencyTrend(runs = [], { profile = {}, months = 6, now = Date.now(), timeZone, isSteady = () => true } = {}) {
    const refHr = referenceHr(profile);
    const keys = lastMonths(months, now, timeZone);
    const buckets = new Map(keys.map((k) => [k, []]));
    const points = [];
    for (const run of runs) {
      if (!isSteady(run)) continue;
      const m = metrics(run);
      const pace = paceAtHr(m, refHr, profile.restHr);
      if (!pace) continue;
      const key = monthOf(m.startedAt, timeZone);
      if (!buckets.has(key)) continue;
      buckets.get(key).push(pace);
      points.push({ startedAt: m.startedAt, pace: Math.round(pace), avgHr: m.avgHr, actualPace: Math.round(m.pace) });
    }
    const series = keys.map((month) => {
      const xs = buckets.get(month);
      return { month, pace: xs.length ? Math.round(median(xs)) : null, runs: xs.length };
    });
    const filled = series.filter((s) => s.pace !== null);
    const change = filled.length >= 2 ? filled[filled.length - 1].pace - filled[0].pace : null;
    return { refHr, series, points: points.sort((a, b) => a.startedAt - b.startedAt), change };
  }

  // VDOT van een loopje. Een training is geen wedstrijd, dus dit is een
  // ondergrens: de beste van de afgelopen weken zegt het meest.
  function runVdot(m) {
    return m && m.meters >= 1500 ? Zones.vdotFromRace(m.meters, m.seconds) : null;
  }

  // Voorspelde 5 km-tijd (en andere afstanden) uit de beste prestatie van
  // de laatste 12 weken: een loopje met afstand, of de wedstrijdtijd uit het
  // profiel als die recent genoeg is (zonder datum telt hij altijd mee).
  function prediction(runs = [], { profile = {}, now = Date.now(), meters = 5000 } = {}) {
    const since = now - PREDICTION_WEEKS * 7 * 86400000;
    let best = null;
    for (const run of runs) {
      const m = metrics(run);
      if (!m || m.startedAt < since) continue;
      const vdot = runVdot(m);
      if (vdot && (!best || vdot > best.vdot)) best = { vdot, source: 'run', run: m };
    }
    if (profile.raceDistance && profile.raceTime) {
      const raceMs = profile.raceDate ? Date.parse(`${profile.raceDate}T12:00:00Z`) : null;
      const vdot = Zones.vdotFromRace(profile.raceDistance, profile.raceTime);
      if (vdot && (!raceMs || raceMs >= since) && (!best || vdot > best.vdot)) best = { vdot, source: 'profile', race: { meters: profile.raceDistance, seconds: profile.raceTime, date: profile.raceDate || null } };
    }
    if (!best) return null;
    return { ...best, meters, time: Zones.predictTime(best.vdot, meters) };
  }

  // Beste VDOT per maand: laat zien of je fitter wordt.
  function vdotTrend(runs = [], { months = 6, now = Date.now(), timeZone } = {}) {
    const keys = lastMonths(months, now, timeZone);
    const best = new Map(keys.map((k) => [k, null]));
    for (const run of runs) {
      const m = metrics(run);
      const vdot = runVdot(m);
      if (!vdot) continue;
      const key = monthOf(m.startedAt, timeZone);
      if (best.has(key) && (best.get(key) === null || vdot > best.get(key))) best.set(key, vdot);
    }
    return keys.map((month) => {
      const vdot = best.get(month);
      return { month, vdot, time5k: vdot ? Zones.predictTime(vdot, 5000) : null };
    });
  }

  // Was dit een gelijkmatige loop? Intervallen (herhalingen, snelle stukken,
  // wandel- of rustpauzes, oefeningen) niet: dan zegt het gemiddelde tempo
  // bij de gemiddelde hartslag weinig. Loopjes zonder bekende training
  // (handmatig, Strava) tellen als gelijkmatig.
  const UNSTEADY_KINDS = new Set(['fast', 'walk', 'rest', 'drill']);

  function isSteadyTraining(training) {
    if (!training || !Array.isArray(training.items)) return true;
    return training.items.every((item) => item.type !== 'repeat' && !UNSTEADY_KINDS.has(item.kind));
  }

  // Geeft isSteady(run) voor efficiencyTrend. `findPreset` = Workout.findPreset.
  function steadyFilter(trainings = [], findPreset = () => null) {
    const byId = new Map(trainings.filter((t) => !t.deleted).map((t) => [t.id, t]));
    return (run) => {
      const id = run.trainingId;
      if (!id) return true;
      const training = id.startsWith('preset-') ? findPreset(id.slice(7)) : byId.get(id);
      return isSteadyTraining(training);
    };
  }

  // Alles in één keer voor het scherm en de export.
  function summary(runs = [], opts = {}) {
    return {
      records: records(runs, opts),
      trend: efficiencyTrend(runs, opts),
      prediction: prediction(runs, opts),
      vdotTrend: vdotTrend(runs, opts),
      counted: runs.map(metrics).filter(Boolean).length,
      withHr: runs.map(metrics).filter((m) => m && m.avgHr).length,
    };
  }

  return { RECORD_DISTANCES, DISTANCE_TOLERANCE, PREDICTION_WEEKS, metrics, records, referenceHr, paceAtHr, efficiencyTrend, prediction, vdotTrend, summary, monthOf, isSteadyTraining, steadyFilter };
});
