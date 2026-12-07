// Analyse van één loopje met per-seconde data (streams): plan vs. werkelijk
// per stap, snelste stukken (best efforts), tempoverval, hartslagherstel en
// aerobe ontkoppeling. Gedeeld tussen browser (`window.Analysis`) en backend
// (strava.js rekent bij het ophalen de best efforts uit, exportXlsx.js het
// blad Intervallen). Geen DOM, alleen pure functies.
//
// Streams in compacte vorm (zie `compactStreams`): gelijke arrays per
// seconde-sample met t (s sinds start), d (m, cumulatief) en optioneel hr
// (bpm), alt (m) en cad (stappen/min).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Analysis = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EFFORT_DISTANCES = [400, 1000, 3000, 5000, 10000, 21098];
  // Soorten stappen waar het tempo telt; wandelen/rust is herstel.
  const EFFORT_KINDS = new Set(['run', 'fast']);
  const RECOVERY_KINDS = new Set(['walk', 'rest', 'easy']);
  // Marge rond het doeltempo voordat een stap "te snel/te traag" is.
  const PACE_MARGIN = 0.03;
  const MAX_SAMPLES = 30000; // ruim 8 uur bij 1 Hz

  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const round = (v, digits = 0) => (isNum(v) ? Math.round(v * 10 ** digits) / 10 ** digits : null);

  // Strava-streams (key_by_type=true) -> compacte vorm. Ook bruikbaar voor
  // andere bronnen die dezelfde sleutels leveren.
  function compactStreams(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const pick = (key) => (Array.isArray(raw[key]?.data) ? raw[key].data : Array.isArray(raw[key]) ? raw[key] : null);
    const t = pick('time') || pick('t');
    const d = pick('distance') || pick('d');
    if (!t || !d || t.length !== d.length || t.length < 2) return null;
    const n = Math.min(t.length, MAX_SAMPLES);
    const same = (arr) => (arr && arr.length === t.length ? arr.slice(0, n) : null);
    const hr = same(pick('heartrate') || pick('hr'));
    const alt = same(pick('altitude') || pick('alt'));
    const cad = same(pick('cadence') || pick('cad'));
    return {
      t: t.slice(0, n).map((x) => round(Number(x)) ?? 0),
      d: d.slice(0, n).map((x) => round(Number(x), 1) ?? 0),
      hr: hr ? hr.map((x) => (isNum(x) && x > 0 ? Math.round(x) : null)) : null,
      alt: alt ? alt.map((x) => round(Number(x), 1)) : null,
      cad: cad ? cad.map((x) => (isNum(x) ? Math.round(x) : null)) : null,
    };
  }

  // Lineaire interpolatie van de afstand op tijd `sec`.
  function distanceAt(s, sec) {
    const { t, d } = s;
    if (sec <= t[0]) return d[0];
    if (sec >= t[t.length - 1]) return d[d.length - 1];
    let lo = 0;
    let hi = t.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (t[mid] <= sec) lo = mid;
      else hi = mid;
    }
    const span = t[hi] - t[lo] || 1;
    return d[lo] + ((d[hi] - d[lo]) * (sec - t[lo])) / span;
  }

  // Eerste tijdstip (s) waarop afstand `meters` bereikt is, geïnterpoleerd.
  function timeAtDistance(s, meters, fromIndex = 0) {
    const { t, d } = s;
    for (let i = Math.max(1, fromIndex); i < d.length; i++) {
      if (d[i] >= meters) {
        const span = d[i] - d[i - 1];
        return span > 0 ? t[i - 1] + ((t[i] - t[i - 1]) * (meters - d[i - 1])) / span : t[i];
      }
    }
    return null;
  }

  // Snelste tijd (s) per afstand binnen het loopje (glijdend venster met
  // twee wijzers, geïnterpoleerd op de exacte afstand).
  function bestEfforts(s, distances = EFFORT_DISTANCES) {
    const out = {};
    if (!s || !s.t || s.t.length < 2) return out;
    const { t, d } = s;
    const total = d[d.length - 1] - d[0];
    for (const target of distances) {
      if (total < target) continue;
      let best = Infinity;
      let j = 0;
      for (let i = 0; i < d.length; i++) {
        // Kleinste j > i met d[j] - d[i] >= target.
        if (j <= i) j = i + 1;
        while (j < d.length && d[j] - d[i] < target) j++;
        if (j >= d.length) break;
        const span = d[j] - d[j - 1];
        const tj = span > 0 ? t[j - 1] + ((t[j] - t[j - 1]) * (d[i] + target - d[j - 1])) / span : t[j];
        const dur = tj - t[i];
        if (dur > 0 && dur < best) best = dur;
      }
      if (best < Infinity) {
        // Onzinnig snel (GPS-sprong): sneller dan 2:00 /km telt niet.
        if ((best / target) * 1000 >= 120) out[target] = Math.round(best);
      }
    }
    return out;
  }

  // Statistieken van het stuk tussen `start` en `end` (s sinds start).
  function segmentStats(s, start, end) {
    const duration = Math.max(0, end - start);
    const distance = s ? Math.max(0, distanceAt(s, end) - distanceAt(s, start)) : null;
    const out = { start: round(start), end: round(end), duration: round(duration), distance: round(distance), pace: null, avgHr: null, maxHr: null, hrStart: null, hrEnd: null };
    if (distance > 20 && duration > 0) out.pace = round((duration / distance) * 1000);
    if (s && s.hr) {
      let sum = 0;
      let n = 0;
      let max = 0;
      let first = null;
      let last = null;
      for (let i = 0; i < s.t.length; i++) {
        if (s.t[i] < start || s.t[i] > end) continue;
        const h = s.hr[i];
        if (!isNum(h)) continue;
        sum += h;
        n++;
        if (h > max) max = h;
        if (first === null) first = h;
        last = h;
      }
      if (n) {
        out.avgHr = Math.round(sum / n);
        out.maxHr = max;
        out.hrStart = first;
        out.hrEnd = last;
      }
    }
    return out;
  }

  // Hartslag op tijd `sec` (dichtstbijzijnde sample), of null.
  function hrAt(s, sec) {
    if (!s || !s.hr) return null;
    let best = null;
    let bestDiff = Infinity;
    for (let i = 0; i < s.t.length; i++) {
      const diff = Math.abs(s.t[i] - sec);
      if (diff < bestDiff && isNum(s.hr[i])) {
        best = s.hr[i];
        bestDiff = diff;
      }
      if (s.t[i] > sec + 5) break;
    }
    return bestDiff <= 5 ? best : null;
  }

  // ---------- stapgrenzen uit de app (runner) ----------

  // Compact logboek van een gelopen training voor in de geschiedenis:
  // de stappen (zonder aanloop) en de momenten waarop de klok liep of
  // stopte. marks = [[wandklok-ms, verstreken-ms, 1=loopt/0=stil], ...].
  function stepLogFromRun(state) {
    if (!state || !Array.isArray(state.steps)) return null;
    const lead = state.steps[0]?.kind === 'ready' ? state.steps[0].duration : 0;
    const steps = state.steps.filter((x) => x.kind !== 'ready').slice(0, 300).map((x) => {
      const out = { kind: x.kind, duration: x.duration };
      if (x.label) out.label = String(x.label).slice(0, 60);
      if (x.distance) out.distance = x.distance;
      if (x.target) out.target = x.target;
      if (x.rep) {
        out.rep = x.rep;
        out.reps = x.reps;
      }
      return out;
    });
    const marks = (state.marks || []).slice(0, 400).map(([wall, el, running]) => [Math.round(wall), Math.round(el - lead * 1000), running ? 1 : 0]);
    return { steps, marks };
  }

  // Wandklok-interval (ms) waarin stap `i` gelopen is, uit de marks. Bij
  // terugspoelen of pauzeren: van het eerste tot het laatste moment.
  function wallRangeForStep(log, i) {
    if (!log || !Array.isArray(log.marks) || !log.steps?.[i]) return null;
    let from = 0;
    for (let k = 0; k < i; k++) from += log.steps[k].duration * 1000;
    const to = from + log.steps[i].duration * 1000;
    let first = null;
    let last = null;
    const marks = log.marks;
    for (let k = 0; k < marks.length; k++) {
      const [wall, el, running] = marks[k];
      if (!running) continue;
      // Dit stuk loopt tot de volgende mark (of eindigt bij het einde van de training).
      const next = marks[k + 1];
      const elEnd = next ? el + (next[0] - wall) : Infinity;
      const lo = Math.max(el, from);
      const hi = Math.min(elEnd, to);
      if (hi <= lo) continue;
      const wLo = wall + (lo - el);
      const wHi = wall + (hi - el);
      if (first === null || wLo < first) first = wLo;
      if (last === null || wHi > last) last = wHi;
    }
    return first === null ? null : [first, last];
  }

  // ---------- plan over de streams leggen ----------

  // Bepaalt per geplande stap het stuk in de streams. Bronnen, beste eerst:
  //  1. rondes van het horloge (als het aantal gelijk is aan het aantal stappen);
  //  2. de echte stapgrenzen uit de app (stepLog), via de wandklok;
  //  3. het plan zelf: stappen achter elkaar vanaf de start, een stap met
  //     afstand eindigt op die afstand (zoals op de Watch), de rest op tijd.
  function planSegments({ steps = [], streams = null, laps = null, stepLog = null, activityStart = null } = {}) {
    const plan = steps.filter((x) => x && x.kind !== 'ready');
    if (!plan.length) return { source: null, segments: [] };
    const endT = streams ? streams.t[streams.t.length - 1] : Infinity;

    if (Array.isArray(laps) && laps.length === plan.length && laps.every((l) => isNum(l.start) && isNum(l.end))) {
      return { source: 'laps', segments: plan.map((step, i) => ({ step, start: laps[i].start, end: laps[i].end })) };
    }

    if (stepLog && activityStart && Array.isArray(stepLog.marks) && stepLog.marks.length) {
      const segments = [];
      plan.forEach((step, i) => {
        const range = wallRangeForStep({ ...stepLog, steps: plan }, i);
        if (!range) return;
        const start = (range[0] - activityStart) / 1000;
        const end = (range[1] - activityStart) / 1000;
        if (end > 0 && start < endT) segments.push({ step, start: Math.max(0, start), end: Math.min(endT, end) });
      });
      if (segments.length) return { source: 'app', segments };
    }

    const segments = [];
    let cursor = streams ? streams.t[0] : 0;
    for (const step of plan) {
      if (cursor >= endT) break;
      // Overgang tussen inspanning en herstel: de grens naar de echte
      // tempowisseling schuiven, anders loopt een kleine afwijking per stap op.
      const prev = segments[segments.length - 1];
      if (streams && prev && EFFORT_KINDS.has(prev.step.kind) !== EFFORT_KINDS.has(step.kind)) {
        cursor = snapToChange(streams, cursor, EFFORT_KINDS.has(step.kind) ? 1 : -1);
        prev.end = cursor;
      }
      let end = cursor + step.duration;
      if (step.distance && streams) {
        const at = timeAtDistance(streams, distanceAt(streams, cursor) + step.distance);
        end = at === null ? endT : at;
      }
      end = Math.min(end, endT);
      segments.push({ step, start: cursor, end });
      cursor = end;
    }
    return { source: 'plan', segments };
  }

  // Zoekt binnen ±SNAP_WINDOW s rond `t` het moment met de grootste
  // snelheidswissel in de verwachte richting (+1 = versnellen, -1 =
  // vertragen). Geen duidelijke wissel: `t` blijft staan.
  const SNAP_WINDOW = 20;
  const SNAP_SPAN = 8;
  function snapToChange(s, t, dir) {
    const t0 = s.t[0];
    const t1 = s.t[s.t.length - 1];
    let best = t;
    let bestScore = 0.5; // m/s verschil voordat we schuiven
    for (let c = Math.max(t0 + SNAP_SPAN, t - SNAP_WINDOW); c <= Math.min(t1 - SNAP_SPAN, t + SNAP_WINDOW); c++) {
      const before = (distanceAt(s, c) - distanceAt(s, c - SNAP_SPAN)) / SNAP_SPAN;
      const after = (distanceAt(s, c + SNAP_SPAN) - distanceAt(s, c)) / SNAP_SPAN;
      const score = dir * (after - before);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  // Oordeel over het tempo van een stap ten opzichte van een doel
  // { slow, fast } in s/km: 'ok', 'slow' of 'fast'.
  function verdict(pace, target) {
    if (!isNum(pace) || !target) return null;
    if (pace > target.slow * (1 + PACE_MARGIN)) return 'slow';
    if (pace < target.fast * (1 - PACE_MARGIN)) return 'fast';
    return 'ok';
  }

  const median = (xs) => {
    const s = xs.slice().sort((a, b) => a - b);
    if (!s.length) return null;
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  };

  // Volledige analyse van een loopje. `targetFor(step)` geeft het doeltempo
  // { slow, fast } van een stap of null (bv. uit Zones.targetPace).
  function analyse({ steps = [], streams = null, laps = null, stepLog = null, activityStart = null, targetFor = () => null } = {}) {
    const { source, segments: raw } = planSegments({ steps, streams, laps, stepLog, activityStart });
    const segments = raw.map(({ step, start, end }) => {
      const stats = segmentStats(streams, start, end);
      let target = null;
      if (EFFORT_KINDS.has(step.kind)) {
        target = targetFor(step) || null;
        // Stap met afstand zonder zone: doel = de geplande tijd op die afstand.
        if (!target && step.distance && step.duration) {
          const p = (step.duration / step.distance) * 1000;
          target = { slow: p, fast: p, fromDistance: true };
        }
      }
      return { step, ...stats, target, verdict: verdict(stats.pace, target) };
    });

    // Groepen van herhalingen met dezelfde soort en lengte (bv. 6 × 400 m).
    const efforts = segments.filter((x) => EFFORT_KINDS.has(x.step.kind) && x.step.rep && isNum(x.pace));
    const groups = new Map();
    for (const seg of efforts) {
      const key = `${seg.step.kind}|${seg.step.distance || seg.step.duration}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(seg);
    }

    const insights = [];
    for (const list of groups.values()) {
      if (list.length < 3) continue;
      const paces = list.map((x) => x.pace);
      const mean = paces.reduce((a, b) => a + b, 0) / paces.length;
      const sd = Math.sqrt(paces.reduce((a, b) => a + (b - mean) ** 2, 0) / paces.length);
      const cv = sd / mean;
      const head = (paces[0] + paces[1]) / 2;
      const tail = (paces[paces.length - 1] + paces[paces.length - 2]) / 2;
      const fade = tail / head - 1;
      const label = list[0].step.distance ? `${list.length} × ${list[0].step.distance} m` : `${list.length} herhalingen`;
      if (fade > 0.03) insights.push({ level: 'warn', code: 'fade', text: `${label}: de laatste twee waren ${Math.round(fade * 100)}% trager dan de eerste twee. Begin de volgende keer iets rustiger.`, value: round(fade, 3) });
      else if (fade < -0.03) insights.push({ level: 'info', code: 'negative', text: `${label}: je liep de laatste herhalingen ${Math.round(-fade * 100)}% sneller dan de eerste. Mooi opgebouwd.`, value: round(fade, 3) });
      if (cv <= 0.025) insights.push({ level: 'good', code: 'even', text: `${label}: heel gelijkmatig (spreiding ${(cv * 100).toFixed(1).replace('.', ',')}%).`, value: round(cv, 3) });
    }

    const fastTooFast = segments.filter((x) => x.verdict === 'fast').length;
    const slowCount = segments.filter((x) => x.verdict === 'slow').length;
    const judged = segments.filter((x) => x.verdict).length;
    if (judged && fastTooFast >= Math.max(2, judged / 2)) insights.push({ level: 'warn', code: 'too_fast', text: `${fastTooFast} van de ${judged} stappen sneller dan het doel. Snel maar ontspannen is genoeg; harder levert hier weinig extra op.` });
    if (judged && slowCount >= Math.max(2, judged / 2)) insights.push({ level: 'warn', code: 'too_slow', text: `${slowCount} van de ${judged} stappen trager dan het doel. Klopt je wedstrijdtijd in de Coach nog?` });

    // Hartslagherstel: daling in de eerste 60 s van een herstelstap na een inspanning.
    const drops = [];
    segments.forEach((seg, i) => {
      if (!RECOVERY_KINDS.has(seg.step.kind) || i === 0 || !EFFORT_KINDS.has(segments[i - 1].step.kind)) return;
      if (seg.duration < 45) return;
      const h0 = hrAt(streams, seg.start);
      const h1 = hrAt(streams, Math.min(seg.end, seg.start + 60));
      if (isNum(h0) && isNum(h1)) {
        const drop = h0 - h1;
        seg.hrDrop = drop;
        drops.push(drop);
      }
    });
    const hrRecovery = drops.length ? Math.round(median(drops)) : null;
    if (hrRecovery !== null && drops.length >= 2) {
      insights.push({ level: hrRecovery >= 20 ? 'good' : 'info', code: 'hrr', text: `Hartslagherstel: gemiddeld ${hrRecovery} slagen omlaag in de eerste minuut herstel.${hrRecovery < 12 ? ' Dat is weinig; neem eventueel iets langer herstel.' : ''}`, value: hrRecovery });
    }

    // Aerobe ontkoppeling bij een rustige duurloop zonder intervallen.
    const decoupling = efforts.length ? null : aerobicDecoupling(streams);
    if (decoupling !== null) {
      const pct = Math.round(decoupling * 1000) / 10;
      insights.push({ level: pct > 5 ? 'warn' : 'good', code: 'decoupling', text: `Ontkoppeling tempo/hartslag: ${String(pct).replace('.', ',')}%. ${pct > 5 ? 'Je hartslag liep op bij gelijk tempo: deze afstand is nog net te lang of te snel voor rustig.' : 'Onder 5%: je basis voor deze duur is goed.'}`, value: pct });
    }

    return { source, segments, insights, hrRecovery, decoupling };
  }

  // Verhouding snelheid/hartslag in de eerste tegen de tweede helft (zonder
  // de eerste 10 minuten opwarmen). > 0 = hartslag liep op. Alleen bij een
  // loopje van minstens 30 minuten met hartslag.
  function aerobicDecoupling(s) {
    if (!s || !s.hr) return null;
    const endT = s.t[s.t.length - 1];
    const from = Math.min(600, endT * 0.15);
    if (endT - from < 1200) return null;
    const mid = from + (endT - from) / 2;
    const a = segmentStats(s, from, mid);
    const b = segmentStats(s, mid, endT);
    if (!a.avgHr || !b.avgHr || !a.distance || !b.distance) return null;
    const ef1 = a.distance / a.duration / a.avgHr;
    const ef2 = b.distance / b.duration / b.avgHr;
    return round(ef1 / ef2 - 1, 4);
  }

  // Rondes (Strava-laps) -> [{start, end, distance}] in s sinds de start,
  // via de stream-indexen. Zonder streams: cumulatief uit de rondetijden.
  function lapsFromStrava(laps, streams) {
    if (!Array.isArray(laps) || !laps.length) return null;
    let cursor = 0;
    return laps.slice(0, 300).map((l) => {
      let start;
      let end;
      if (streams && isNum(l.start_index) && isNum(l.end_index) && streams.t[l.start_index] !== undefined) {
        start = streams.t[l.start_index];
        end = streams.t[Math.min(l.end_index, streams.t.length - 1)];
      } else {
        start = cursor;
        end = cursor + (Number(l.elapsed_time) || 0);
      }
      cursor = end;
      return { start: round(start), end: round(end), distance: round(Number(l.distance) || 0), name: l.name ? String(l.name).slice(0, 40) : null };
    });
  }

  // Punten voor een grafiek: tempo (s/km, gladgestreken over ~20 s) en
  // hartslag, hooguit `max` punten.
  function chartSeries(s, max = 400) {
    if (!s) return [];
    const n = s.t.length;
    const step = Math.max(1, Math.ceil(n / max));
    const out = [];
    for (let i = 0; i < n; i += step) {
      const t0 = s.t[i];
      const pace = (() => {
        const a = Math.max(0, t0 - 10);
        const b = Math.min(s.t[n - 1], t0 + 10);
        const dd = distanceAt(s, b) - distanceAt(s, a);
        return dd > 5 ? ((b - a) / dd) * 1000 : null;
      })();
      out.push({ t: t0, pace: pace && pace < 1500 ? Math.round(pace) : null, hr: s.hr ? s.hr[i] : null });
    }
    return out;
  }

  return {
    EFFORT_DISTANCES,
    compactStreams,
    distanceAt,
    timeAtDistance,
    bestEfforts,
    segmentStats,
    stepLogFromRun,
    wallRangeForStep,
    planSegments,
    verdict,
    analyse,
    aerobicDecoupling,
    lapsFromStrava,
    chartSeries,
  };
});
