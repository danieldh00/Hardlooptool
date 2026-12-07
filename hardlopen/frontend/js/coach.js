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
    if (load.status === 'hoog') out.push({ level: 'hoog', text: `Je belasting van de afgelopen week is ${String(load.ratio).replace('.', ',')}× je gemiddelde: een grote sprong vergroot de kans op blessures. Plan een paar rustige dagen.` });
    else if (load.status === 'opletten') out.push({ level: 'opletten', text: `Je bouwt snel op (belasting ${String(load.ratio).replace('.', ',')}× je gemiddelde). Houd de komende dagen rustig.` });

    const runs = history.filter((h) => !h.deleted).map((h) => ({ ...h, day: Stats.dayOf(h.startedAt, timeZone) }));
    const recentPain = runs.filter((h) => h.painArea && h.day >= Stats.addDays(day, -13));
    const severe = recentPain.filter((h) => h.painLevel >= 5 && h.day >= Stats.addDays(day, -6));
    if (severe.length) out.push({ level: 'hoog', text: `Je meldde flinke pijn (${Stats.painLabel(severe[0].painArea).toLowerCase()}, ${severe[0].painLevel}/10). Niet doorlopen op pijn: rust, en ga bij aanhoudende klachten naar een fysiotherapeut.` });
    else {
      const byArea = {};
      for (const h of recentPain) byArea[h.painArea] = (byArea[h.painArea] || 0) + 1;
      const repeated = Object.entries(byArea).find(([, n]) => n >= 2);
      if (repeated) out.push({ level: 'opletten', text: `${Stats.painLabel(repeated[0])}: ${repeated[1]}× pijn in twee weken. Loop rustiger of korter en houd het in de gaten.` });
    }

    // Geplande looptijd komende 7 dagen vs. gemiddelde van de vorige 3 weken.
    const past = runs.filter((h) => h.day >= Stats.addDays(day, -21) && h.day < day).reduce((s, h) => s + (h.elapsed || 0), 0) / 3;
    const ahead = trainings
      .filter((t) => !t.deleted)
      .reduce((s, t) => s + (t.plannedDates || []).filter((d) => d >= day && d <= Stats.addDays(day, 6)).length * Workout.totalDuration(t), 0);
    if (past >= 30 * 60 && ahead > past * 1.3) {
      out.push({ level: 'opletten', text: `De komende 7 dagen staat ${Math.round(ahead / 60)} min gepland, ${Math.round((ahead / past - 1) * 100)}% meer dan je gemiddelde week. Meer dan 10-30% erbij per week is riskant.` });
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
  function weekPlan(days, phase, weekIndex) {
    const q1 = phase === 'base' ? 'strides' : phase === 'peak' ? 'racepace' : 'intervals';
    const q2 = phase === 'base' ? 'strides' : 'threshold';
    // Bij 2-3 dagen wisselt de kwaliteitstraining per week.
    const alt = weekIndex % 2 === 0 ? q1 : q2;
    switch (days) {
      case 2:
        return [alt, 'long'];
      case 3:
        return [alt, 'easy', 'long'];
      case 4:
        return [q1, 'easy', q2, 'long'];
      case 5:
        return ['easy', q1, 'easy', q2, 'long'];
      default:
        return ['easy', q1, 'easy', q2, 'easy', 'long'];
    }
  }

  // Aandeel van het weekvolume per sessiesoort (genormaliseerd per week).
  const SHARE = { long: 0.34, intervals: 0.24, threshold: 0.24, racepace: 0.24, strides: 0.2, easy: 0.18 };

  // Bouwt een schema van startDate tot de wedstrijd op goalDate.
  // baseMinutes = huidige looptijd per week (gemiddelde laatste 4 weken).
  function generatePlan({ goalDistance, goalDate, startDate, daysPerWeek = 3, weekdays, vdot = null, goalTime = null, baseMinutes = 90, planId }) {
    const goal = Number(goalDistance);
    if (!GOALS[goal]) throw new Error('Kies 5 km, 10 km of halve marathon');
    if (!Workout.isDate(goalDate) || !Workout.isDate(startDate)) throw new Error('Ongeldige datum');
    const days = Math.max(2, Math.min(6, Math.round(daysPerWeek)));
    const runDays = (weekdays && weekdays.length === days ? weekdays : DEFAULT_DAYS[days]).slice().sort((a, b) => a - b);
    const firstMonday = Stats.weekStart(startDate);
    const raceMonday = Stats.weekStart(goalDate);
    const weeks = Math.round((Date.parse(raceMonday) - Date.parse(firstMonday)) / (7 * 86400000)) + 1;
    if (weeks < 4) throw new Error('Kies een wedstrijd minstens 4 weken vooruit');
    if (weeks > 24) throw new Error('Kies een wedstrijd binnen 24 weken');

    const g = GOALS[goal];
    const start = Math.max(60, Math.min(g.weekCap * 0.8, baseMinutes || 90));
    const peak = Math.min(g.weekCap, Math.max(start * 1.35, start + 30));
    const taperWeeks = goal === 21098 ? 2 : 1;
    const buildWeeks = weeks - taperWeeks;
    const raceSeconds = goalTime || (vdot ? Zones.predictTime(vdot, goal) : null) || { 5000: 30, 10000: 60, 21098: 130 }[goal] * 60;

    const out = [];
    for (let w = 0; w < weeks; w++) {
      const isTaper = w >= buildWeeks;
      const recovery = !isTaper && w > 0 && (w + 1) % 4 === 0;
      const phase = isTaper ? 'taper' : w < Math.ceil(buildWeeks / 3) ? 'base' : w < Math.ceil((buildWeeks * 2) / 3) ? 'build' : 'peak';
      const progress = buildWeeks > 1 ? Math.min(1, w / (buildWeeks - 1)) : 1;
      let weekMinutes = start + (peak - start) * progress;
      if (recovery) weekMinutes *= 0.75;
      if (isTaper) weekMinutes = peak * (w === weeks - 1 ? 0.5 : 0.75);

      const monday = Stats.addDays(firstMonday, 7 * w);
      let types = weekPlan(days, isTaper ? 'peak' : phase, w);
      if (recovery) types = types.map((t) => (t === 'intervals' || t === 'threshold' || t === 'racepace' ? 'strides' : t));
      // Wedstrijdweek: één korte prikkel op wedstrijdtempo, verder rustig.
      if (w === weeks - 1) types = types.map((t, i) => (i === 0 && t !== 'long' ? 'racepace' : 'easy'));
      const shareSum = types.reduce((s, t) => s + SHARE[t], 0);
      const longRange = g.long;

      const sessions = [];
      types.forEach((type, i) => {
        const date = Stats.addDays(monday, runDays[i]);
        if (date < startDate) return;
        // In de wedstrijdweek alleen tot en met twee dagen voor de wedstrijd.
        if (date >= goalDate || (w === weeks - 1 && date >= Stats.addDays(goalDate, -1))) return;
        let minutes = (weekMinutes * SHARE[type]) / shareSum;
        if (type === 'long') minutes = Math.min(longRange[1], Math.max(minutes, Math.min(longRange[0], weekMinutes * 0.4)));
        if (w === weeks - 1) minutes = Math.min(minutes, 30);
        minutes = Math.max(20, Math.round(minutes / 5) * 5);
        const s = SESSIONS[type](minutes, { phase, goal, weekMinutes });
        sessions.push({ date, type, ...s });
      });
      if (w === weeks - 1) sessions.push({ date: goalDate, type: 'race', ...SESSIONS.race(0, { goal, raceSeconds }) });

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
