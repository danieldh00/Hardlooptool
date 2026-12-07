// Belasting, blessuresignalen en het schema op maat. Gedeeld tussen browser
// (`window.Coach`) en backend (require). Hangt af van workout.js, stats.js en
// zones.js; in de browser staan die als globals, in Node via require.
(function (root, factory) {
  const deps =
    typeof module === 'object' && module.exports
      ? [require('./workout.js'), require('./stats.js'), require('./zones.js')]
      : [root.Workout, root.Stats, root.Zones];
  const api = factory(...deps);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Coach = api;
})(typeof self !== 'undefined' ? self : this, function (Workout, Stats, Zones) {
  'use strict';

  // ---------- belasting (sessie-RPE) ----------

  // Belasting van een loopje = RPE × minuten (Foster, sessie-RPE). Zonder
  // ingevulde RPE rekenen we met 5 ("iets zwaar") en melden dat.
  const DEFAULT_RPE = 5;

  function runLoad(h) {
    return (Number.isInteger(h.rpe) ? h.rpe : DEFAULT_RPE) * ((h.elapsed || 0) / 60);
  }

  // Acute belasting = laatste 7 dagen; chronisch = gemiddelde week over de
  // laatste 28 dagen. ACWR = acuut / chronisch (Gabbett). Pas zinvol met
  // minstens 3 weken historie.
  function loadSummary({ history = [], today, timeZone } = {}) {
    const day = today || Stats.dayOf(Date.now(), timeZone);
    const runs = history.filter((h) => !h.deleted).map((h) => ({ ...h, day: Stats.dayOf(h.startedAt, timeZone) }));
    const since = (n) => Stats.addDays(day, -(n - 1));
    const inLast = (n) => runs.filter((h) => h.day >= since(n) && h.day <= day);
    const acute = inLast(7).reduce((s, h) => s + runLoad(h), 0);
    const chronic = inLast(28).reduce((s, h) => s + runLoad(h), 0) / 4;
    const first = runs.reduce((min, h) => (h.day < min ? h.day : min), day);
    const enoughHistory = first <= Stats.addDays(day, -21);
    const ratio = enoughHistory && chronic > 0 ? Math.round((acute / chronic) * 100) / 100 : null;
    let status = null;
    if (ratio !== null) status = ratio < 0.8 ? 'laag' : ratio <= 1.3 ? 'goed' : ratio <= 1.5 ? 'opletten' : 'hoog';
    return {
      acute: Math.round(acute),
      chronic: Math.round(chronic),
      ratio,
      status,
      unrated: inLast(28).filter((h) => !Number.isInteger(h.rpe)).length,
    };
  }

  // Signalen om gas terug te nemen. Bewust voorzichtig en zonder diagnose.
  function warnings({ history = [], trainings = [], today, timeZone } = {}) {
    const day = today || Stats.dayOf(Date.now(), timeZone);
    const out = [];
    const load = loadSummary({ history, today: day, timeZone });
    if (load.status === 'hoog') out.push({ code: 'load', level: 'hoog', text: `Je belasting van de afgelopen week is ${String(load.ratio).replace('.', ',')}× je gemiddelde: een grote sprong vergroot de kans op blessures. Plan een paar rustige dagen.` });
    else if (load.status === 'opletten') out.push({ code: 'load', level: 'opletten', text: `Je bouwt snel op (belasting ${String(load.ratio).replace('.', ',')}× je gemiddelde). Houd de komende dagen rustig.` });

    const runs = history.filter((h) => !h.deleted).map((h) => ({ ...h, day: Stats.dayOf(h.startedAt, timeZone) }));
    const recentPain = runs.filter((h) => h.painArea && h.day >= Stats.addDays(day, -13));
    const severe = recentPain.filter((h) => h.painLevel >= 5 && h.day >= Stats.addDays(day, -6));
    if (severe.length) out.push({ code: 'pain', level: 'hoog', text: `Je meldde flinke pijn (${Stats.painLabel(severe[0].painArea).toLowerCase()}, ${severe[0].painLevel}/10). Niet doorlopen op pijn: rust, en ga bij aanhoudende klachten naar een fysiotherapeut.` });
    else {
      const byArea = {};
      for (const h of recentPain) byArea[h.painArea] = (byArea[h.painArea] || 0) + 1;
      const repeated = Object.entries(byArea).find(([, n]) => n >= 2);
      if (repeated) out.push({ code: 'pain', level: 'opletten', text: `${Stats.painLabel(repeated[0])}: ${repeated[1]}× pijn in twee weken. Loop rustiger of korter en houd het in de gaten.` });
    }

    // Geplande looptijd komende 7 dagen vs. gemiddelde van de vorige 3 weken.
    const past = runs.filter((h) => h.day >= Stats.addDays(day, -21) && h.day < day).reduce((s, h) => s + (h.elapsed || 0), 0) / 3;
    const ahead = trainings
      .filter((t) => !t.deleted)
      .reduce((s, t) => s + (t.plannedDates || []).filter((d) => d >= day && d <= Stats.addDays(day, 6)).length * Workout.totalDuration(t), 0);
    if (past >= 30 * 60 && ahead > past * 1.3) {
      out.push({ code: 'planned', level: 'opletten', text: `De komende 7 dagen staat ${Math.round(ahead / 60)} min gepland, ${Math.round((ahead / past - 1) * 100)}% meer dan je gemiddelde week. Meer dan 10-30% erbij per week is riskant.` });
    }
    return out;
  }

  // ---------- schema op maat ----------

  const GOALS = {
    5000: { label: '5 km', long: [35, 60], weekCap: 240 },
    10000: { label: '10 km', long: [45, 80], weekCap: 300 },
    21098: { label: 'Halve marathon', long: [60, 110], weekCap: 380 },
  };

  // Vaste loopdagen per aantal dagen (0 = maandag).
  const DEFAULT_DAYS = { 2: [1, 5], 3: [1, 3, 6], 4: [1, 3, 5, 6], 5: [0, 1, 3, 5, 6], 6: [0, 1, 2, 3, 5, 6] };

  const min = (m) => Math.round(m) * 60;
  const step = (kind, seconds, label, target) => {
    const s = { type: 'step', kind, duration: Math.max(Workout.LIMITS.minStep, Math.round(seconds)) };
    if (label) s.label = label;
    if (target) s.target = target;
    return s;
  };
  const repeat = (times, steps) => ({ type: 'repeat', times, steps });

  const warmup = (m = 10) => step('warmup', min(m), 'Rustig inlopen', 'easy');
  const cooldown = (m = 5) => step('cooldown', min(m), 'Rustig uitlopen', 'easy');

  // Elke sessiesoort: (minuten, context) -> { name, notes, items }
  const SESSIONS = {
    easy(total) {
      return {
        name: 'Rustige duurloop',
        notes: 'Rustig tempo (E): je kunt hele zinnen praten. Dit is de basis van je conditie; niet sneller lopen dan het doeltempo.',
        items: [step('run', min(total), 'Rustig', 'easy')],
      };
    },
    strides(total) {
      const n = 6;
      const body = Math.max(10, total - n - 3);
      return {
        name: 'Duurloop met versnellingen',
        notes: 'Rustige duurloop met aan het eind korte, ontspannen versnellingen (R-tempo): goed voor je pas en snelheid zonder vermoeiend te zijn.',
        items: [step('run', min(body), 'Rustig', 'easy'), repeat(n, [step('fast', 20, 'Versnelling', 'repetition'), step('easy', 40, 'Rustig dribbelen')]), cooldown(3)],
      };
    },
    long(total) {
      return {
        name: 'Lange duurloop',
        notes: 'De langste loop van de week, helemaal in rustig tempo (E). Liever iets te langzaam dan te snel.',
        items: [step('run', min(total), 'Rustig, lang', 'easy')],
      };
    },
    intervals(total, { phase, goal, weekMinutes }) {
      // I-tempo: blokken van 2-4 min, herstel ~2/3 van de blokduur. Totaal
      // I-werk max ~8% van het weekvolume (Daniels), minimaal 8 min.
      const rep = phase === 'peak' && goal === 5000 ? 2 : 3;
      const rec = rep === 2 ? 1.5 : 2;
      const maxWork = Math.max(8, Math.min(20, weekMinutes * 0.08));
      const reps = Math.max(3, Math.min(8, Math.floor(Math.min(maxWork, total - 15) / rep)));
      return {
        name: `Intervallen ${reps}× ${rep} min`,
        notes: `Na de warming-up ${reps} blokken van ${rep} minuten op intervaltempo (I): zwaar maar beheerst, ongeveer je 3-5 km-wedstrijdtempo. Rustig dribbelen tussendoor.`,
        items: [warmup(10), repeat(reps, [step('fast', min(rep), 'Interval', 'interval'), step('easy', rec * 60, 'Herstel dribbelen', 'easy')]), cooldown(Math.max(5, total - 10 - reps * (rep + rec)))],
      };
    },
    threshold(total, { weekMinutes, phase }) {
      // T-tempo: blokken van 6-10 min met 1-2 min dribbelen, max ~10% van de week.
      const block = phase === 'base' ? 6 : phase === 'build' ? 8 : 10;
      const maxWork = Math.max(12, Math.min(30, weekMinutes * 0.1));
      const blocks = Math.max(2, Math.min(4, Math.floor(Math.min(maxWork, total - 15) / block)));
      return {
        name: `Drempelblokken ${blocks}× ${block} min`,
        notes: `${blocks} blokken van ${block} minuten op drempeltempo (T): comfortabel zwaar, je kunt nog korte zinnen zeggen. 90 seconden dribbelen tussendoor.`,
        items: [warmup(10), repeat(blocks, [step('run', min(block), 'Drempeltempo', 'threshold'), step('easy', 90, 'Dribbelen', 'easy')]), cooldown(Math.max(5, total - 10 - blocks * (block + 1.5)))],
      };
    },
    racepace(total, { goal }) {
      // Wedstrijdspecifiek: halve marathon op M/T-grens, anders I/T.
      if (goal === 21098) {
        const block = Math.max(10, Math.min(20, Math.round((total - 20) / 2)));
        return {
          name: `Wedstrijdtempo 2× ${block} min`,
          notes: 'Twee lange blokken op (iets sneller dan) marathontempo (M): zo voelt je halve-marathontempo straks vertrouwd.',
          items: [warmup(10), repeat(2, [step('run', min(block), 'Wedstrijdtempo', 'marathon'), step('easy', 180, 'Dribbelen', 'easy')]), cooldown(5)],
        };
      }
      const reps = goal === 5000 ? 5 : 4;
      const rep = goal === 5000 ? 3 : 5;
      const target = goal === 5000 ? 'interval' : 'threshold';
      return {
        name: `Wedstrijdtempo ${reps}× ${rep} min`,
        notes: `Blokken op je doeltempo voor de ${GOALS[goal].label} (${goal === 5000 ? 'intervaltempo, I' : 'drempeltempo, T'}). Ontspannen blijven, het tempo moet vertrouwd gaan voelen.`,
        items: [warmup(10), repeat(reps, [step('run', min(rep), 'Wedstrijdtempo', target), step('easy', 120, 'Dribbelen', 'easy')]), cooldown(5)],
      };
    },
    race(_, { goal, raceSeconds }) {
      return {
        name: `Wedstrijd: ${GOALS[goal].label}`,
        notes: 'Wedstrijddag! Rustig inlopen met een paar versnellingen, start beheerst en versnel in de tweede helft. De app loopt op tijd: tik op ⏭ als je over de finish bent.',
        items: [warmup(10), repeat(3, [step('fast', 15, 'Versnelling', 'repetition'), step('walk', 45, 'Wandelen')]), step('run', raceSeconds, 'Wedstrijd'), step('cooldown', min(10), 'Uitwandelen')],
      };
    },
  };

  // Welke sessies in een week, op volgorde van de loopdagen.

  // ---------- schema op maat volgens de Souplessemethode ----------
  //
  // Klaas Lok (Het duurloopmisverstand): geen lange langzame duurlopen, maar
  // extensieve intervallen over ~200, ~400 en ~800/1000 m, snel maar
  // ontspannen, met herstel over dezelfde afstand als het interval (200 m
  // snel, 200 m herstel: eerst ~20 s wandelen, dan dribbelen), plus een wisselduurloop. Max ~1,5 uur per keer.
  // 2 trainingen per week: korte intervallen (om de week 200/400 m) en een
  // lange training (om de week wisselduurloop / 800-1000 m-intervallen).
  // 3 per week: 200 m, 400 m en de lange training.

  // Opbouw per doel: [start, top] aantal herhalingen of minuten.
  const SOUPLESSE = {
    5000: { r200: [8, 16], r400: [6, 10], long: 800, rLong: [4, 7], wissel: [30, 45] },
    10000: { r200: [8, 16], r400: [6, 12], long: 1000, rLong: [4, 7], wissel: [35, 60] },
    21098: { r200: [8, 14], r400: [6, 12], long: 1000, rLong: [5, 8], wissel: [40, 80] },
  };
  const SP_TARGET = { 200: 'sp200', 400: 'sp400', 800: 'sp800', 1000: 'sp800' };
  // Zonder wedstrijdtijd: afgestemd op ~35 min op de 5 km (zoals het vaste schema).
  const SP_DEFAULT_PACE = { 200: 300, 400: 300, 800: 300, 1000: 300 };

  function intervalSeconds(meters, vdot) {
    const paces = vdot && Zones.souplessePaces(vdot);
    const range = paces && paces[SP_TARGET[meters]];
    const pace = range ? (range[0] + range[1]) / 2 : SP_DEFAULT_PACE[meters];
    return Math.max(30, Math.round((pace * meters) / 1000 / 5) * 5);
  }

  // Lok: hooguit ~1,5 uur per training (inclusief 15 min in- en uitlopen).
  const SP_MAX_SECONDS = 90 * 60;

  function spIntervals(wanted, meters, vdot) {
    const sec = intervalSeconds(meters, vdot);
    const perRep = sec + Workout.souplesseRecoverySeconds(meters);
    const times = Math.max(3, Math.min(wanted, Math.floor((SP_MAX_SECONDS - min(15)) / perRep)));
    const tempo = meters === 200 ? 'rond je 3 km-tempo' : meters === 400 ? 'tussen je 5 en 10 km-tempo' : 'rond je 10 km-tempo of iets rustiger';
    return {
      name: `${times} × ${meters} m souplesse`,
      notes: `${times} × ~${meters} m snel maar ontspannen, ${tempo}. Herstel ~${Workout.souplesseRecoveryMeters(meters)} m (${meters === 1000 ? 'bij 1000 m 800 m, zoals Lok' : 'even ver als het interval'}, ${Workout.formatDuration(Workout.souplesseRecoverySeconds(meters))}): eerst ~20 s wandelen, dan heel rustig dribbelen. Ontspannen schouders, losse armen, soepele pas; verzuren is niet de bedoeling.`,
      items: [warmup(10), repeat(times, [{ ...step('fast', sec, `Snel & ontspannen (~${meters} m)`, SP_TARGET[meters]), distance: meters }, ...Workout.souplesseRecoverySteps(meters)]), cooldown(5)],
    };
  }

  function spWissel(minutes) {
    const blocks = Math.max(2, Math.round((minutes - 15) / 5));
    return {
      name: `Wisselduurloop ${15 + blocks * 5} min`,
      notes: 'Rustige duurloop met elke 5 minuten een versnelling van 20 s (geen sprint, ontspannen blijven). Vervangt de lange langzame duurloop.',
      items: [warmup(10), repeat(blocks, [step('easy', 280, 'Rustig lopen', 'easy'), step('fast', 20, 'Versnelling (geen sprint)', 'sp200')]), cooldown(5)],
    };
  }

  const lerp = ([a, b], t) => Math.round(a + (b - a) * t);

  // Bouwt een schema van startDate tot de wedstrijd op goalDate.
  // baseMinutes wordt niet meer gebruikt (Souplesse bouwt op herhalingen).
  function generatePlan({ goalDistance, goalDate, startDate, daysPerWeek = 2, weekdays, vdot = null, goalTime = null, planId }) {
    const goal = Number(goalDistance);
    if (!GOALS[goal]) throw new Error('Kies 5 km, 10 km of halve marathon');
    if (!Workout.isDate(goalDate) || !Workout.isDate(startDate)) throw new Error('Ongeldige datum');
    const days = Math.max(2, Math.min(3, Math.round(daysPerWeek) || 2));
    const runDays = (weekdays && weekdays.length === days ? weekdays : DEFAULT_DAYS[days]).slice().sort((a, b) => a - b);
    const firstMonday = Stats.weekStart(startDate);
    const raceMonday = Stats.weekStart(goalDate);
    const weeks = Math.round((Date.parse(raceMonday) - Date.parse(firstMonday)) / (7 * 86400000)) + 1;
    if (weeks < 4) throw new Error('Kies een wedstrijd minstens 4 weken vooruit');
    if (weeks > 24) throw new Error('Kies een wedstrijd binnen 24 weken');

    const g = GOALS[goal];
    const sp = SOUPLESSE[goal];
    const taperWeeks = goal === 21098 ? 2 : 1;
    const buildWeeks = weeks - taperWeeks;
    const raceSeconds = goalTime || (vdot ? Zones.predictTime(vdot, goal) : null) || { 5000: 30, 10000: 60, 21098: 130 }[goal] * 60;

    const out = [];
    for (let w = 0; w < weeks; w++) {
      const isTaper = w >= buildWeeks;
      const isRaceWeek = w === weeks - 1;
      const recovery = !isTaper && w > 0 && (w + 1) % 4 === 0;
      const phase = isTaper ? 'taper' : w < Math.ceil(buildWeeks / 3) ? 'base' : w < Math.ceil((buildWeeks * 2) / 3) ? 'build' : 'peak';
      const progress = buildWeeks > 1 ? Math.min(1, w / (buildWeeks - 1)) : 1;
      const scale = isTaper ? 0.6 : recovery ? 0.7 : 1;
      const reps = (range) => Math.max(3, Math.round(lerp(range, progress) * scale));
      const odd = w % 2 === 0;

      const short200 = () => spIntervals(reps(sp.r200), 200, vdot);
      const short400 = () => spIntervals(reps(sp.r400), 400, vdot);
      const long = () => (odd ? spWissel(Math.round(lerp(sp.wissel, progress) * (isTaper ? 0.7 : recovery ? 0.8 : 1))) : spIntervals(reps(sp.rLong), sp.long, vdot));
      let builders;
      if (isRaceWeek) builders = [() => spIntervals(6, 200, vdot)];
      else if (days === 3) builders = [short200, short400, long];
      else builders = [odd ? short200 : short400, long];

      const monday = Stats.addDays(firstMonday, 7 * w);
      const sessions = [];
      builders.forEach((build, i) => {
        const date = Stats.addDays(monday, runDays[i]);
        if (date < startDate) return;
        // Niet op of vlak voor de wedstrijd: tot en met twee dagen ervoor.
        if (date >= Stats.addDays(goalDate, -1)) return;
        sessions.push({ date, type: 'souplesse', ...build() });
      });
      if (isRaceWeek) sessions.push({ date: goalDate, type: 'race', ...SESSIONS.race(0, { goal, raceSeconds }) });

      out.push({
        week: w + 1,
        monday,
        phase,
        recovery,
        minutes: Math.round(sessions.reduce((s, x) => s + Workout.totalDuration(x) / 60, 0)),
        sessions: sessions.map((x) => ({
          ...x,
          name: `${g.label} wk ${w + 1}: ${x.name}`.slice(0, Workout.LIMITS.nameLength),
          planId,
        })),
      });
    }
    return out;
  }

  // Trainingsrecords (voor Store.trainings.put) uit een gegenereerd schema.
  function planToTrainings(weeks) {
    return weeks.flatMap((w) =>
      w.sessions.map((s) => Workout.sanitizeTraining({ name: s.name, notes: s.notes, items: s.items, plannedDates: [s.date], planId: s.planId }))
    );
  }

  const PHASE_LABELS = { base: 'Basis', build: 'Opbouw', peak: 'Wedstrijdspecifiek', taper: 'Afbouw (taper)' };

  return { loadSummary, warnings, runLoad, generatePlan, planToTrainings, GOALS, DEFAULT_DAYS, PHASE_LABELS, DEFAULT_RPE };
});
