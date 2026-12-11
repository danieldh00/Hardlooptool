// Router + alle schermen. Hash-routes (#/...) zodat de app onder elk
// basispad werkt: onder Ingress, via de tunnel en als geïnstalleerde PWA.
(() => {
  const { KINDS, TARGETS, PRESETS, PROGRAMS, findPreset, flatten, totalDuration, formatDuration, formatSpoken, formatDistance, sanitizeTraining } = Workout;
  const app = document.getElementById('app');
  const READY = { label: 'Klaar voor de start', color: '#475569' };

  let online = true;
  let loginRequired = false;
  let cleanupView = null;

  // ---------- hulpjes ----------

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function kindInfo(kind) {
    return kind === 'ready' ? READY : KINDS[kind] || KINDS.run;
  }

  function toast(message) {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => (el.hidden = true), 3000);
  }

  function setStatus() {
    const bar = document.getElementById('status');
    const pending = Store.trainings.dirty().length + Store.history.dirty().length + Store.profile.dirty().length;
    if (!online) {
      bar.textContent = pending ? `Offline — ${pending} wijziging(en) worden later bewaard` : 'Offline — alles werkt gewoon door';
      bar.hidden = false;
    } else {
      bar.hidden = true;
    }
  }

  async function syncNow() {
    try {
      await Api.sync();
      online = true;
      loginRequired = false;
    } catch (err) {
      if (err instanceof Api.ApiError && err.status === 401) {
        // Uitgelogd (bv. code of wachtwoord gewijzigd): meteen afschermen.
        const was = loginRequired;
        loginRequired = true;
        if (!was && !location.hash.startsWith('#/run')) render();
      } else if (!(err instanceof Api.ApiError)) online = false;
    }
    setStatus();
  }

  // ---------- profiel (zones, doel) ----------

  const PROFILE_ID = 'athlete';

  function profile() {
    return Store.profile.get(PROFILE_ID) || {};
  }

  function saveProfile(patch) {
    const { dirty, ...cur } = profile(); // eslint-disable-line no-unused-vars
    return Store.profile.put({ ...cur, ...patch, id: PROFILE_ID });
  }

  // ---------- actief schema ----------
  // Het schema dat de loper nu volgt staat in het profiel (activeProgram):
  // een id uit PROGRAMS, 'custom' (schema op maat van de Coach) of niets.
  // Met een keuze tonen overzicht, planning en weekplanning alleen dat
  // schema; de rest staat ingeklapt onder "Andere schema's".
  const CUSTOM_PROGRAM = 'custom';

  function activeProgramId() {
    const id = profile().activeProgram;
    return id === CUSTOM_PROGRAM || PROGRAMS.some((p) => p.id === id) ? id : null;
  }

  function setActiveProgram(id) {
    saveProfile({ activeProgram: id || null });
    syncNow();
  }

  // Schema's voor de keuzelijsten: alleen het actieve (geen bij schema op
  // maat), plus het schema van een al gekozen training zodat die zichtbaar blijft.
  function visiblePrograms(selected) {
    const active = activeProgramId();
    if (!active) return PROGRAMS;
    return PROGRAMS.filter((p) => p.id === active || (selected && p.trainings.some((t) => `preset:${t.presetId}` === selected)));
  }

  function currentVdot() {
    const p = profile();
    return p.raceDistance && p.raceTime ? Zones.vdotFromRace(p.raceDistance, p.raceTime) : null;
  }

  // "I 4:45–4:55 /km" of alleen de zone als er nog geen racetijd is.
  function targetText(target, vdot) {
    if (!target || !TARGETS[target]) return '';
    const paces = vdot && Zones.trainingPaces(vdot);
    return paces ? `${TARGETS[target].short} · ${Zones.formatRange(paces[target])}` : TARGETS[target].label;
  }

  const ownTrainings = () => Store.trainings.all().filter((t) => !t.planId);

  // Loopjes uit de app plus Strava-loopjes (zie Stats.combinedRuns).
  const allRuns = () => Stats.combinedRuns(Store.history.all(), Store.activities.all());

  // "5,2 km · 5:31 /km · ♥ 152"
  function activityLine(a) {
    const parts = [];
    if (a.distance) parts.push(Workout.formatDistance(Math.round(a.distance)));
    const pace = Stats.paceOf(a.distance, a.movingTime);
    if (pace) parts.push(`${Zones.formatPace(pace)} /km`);
    if (a.avgHr) parts.push(`♥ ${Math.round(a.avgHr)}`);
    if (a.elevation >= 20) parts.push(`↗ ${Math.round(a.elevation)} m`);
    return parts.join(' · ');
  }

  // Timeline-strookje: elke stap een gekleurd blokje naar rato van de duur.
  function strip(steps) {
    const total = steps.reduce((s, x) => s + x.duration, 0) || 1;
    return `<div class="strip">${steps
      .map((s) => `<span style="flex:${s.duration / total};background:${kindInfo(s.kind).color}"></span>`)
      .join('')}</div>`;
  }

  function summary(training) {
    const byKind = Workout.durationByKind(training);
    return Object.keys(KINDS)
      .filter((k) => byKind[k])
      .map((k) => `<span class="chip"><i style="background:${KINDS[k].color}"></i>${esc(KINDS[k].label)} ${formatDuration(byKind[k])}</span>`)
      .join('');
  }

  function formatDate(ms) {
    return new Date(ms).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }

  function formatTime(ms) {
    return new Date(ms).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  }

  // Lokale kalenderdag als 'JJJJ-MM-DD' (niet UTC: 's avonds laat is het
  // anders al "morgen").
  function isoDay(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function formatDay(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  // Link naar het Apple `.workout`-bestand van een training. `id` is een
  // eigen training of 'preset-<presetId>'. De klik wordt afgehandeld in
  // onWatchClick (eerst synchroniseren als de server de training nog niet kent).
  function watchLink(id, small) {
    const rec = id.startsWith('preset-') ? null : Store.trainings.get(id);
    const sent = Store.watchSent()[id];
    const state = !sent ? '' : rec && sent !== rec.updatedAt ? ' (gewijzigd)' : ' ✓';
    return `<a class="btn${small ? ' small' : ''}" data-watch="${esc(id)}" href="api/watch/${encodeURIComponent(id)}.workout">⌚ Naar Watch${state}</a>`;
  }

  async function onWatchClick(e) {
    const link = e.target.closest('a[data-watch]');
    if (!link) return;
    const id = link.dataset.watch;
    const own = !id.startsWith('preset-');
    // Zonder verbinding of inlog geeft de server een foutpagina waar je in
    // de geïnstalleerde app niet meer vanaf komt: dan niet navigeren.
    if (!online || loginRequired) {
      e.preventDefault();
      return toast(loginRequired ? 'Log eerst in om naar de Watch te sturen' : 'Geen verbinding met de server');
    }
    let rec = own ? Store.trainings.get(id) : null;
    if (rec && rec.dirty) {
      e.preventDefault();
      await syncNow();
      rec = Store.trainings.get(id);
      if (!rec || rec.dirty) return toast('Synchroniseren mislukt, probeer het opnieuw');
      Store.markWatchSent(id, rec.updatedAt);
      location.href = link.href;
      return;
    }
    Store.markWatchSent(id, rec ? rec.updatedAt : 1);
  }

  function navigate(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  // ---------- router ----------

  function render() {
    if (cleanupView) {
      cleanupView();
      cleanupView = null;
    }
    // Handlers van het vorige scherm weg, anders reageren ze op dit scherm.
    app.onclick = app.onsubmit = app.onchange = app.oninput = null;
    const [hashPath, query = ''] = (location.hash || '#/').split('?');
    const [, route, id] = hashPath.split('/');
    const notice = new URLSearchParams(query).get('strava');
    if (notice) {
      toast({ gekoppeld: 'Strava gekoppeld, loopjes worden opgehaald', geweigerd: 'Strava-koppeling geannuleerd', rechten: 'Geef toegang tot je activiteiten om te koppelen', fout: 'Koppelen mislukt, probeer het opnieuw' }[notice] || 'Strava');
      window.history.replaceState(null, '', `#/${route || ''}`);
      if (notice === 'gekoppeld') stravaSync(true);
    }
    document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('active', a.dataset.route === (route || '')));
    document.body.classList.toggle('running', route === 'run');
    window.scrollTo(0, 0);
    // Afgeschermd: zegt de server "niet ingelogd", dan is alleen het
    // inlogscherm zichtbaar (ook als dit toestel lokaal nog data heeft).
    // Uitzondering: een training die al loopt, die mag doorlopen.
    document.body.classList.toggle('locked', loginRequired);
    const activeRun = Store.activeRun();
    if (loginRequired && !(route === 'run' && activeRun && !activeRun.finished)) return renderLogin();
    switch (route) {
      case 'edit':
        return renderEditor(id);
      case 'run':
        return renderRun(id);
      case 'plan':
        return renderPlan();
      case 'week':
        return renderWeek(new URLSearchParams(query).get('start'));
      case 'route':
        return renderRoute();
      case 'coach':
        return renderCoach();
      case 'history':
        return renderHistory();
      case 'log':
        return id === 'new' ? renderAddRun() : renderLog(id);
      case 'progress':
        return renderProgress();
      case 'analyse':
        return renderAnalysis(id);
      case 'settings':
        if (id === 'api' || id === 'koppeling') {
          cleanupView = () => AccessUi.leave();
          return AccessUi.render(id, { app, esc, toast, formatDate, formatTime, loginRequired, isCurrent: () => location.hash.split('?')[0] === `#/settings/${id}` });
        }
        return renderSettings();
      case 'login':
        return renderLogin();
      default:
        return renderHome();
    }
  }

  // ---------- overzicht ----------

  function renderHome() {
    const trainings = ownTrainings().sort((a, b) => a.name.localeCompare(b.name, 'nl'));
    const active = Store.activeRun();
    const followed = activeProgramId();
    const hasCustom = plansList().length > 0;
    const others = PROGRAMS.filter((p) => p.id !== followed);
    const showCustomOther = hasCustom && followed !== CUSTOM_PROGRAM;
    const otherHtml = `
      ${others.map((p) => programCard(p)).join('')}
      ${showCustomOther ? customPlanCard(false) : ''}
      <section>
        <h2>Voorbeelden</h2>
        ${PRESETS.map((p) => trainingCard(p, true)).join('')}
      </section>`;
    const otherCount = others.length + (showCustomOther ? 1 : 0);
    app.innerHTML = `
      ${goalCard()}
      ${warningsHtml()}
      ${active && !active.finished ? `
        <a class="resume card" href="#/run/active">
          <strong>▶ Training bezig: ${esc(active.name)}</strong>
          <span>Tik om verder te gaan</span>
        </a>` : ''}
      ${followed === CUSTOM_PROGRAM ? customPlanCard(true) : ''}
      ${followed && followed !== CUSTOM_PROGRAM ? programCard(PROGRAMS.find((p) => p.id === followed), true) : ''}
      <section>
        <div class="section-head">
          <h2>Mijn trainingen</h2>
          <a class="btn primary small" href="#/edit/new">+ Nieuw</a>
        </div>
        ${trainings.length === 0 ? '<p class="muted">Nog geen eigen trainingen. Maak er een of begin met een voorbeeld hieronder.</p>' : ''}
        ${trainings.map((t) => trainingCard(t, false)).join('')}
      </section>
      ${followed ? `
        <details class="other-programs">
          <summary><strong>Andere schema's en voorbeelden</strong> <span class="muted small">${otherCount} schema${otherCount === 1 ? '' : "'s"} · ${PRESETS.length} voorbeelden</span></summary>
          ${otherHtml}
        </details>` : `
        <p class="card muted small">⭐ Volg je een schema? Tik bij dat schema op <strong>Dit schema volgen</strong>: dan staat alleen dat schema hier en in de planning, en klappen de andere in.</p>
        ${otherHtml}`}`;

    app.onclick = (e) => {
      const follow = e.target.closest('[data-follow]');
      if (follow) {
        setActiveProgram(follow.dataset.follow);
        toast(follow.dataset.follow ? 'Dit schema volg je nu' : 'Je volgt geen schema meer');
        window.scrollTo(0, 0);
        return renderHome();
      }
      const btn = e.target.closest('[data-copy]');
      if (!btn) return;
      const { presetId, week, session, ...rest } = findPreset(btn.dataset.copy); // eslint-disable-line no-unused-vars
      const saved = Store.trainings.put(JSON.parse(JSON.stringify(rest)));
      syncNow();
      navigate(`#/edit/${saved.id}`);
    };
  }

  // Loopjes van een voorbeeld/schema krijgen trainingId 'preset-<presetId>'
  // in de geschiedenis; zo weet het schema welke trainingen al gedaan zijn.
  function presetTrainingId(presetId) {
    return `preset-${presetId}`;
  }

  function completedPresetIds() {
    return new Set(Store.history.all().filter((h) => h.completed && h.trainingId).map((h) => h.trainingId));
  }

  function programCard(program, followed = false) {
    const done = completedPresetIds();
    const isDone = (t) => done.has(presetTrainingId(t.presetId));
    const count = program.trainings.filter(isDone).length;
    const next = program.trainings.find((t) => !isDone(t));
    const weeks = [...new Set(program.trainings.map((t) => t.week))];
    return `
      <section>
        <div class="section-head">
          <h2>${followed ? '⭐ Mijn schema' : 'Schema'}: ${esc(program.name)}</h2>
          ${followButton(program.id, followed)}
        </div>
        <article class="card program">
          <p class="notes">${esc(program.description)}</p>
          <div class="program-progress"><span style="width:${(count / program.trainings.length) * 100}%"></span></div>
          <p class="muted small">${count} van ${program.trainings.length} trainingen gedaan</p>
          ${next ? `
            <div class="program-next">
              <div>
                <strong>Volgende: ${esc(next.name)}</strong>
                <span class="muted small">${esc(next.summary || next.notes)} · ${formatDuration(totalDuration(next))}</span>
              </div>
              <a class="btn primary" href="#/run/${encodeURIComponent(`preset:${next.presetId}`)}">▶ Start</a>
            </div>` : '<p><strong>🎉 Schema afgerond!</strong></p>'}
          <details>
            <summary>Alle trainingen</summary>
            ${weeks.map((w) => `
              <h4>Week ${w}</h4>
              ${program.trainings.filter((t) => t.week === w).map((t) => `
                <div class="program-row ${isDone(t) ? 'done' : ''}">
                  <span class="program-check">${isDone(t) ? '✅' : '○'}</span>
                  <div class="program-info">
                    <strong>Training ${t.session}</strong>
                    <span class="muted small">${esc(t.summary || t.notes)} · ${formatDuration(totalDuration(t))}</span>
                  </div>
                  <button class="icon" data-copy="${esc(t.presetId)}" aria-label="Kopiëren en aanpassen" title="Kopiëren en aanpassen">✎</button>
                  <a class="btn small" href="#/run/${encodeURIComponent(`preset:${t.presetId}`)}">▶</a>
                </div>`).join('')}`).join('')}
          </details>
        </article>
      </section>`;
  }

  function followButton(id, followed) {
    return followed
      ? '<button class="btn small" data-follow="">Niet meer volgen</button>'
      : `<button class="btn small" data-follow="${esc(id)}">⭐ Dit schema volgen</button>`;
  }

  // Kaart voor het schema op maat (Coach): voortgang en de volgende training.
  function customPlanCard(followed) {
    const plans = plansList();
    const plan = plans.find((x) => x.next) || plans[plans.length - 1];
    return `
      <section>
        <div class="section-head">
          <h2>${followed ? '⭐ Mijn schema' : 'Schema'}: op maat</h2>
          ${followButton(CUSTOM_PROGRAM, followed)}
        </div>
        <article class="card program">
          ${plan ? `
            <p class="notes">${esc(plan.name)} · ${esc(formatDay(plan.first))} t/m ${esc(formatDay(plan.last))}</p>
            <div class="program-progress"><span style="width:${plan.count ? (plan.finished / plan.count) * 100 : 0}%"></span></div>
            <p class="muted small">${plan.finished} van ${plan.count} trainingen gedaan</p>
            ${plan.next ? `
              <div class="program-next">
                <div>
                  <strong>Volgende: ${esc(plan.next.t.name)}</strong>
                  <span class="muted small">${esc(plan.next.d === isoDay() ? 'Vandaag' : formatDay(plan.next.d))} · ${esc(Workout.outline(plan.next.t))}</span>
                </div>
                <a class="btn primary" href="#/run/${encodeURIComponent(plan.next.t.id)}">▶ Start</a>
              </div>` : '<p><strong>🎉 Schema afgerond!</strong></p>'}` : '<p class="muted">Nog geen schema op maat. Maak er een bij de Coach.</p>'}
          <div class="actions"><a class="btn small" href="#/coach">Naar de Coach</a> <a class="btn small" href="#/plan">Planning</a></div>
        </article>
      </section>`;
  }

  // Geplande dagen vanaf vandaag.
  function upcoming(t) {
    const today = isoDay();
    return (t.plannedDates || []).filter((d) => d >= today);
  }

  function trainingCard(t, isPreset) {
    const steps = flatten(t);
    const id = isPreset ? `preset:${t.presetId}` : t.id;
    return `
      <article class="card training">
        <div class="training-head">
          <h3>${esc(t.name)}</h3>
          <span class="total">${formatDuration(totalDuration(t))}</span>
        </div>
        ${strip(steps)}
        <div class="chips">${summary(t)}</div>
        ${t.notes ? `<p class="notes">${esc(t.notes)}</p>` : ''}
        ${upcoming(t).length ? `<p class="muted small">📆 Gepland: ${upcoming(t).map(formatDay).join(', ')}</p>` : ''}
        <div class="actions">
          <a class="btn primary" href="#/run/${encodeURIComponent(id)}">▶ Start</a>
          ${watchLink(isPreset ? presetTrainingId(t.presetId) : t.id)}
          ${isPreset
            ? `<button class="btn" data-copy="${esc(t.presetId)}">Kopiëren en aanpassen</button>`
            : `<a class="btn" href="#/edit/${esc(t.id)}">Bewerken</a>`}
        </div>
      </article>`;
  }

  // ---------- editor ----------

  function blankStep(kind = 'run', duration = 60) {
    return { type: 'step', kind, duration };
  }

  function renderEditor(id) {
    const existing = id && id !== 'new' ? Store.trainings.get(id) : null;
    if (id && id !== 'new' && !existing) {
      app.innerHTML = '<p class="muted">Deze training bestaat niet (meer).</p><a class="btn" href="#/">Terug</a>';
      return;
    }
    const draft = existing
      ? JSON.parse(JSON.stringify({ id: existing.id, name: existing.name, notes: existing.notes || '', items: existing.items, plannedDates: upcoming(existing), fromPreset: existing.fromPreset }))
      : { name: '', notes: '', plannedDates: [], items: [blankStep('warmup', 300), { type: 'repeat', times: 5, steps: [blankStep('run', 60), blankStep('walk', 90)] }, blankStep('cooldown', 300)] };

    const kindOptions = (selected) =>
      Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${k === selected ? 'selected' : ''}>${esc(v.label)}</option>`).join('');

    function stepRow(step, path, canUp, canDown) {
      const m = Math.floor(step.duration / 60);
      const s = step.duration % 60;
      return `
        <div class="step" data-path="${path}" style="--kind:${KINDS[step.kind].color}">
          <div class="step-main">
            <select data-field="kind" aria-label="Soort">${kindOptions(step.kind)}</select>
            <div class="duration">
              <input data-field="min" type="number" inputmode="numeric" min="0" max="240" value="${m}" aria-label="Minuten"><span>min</span>
              <input data-field="sec" type="number" inputmode="numeric" min="0" max="59" value="${s}" aria-label="Seconden"><span>s</span>
            </div>
          </div>
          <label class="step-watch">🎯 Tempo
            <select data-field="target" aria-label="Doeltempo">
              <option value="">geen</option>
              ${Object.entries(TARGETS).map(([k, v]) => `<option value="${k}" ${k === step.target ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
            </select>
          </label>
          <label class="step-watch">⌚ Afstand
            <input data-field="dist" type="number" inputmode="numeric" min="0" max="100000" step="10" placeholder="op tijd" value="${step.distance || ''}" aria-label="Afstand in meters voor de Apple Watch"><span>m</span>
          </label>
          <div class="step-extra">
            <input data-field="label" type="text" maxlength="40" placeholder="Eigen omschrijving (optioneel)" value="${esc(step.label || '')}">
            <div class="row-actions">
              <button data-act="up" ${canUp ? '' : 'disabled'} aria-label="Omhoog">↑</button>
              <button data-act="down" ${canDown ? '' : 'disabled'} aria-label="Omlaag">↓</button>
              <button data-act="dup" aria-label="Dupliceren">⧉</button>
              <button data-act="del" aria-label="Verwijderen">✕</button>
            </div>
          </div>
        </div>`;
    }

    function draw() {
      let valid = true;
      let total = 0;
      try {
        total = totalDuration(draft);
      } catch {
        valid = false;
      }
      const items = draft.items
        .map((item, i) => {
          const up = i > 0;
          const down = i < draft.items.length - 1;
          if (item.type !== 'repeat') return stepRow(item, String(i), up, down);
          return `
            <div class="repeat" data-path="${i}">
              <div class="repeat-head">
                <label>Herhaal <input data-field="times" type="number" inputmode="numeric" min="1" max="99" value="${item.times}"> ×</label>
                <div class="row-actions">
                  <button data-act="up" ${up ? '' : 'disabled'} aria-label="Blok omhoog">↑</button>
                  <button data-act="down" ${down ? '' : 'disabled'} aria-label="Blok omlaag">↓</button>
                  <button data-act="dup" aria-label="Blok dupliceren">⧉</button>
                  <button data-act="del" aria-label="Blok verwijderen">✕</button>
                </div>
              </div>
              ${item.steps.map((s, j) => stepRow(s, `${i}.${j}`, j > 0, j < item.steps.length - 1)).join('')}
              <button class="btn small ghost" data-act="add-inner">+ Stap in dit blok</button>
            </div>`;
        })
        .join('');

      app.innerHTML = `
        <form class="editor" novalidate>
          <input class="name" data-field="name" type="text" maxlength="80" placeholder="Naam van de training" value="${esc(draft.name)}" required>
          <textarea data-field="notes" rows="2" maxlength="1000" placeholder="Notities (optioneel)">${esc(draft.notes)}</textarea>
          <div class="total-line"><span>Totaal</span><strong>${valid ? formatDuration(total) : '–'}</strong></div>
          ${valid && draft.items.length ? strip(flatten(draft)) : ''}
          <div class="items">${items}</div>
          <div class="add-row">
            <button class="btn" data-act="add-step" type="button">+ Stap</button>
            <button class="btn" data-act="add-repeat" type="button">+ Herhaalblok</button>
          </div>
          <p class="muted small">⌚ Vul bij een stap een afstand in om hem op de Apple Watch op afstand te laten eindigen. In deze app loopt de stap altijd op de ingestelde tijd.</p>
          <div class="planning">
            <h3>📆 Inplannen</h3>
            <div class="chips">${draft.plannedDates.length
              ? draft.plannedDates.map((d) => `<span class="chip">${esc(formatDay(d))}<button class="icon" data-act="unplan" data-date="${esc(d)}" type="button" aria-label="Dag verwijderen">✕</button></span>`).join('')
              : '<span class="muted small">Nog niet ingepland.</span>'}</div>
            <div class="plan-add">
              <input data-plan-date type="date" min="${isoDay()}" aria-label="Dag">
              <button class="btn small" data-act="plan" type="button">+ Dag toevoegen</button>
            </div>
          </div>
          <div class="save-row">
            <button class="btn primary" type="submit">Opslaan</button>
            <a class="btn" href="#/">Annuleren</a>
            ${existing ? '<button class="btn danger" data-act="delete-training" type="button">Verwijderen</button>' : ''}
          </div>
        </form>`;
    }

    function target(path) {
      const [i, j] = path.split('.').map(Number);
      return j == null ? { list: draft.items, index: i } : { list: draft.items[i].steps, index: j };
    }

    function readStep(stepEl) {
      const { list, index } = target(stepEl.dataset.path);
      const step = list[index];
      const min = Math.max(0, Number(stepEl.querySelector('[data-field=min]').value) || 0);
      const sec = Math.max(0, Math.min(59, Number(stepEl.querySelector('[data-field=sec]').value) || 0));
      step.kind = stepEl.querySelector('[data-field=kind]').value;
      step.duration = min * 60 + sec;
      const dist = Math.round(Number(stepEl.querySelector('[data-field=dist]').value) || 0);
      if (dist > 0) step.distance = dist;
      else delete step.distance;
      const tgt = stepEl.querySelector('[data-field=target]').value;
      if (tgt) step.target = tgt;
      else delete step.target;
      const label = stepEl.querySelector('[data-field=label]').value.trim();
      if (label) step.label = label;
      else delete step.label;
    }

    app.oninput = app.onchange = (e) => {
      const field = e.target.dataset.field;
      if (!field) return;
      if (field === 'name') draft.name = e.target.value;
      else if (field === 'notes') draft.notes = e.target.value;
      else if (field === 'times') {
        const rep = e.target.closest('.repeat');
        draft.items[Number(rep.dataset.path)].times = Math.max(1, Math.min(99, Number(e.target.value) || 1));
      } else readStep(e.target.closest('.step'));
      // Alleen bij 'change' hertekenen (anders verspringt de cursor tijdens typen).
      if (e.type === 'change') {
        const scroll = window.scrollY;
        draw();
        window.scrollTo(0, scroll);
      } else {
        const totalEl = app.querySelector('.total-line strong');
        try {
          totalEl.textContent = formatDuration(totalDuration(draft));
        } catch {
          /* tijdelijk ongeldig tijdens typen */
        }
      }
    };

    app.onclick = (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      e.preventDefault();
      const act = btn.dataset.act;
      const holder = btn.closest('[data-path]');
      if (act === 'add-step') draft.items.push(blankStep());
      else if (act === 'add-repeat') draft.items.push({ type: 'repeat', times: 4, steps: [blankStep('run', 60), blankStep('walk', 60)] });
      else if (act === 'add-inner') draft.items[Number(holder.dataset.path)].steps.push(blankStep('walk', 60));
      else if (act === 'plan') {
        const date = app.querySelector('[data-plan-date]').value;
        if (!Workout.isDate(date)) return toast('Kies eerst een dag');
        if (!draft.plannedDates.includes(date)) draft.plannedDates = [...draft.plannedDates, date].sort();
      } else if (act === 'unplan') draft.plannedDates = draft.plannedDates.filter((d) => d !== btn.dataset.date);
      else if (act === 'delete-training') {
        if (!confirm(`Training "${draft.name}" verwijderen?`)) return;
        Store.trainings.remove(existing.id);
        syncNow();
        return navigate('#/');
      } else if (holder) {
        const { list, index } = target(holder.dataset.path);
        if (act === 'del') {
          list.splice(index, 1);
          // Een leeg herhaalblok heeft geen zin: dan het hele blok weg.
          const [i, j] = holder.dataset.path.split('.').map(Number);
          if (j != null && draft.items[i].steps.length === 0) draft.items.splice(i, 1);
        } else if (act === 'dup') list.splice(index + 1, 0, JSON.parse(JSON.stringify(list[index])));
        else if (act === 'up' && index > 0) [list[index - 1], list[index]] = [list[index], list[index - 1]];
        else if (act === 'down' && index < list.length - 1) [list[index + 1], list[index]] = [list[index], list[index + 1]];
      }
      const scroll = window.scrollY;
      draw();
      window.scrollTo(0, scroll);
    };

    app.onsubmit = (e) => {
      e.preventDefault();
      let clean;
      try {
        // Verlopen dagen weglaten, anders loopt de planning vol (max. 60).
        const today = isoDay();
        clean = sanitizeTraining({ ...draft, plannedDates: draft.plannedDates.filter((d) => d >= today) });
      } catch (err) {
        return toast(err.message);
      }
      Store.trainings.put({ ...clean, id: draft.id });
      syncNow();
      toast('Opgeslagen');
      navigate('#/');
    };

    draw();
  }

  // ---------- lopen ----------

  function resolveTraining(id) {
    if (!id) return null;
    const decoded = decodeURIComponent(id);
    if (decoded.startsWith('preset:')) {
      const p = findPreset(decoded.slice(7));
      return p ? { id: presetTrainingId(p.presetId), ...p } : null;
    }
    return Store.trainings.get(decoded);
  }

  function renderRun(id) {
    let state = Store.activeRun();
    const settings = Store.settings();

    if (id !== 'active' || !state) {
      const training = resolveTraining(id);
      if (!training) {
        app.innerHTML = '<p class="muted">Training niet gevonden.</p><a class="btn" href="#/">Terug</a>';
        return;
      }
      if (state && !state.finished && !confirm(`Er loopt nog een training (${state.name}). Die stoppen en deze starten?`)) {
        return navigate('#/run/active');
      }
      state = null;
      app.innerHTML = `
        <div class="prestart">
          <h2>${esc(training.name)}</h2>
          <p class="big-total">${formatDuration(totalDuration(training))}</p>
          ${strip(flatten(training))}
          <div class="chips">${summary(training)}</div>
          ${training.notes ? `<p class="prestart-notes">${esc(training.notes)}</p>` : ''}
          <button class="btn primary huge" data-act="go">▶ Start</button>
          <p class="muted small">Tip: zet het volume omhoog. ${settings.audioMode === 'background'
            ? 'De piepjes gaan door met het scherm uit; muziek van een andere app wordt op iPhone daarbij gepauzeerd.'
            : 'Houd het scherm aan (de app voorkomt vergrendelen waar dat kan); de piepjes spelen over je muziek heen.'}</p>
          <a class="btn" href="#/">Terug</a>
        </div>`;
      app.onclick = (e) => {
        if (!e.target.closest('[data-act=go]')) return;
        Cues.unlock(settings);
        const steps = flatten(training);
        if (settings.leadIn > 0) steps.unshift({ kind: 'ready', label: READY.label, duration: settings.leadIn });
        // Een geplande kopie van een voorbeeld/schema telt in de geschiedenis
        // als het voorbeeld zelf, zodat de schemavoortgang meetelt.
        const trainingId = training.fromPreset ? presetTrainingId(training.fromPreset) : training.id;
        Store.saveActiveRun(Runner.create({ steps, trainingId, name: training.name }));
        navigate('#/run/active');
      };
      return;
    }

    // Actieve training
    let lastIndex = -1;
    let lastSecond = -1;
    let wakeLock = null;
    let finishedHandled = state.finished;

    app.innerHTML = `
      <div class="runner">
        <div class="run-top">
          <span class="run-name">${esc(state.name)}</span>
          <span class="run-count"></span>
        </div>
        <div class="now">
          <div class="now-label"></div>
          <div class="now-rep"></div>
          <div class="now-target"></div>
          <div class="now-time"></div>
          <div class="step-progress"><span></span></div>
        </div>
        <div class="next"></div>
        <div class="total-progress"><span></span></div>
        <div class="run-times"><span class="t-elapsed"></span><span class="t-remaining"></span></div>
        <div class="controls">
          <button data-act="prev" aria-label="Vorige stap">⏮</button>
          <button data-act="toggle" class="toggle" aria-label="Pauze/verder"></button>
          <button data-act="skip" aria-label="Volgende stap">⏭</button>
        </div>
        <button class="btn danger stop" data-act="stop">■ Stoppen</button>
        <p class="unlock-hint" hidden>Tik op ▶ om het geluid weer aan te zetten</p>
      </div>`;

    const $ = (sel) => app.querySelector(sel);
    const els = {
      now: $('.now'), label: $('.now-label'), rep: $('.now-rep'), target: $('.now-target'), time: $('.now-time'), stepBar: $('.step-progress span'),
      next: $('.next'), totalBar: $('.total-progress span'), elapsed: $('.t-elapsed'), remaining: $('.t-remaining'),
      count: $('.run-count'), toggle: $('.toggle'),
    };
    const realSteps = state.steps.filter((s) => s.kind !== 'ready').length;
    const vdot = currentVdot();

    function persist(next) {
      state = next;
      Store.saveActiveRun(state);
      Cues.schedule(Runner.cues(state));
      updateMediaSession();
      tick(true);
    }

    function announce(pos) {
      const s = pos.step;
      if (!s) return;
      if (s.kind === 'ready') return Cues.speak(`Klaar voor de start. ${state.name}.`);
      const rep = s.rep ? `, ronde ${s.rep} van ${s.reps}` : '';
      // Alleen de resterende tijd noemen als we niet precies aan het begin zitten.
      const secs = Math.round(pos.stepRemainingMs / 1000);
      const pace = s.target && Zones.targetPace(vdot, s.target);
      Cues.speak(`${s.label}, ${formatSpoken(secs)}${rep}${pace ? `, tempo ${Zones.spokenPace(pace.mid)}` : ''}`);
    }

    function tick(force) {
      const pos = Runner.position(state);
      if (pos.index >= state.steps.length) return finish(true);
      const s = pos.step;
      const info = kindInfo(s.kind);
      const sec = Math.ceil(pos.stepRemainingMs / 1000);
      if (pos.index !== lastIndex) {
        if (lastIndex !== -1 && Runner.isRunning(state)) {
          announce(pos);
          Cues.vibrate([300, 100, 300]);
        } else if (lastIndex === -1 && Runner.isRunning(state) && pos.stepElapsedMs < 1500) {
          announce(pos);
        }
        lastIndex = pos.index;
        els.now.style.setProperty('--kind', info.color);
        document.querySelector('meta[name=theme-color]').setAttribute('content', info.color);
        els.label.textContent = s.label;
        els.rep.textContent = s.rep ? `Ronde ${s.rep} van ${s.reps}` : '';
        els.target.textContent = targetText(s.target, vdot) ? `🎯 ${targetText(s.target, vdot)}` : '';
        const next = state.steps[pos.index + 1];
        els.next.innerHTML = next
          ? `Straks: <i style="background:${kindInfo(next.kind).color}"></i><strong>${esc(next.label)}</strong> ${formatDuration(next.duration)}`
          : 'Laatste stap!';
        const realIndex = state.steps.slice(0, pos.index + 1).filter((x) => x.kind !== 'ready').length;
        els.count.textContent = s.kind === 'ready' ? '' : `Stap ${realIndex}/${realSteps}`;
        updateMediaSession();
      }
      if (sec !== lastSecond || force) {
        lastSecond = sec;
        els.time.textContent = formatDuration(sec);
        const total = Runner.totalMs(state);
        els.elapsed.textContent = `${formatDuration(pos.elapsedMs / 1000)} gelopen`;
        els.remaining.textContent = `nog ${formatDuration((total - pos.elapsedMs) / 1000)}`;
        els.totalBar.style.width = `${(pos.elapsedMs / total) * 100}%`;
        els.stepBar.style.width = `${(pos.stepElapsedMs / (s.duration * 1000)) * 100}%`;
        const running = Runner.isRunning(state);
        els.toggle.textContent = running ? '⏸' : '▶';
        els.now.classList.toggle('paused', !running);
      }
    }

    function finish(completed) {
      if (finishedHandled) return;
      finishedHandled = true;
      const final = Runner.pause(state);
      // De aanloop ('Klaar voor de start') telt niet mee als looptijd.
      const raw = Math.round(Runner.elapsedMs(final) / 1000);
      const lead = state.steps[0].kind === 'ready' ? state.steps[0].duration : 0;
      const elapsed = Math.max(0, raw - lead);
      const planned = state.steps.filter((s) => s.kind !== 'ready').reduce((sum, s) => sum + s.duration, 0);
      let saved = null;
      if (elapsed >= 30) {
        saved = Store.history.put({ trainingId: state.trainingId, name: state.name, startedAt: state.startedAt, elapsed, planned, completed, stepLog: Analysis.stepLogFromRun(final) });
        syncNow();
      }
      Store.saveActiveRun(null);
      stopLoop();
      if (completed) {
        Cues.speak(`Training voltooid. Goed gedaan!`);
        Cues.vibrate([500, 200, 500, 200, 800]);
      }
      setTimeout(() => Cues.release(), completed ? 4000 : 0);
      app.innerHTML = `
        <div class="done">
          <div class="done-icon">${completed ? '🏁' : '■'}</div>
          <h2>${completed ? 'Training voltooid!' : 'Training gestopt'}</h2>
          <p class="big-total">${formatDuration(elapsed)}</p>
          <p class="muted">${esc(state.name)}${completed ? '' : ` — ${Math.round((elapsed / planned) * 100)}% van het schema`}</p>
          ${elapsed < 30 ? '<p class="muted small">Korter dan 30 seconden: niet in de geschiedenis gezet.</p>' : ''}
          ${saved ? logForm(saved, 'Hoe ging het?') : ''}
          <a class="btn${saved ? '' : ' primary'}" href="#/">${saved ? 'Overslaan' : 'Naar overzicht'}</a>
          <a class="btn" href="#/history">Geschiedenis</a>
        </div>`;
      if (saved) bindLogForm(saved.id, () => navigate('#/history'));
      document.querySelector('meta[name=theme-color]').setAttribute('content', '#0f172a');
    }

    async function requestWakeLock() {
      try {
        if ('wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') {
          wakeLock = await navigator.wakeLock.request('screen');
          wakeLock.addEventListener('release', () => (wakeLock = null));
        }
      } catch {
        wakeLock = null;
      }
    }

    function updateMediaSession() {
      if (!('mediaSession' in navigator)) return;
      const pos = Runner.position(state);
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: pos.step ? `${pos.step.label}${pos.step.rep ? ` (${pos.step.rep}/${pos.step.reps})` : ''}` : 'Klaar',
          artist: state.name,
          album: 'Hardlopen',
        });
        navigator.mediaSession.playbackState = Runner.isRunning(state) ? 'playing' : 'paused';
      } catch {
        /* niet ondersteund */
      }
    }

    function setupMediaSession() {
      if (!('mediaSession' in navigator)) return;
      const handlers = {
        play: () => persist(Runner.resume(state)),
        pause: () => persist(Runner.pause(state)),
        nexttrack: () => persist(Runner.skip(state)),
        previoustrack: () => persist(Runner.previous(state)),
      };
      for (const [action, fn] of Object.entries(handlers)) {
        try {
          navigator.mediaSession.setActionHandler(action, fn);
        } catch {
          /* actie niet ondersteund */
        }
      }
    }

    function onVisible() {
      if (document.visibilityState !== 'visible') return;
      // Terug uit de achtergrond: klok opnieuw uitlijnen en alles herplannen.
      Cues.resumeIfNeeded();
      Cues.schedule(Runner.cues(state));
      requestWakeLock();
      tick(true);
    }

    app.onclick = (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      // Elke tik is een kans om audio (opnieuw) te ontgrendelen, bijv. na
      // het herladen van de pagina midden in een training.
      Cues.unlock(Store.settings());
      app.querySelector('.unlock-hint').hidden = true;
      if (act === 'toggle') persist(Runner.isRunning(state) ? Runner.pause(state) : Runner.resume(state));
      else if (act === 'skip') persist(Runner.skip(state));
      else if (act === 'prev') persist(Runner.previous(state));
      else if (act === 'stop') {
        if (confirm('Training stoppen?')) finish(false);
      }
    };

    const interval = setInterval(() => tick(false), 250);
    function stopLoop() {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      if (wakeLock) wakeLock.release().catch(() => {});
      wakeLock = null;
      Cues.cancelAll();
    }
    cleanupView = () => {
      stopLoop();
      document.querySelector('meta[name=theme-color]').setAttribute('content', '#0f172a');
    };
    document.addEventListener('visibilitychange', onVisible);

    setupMediaSession();
    requestWakeLock();
    // Na een herlaad staat de audio nog niet ontgrendeld: dan is een tik nodig.
    Cues.resumeIfNeeded();
    Cues.schedule(Runner.cues(state));
    if (Runner.isRunning(state) && Runner.elapsedMs(state) > 2000) app.querySelector('.unlock-hint').hidden = false;
    tick(true);
  }

  // ---------- planning ----------

  // Plant een training op een dag. Een voorbeeld-/schematraining wordt
  // eerst gekopieerd naar een eigen training (één kopie per voorbeeld, te
  // herkennen aan `fromPreset`), want de planning staat in het trainingsrecord.
  function planTraining(ref, date, time) {
    let rec;
    if (ref.startsWith('preset:')) {
      const presetId = ref.slice(7);
      rec = Store.trainings.all().find((t) => t.fromPreset === presetId);
      if (!rec) {
        const preset = findPreset(presetId);
        if (!preset) return null;
        const { presetId: _p, week, session, summary: _s, ...rest } = preset; // eslint-disable-line no-unused-vars
        rec = { ...JSON.parse(JSON.stringify(rest)), fromPreset: presetId };
      }
    } else rec = Store.trainings.get(ref);
    if (!rec) return null;
    // Dagen ouder dan 8 weken opruimen, zodat de lijst niet volloopt; de
    // recente blijven staan voor het weekoverzicht (gepland vs. gedaan).
    const keepFrom = Stats.addDays(isoDay(), -56);
    const dates = [...new Set([...(rec.plannedDates || []).filter((d) => d >= keepFrom), date])].sort();
    // Tijdstip (voor de gedeelde agenda) alleen bij de dagen die blijven.
    const times = Object.fromEntries(Object.entries(rec.plannedTimes || {}).filter(([d]) => dates.includes(d) && d !== date));
    if (time !== undefined && time) times[date] = time;
    else if (time === undefined && rec.plannedTimes?.[date]) times[date] = rec.plannedTimes[date];
    const { dirty, plannedTimes, ...clean } = rec; // eslint-disable-line no-unused-vars
    return Store.trainings.put({ ...clean, plannedDates: dates, ...(Object.keys(times).length ? { plannedTimes: times } : {}) });
  }

  // Haalt een training op één dag uit de planning (met het tijdstip).
  function unplanTraining(id, date) {
    const rec = Store.trainings.get(id);
    if (!rec) return null;
    const times = { ...(rec.plannedTimes || {}) };
    delete times[date];
    const { dirty, plannedTimes, ...clean } = rec; // eslint-disable-line no-unused-vars
    return Store.trainings.put({ ...clean, plannedDates: (rec.plannedDates || []).filter((d) => d !== date), ...(Object.keys(times).length ? { plannedTimes: times } : {}) });
  }

  function renderPlan() {
    const today = isoDay();
    const all = Store.trainings.all().sort((a, b) => a.name.localeCompare(b.name, 'nl'));
    const own = all.filter((t) => !t.planId);
    const rows = all
      .flatMap((t) => upcoming(t).map((date) => ({ date, t })))
      .sort((a, b) => a.date.localeCompare(b.date) || a.t.name.localeCompare(b.t.name, 'nl'));
    const option = (value, label) => `<option value="${esc(value)}">${esc(label)}</option>`;

    app.innerHTML = `
      <section>
        <div class="section-head">
          <h2>Planning</h2>
          <a class="btn small" href="#/week">📅 Deze week kiezen</a>
        </div>
        ${warningsHtml()}
        <form class="card plan-form">
          <select name="training" aria-label="Training" required>
            <option value="">Kies een training…</option>
            ${own.length ? `<optgroup label="Mijn trainingen">${own.map((t) => option(t.id, t.name)).join('')}</optgroup>` : ''}
            ${visiblePrograms().map((p) => `<optgroup label="Schema: ${esc(p.name)}">${p.trainings.map((t) => option(`preset:${t.presetId}`, t.name)).join('')}</optgroup>`).join('')}
            <optgroup label="Voorbeelden">${PRESETS.map((t) => option(`preset:${t.presetId}`, t.name)).join('')}</optgroup>
          </select>
          <div class="plan-add">
            <input name="date" type="date" min="${today}" value="${today}" aria-label="Dag" required>
            <button class="btn primary" type="submit">Inplannen</button>
          </div>
          <p class="muted small">Een voorbeeld of schematraining komt als kopie bij "Mijn trainingen" te staan.</p>
        </form>
        ${rows.length === 0 ? '<p class="muted">Nog niets gepland.</p>' : ''}
        <ul class="plan">
          ${rows.map(({ date, t }) => `
            <li>
              <div class="plan-info">
                <span class="plan-day">${date === today ? 'Vandaag' : esc(formatDay(date))}${t.plannedTimes?.[date] ? ` · ${esc(t.plannedTimes[date])}` : ''}</span>
                <strong>${esc(t.name)}</strong>
                <span class="muted small">${esc(Workout.outline(t))}</span>
                <span class="plan-weather small" data-weather="${esc(date)}"></span>
              </div>
              <div class="plan-actions">
                ${watchLink(t.id, true)}
                <a class="btn small" href="#/run/${encodeURIComponent(t.id)}">▶</a>
                <button class="icon" data-unplan="${esc(t.id)}" data-date="${esc(date)}" aria-label="Uit de planning halen">✕</button>
              </div>
            </li>`).join('')}
        </ul>
        ${Store.settings().weatherPlace ? '' : '<p class="muted small">🌤️ Stel bij Instellingen een plaats in om het weer bij je trainingen te zien.</p>'}
        <p class="muted small">⌚ <strong>Naar Watch</strong> downloadt de training als Apple-workout. Open het bestand op je iPhone en bewaar het; daarna staat hij in de Workout-app op je Watch en blijft hij daar staan. Je kunt dus alles voor de komende weken in één keer klaarzetten. Stappen met een afstand eindigen op de Watch op afstand, de rest op tijd.</p>
      </section>`;

    showWeather();

    app.onsubmit = (e) => {
      e.preventDefault();
      const form = e.target;
      const date = form.elements.date.value;
      if (!form.elements.training.value || !Workout.isDate(date)) return toast('Kies een training en een dag');
      if (!planTraining(form.elements.training.value, date)) return toast('Training niet gevonden');
      syncNow();
      toast('Ingepland');
      renderPlan();
    };

    app.onclick = (e) => {
      const btn = e.target.closest('[data-unplan]');
      if (!btn) return;
      if (!unplanTraining(btn.dataset.unplan, btn.dataset.date)) return;
      syncNow();
      renderPlan();
    };
  }

  // Vult de weersverwachting in bij de geplande dagen (binnen 16 dagen).
  async function showWeather() {
    const place = Store.settings().weatherPlace;
    const slots = [...app.querySelectorAll('[data-weather]')];
    if (!place || slots.length === 0) return;
    let days;
    try {
      days = await Weather.forecast(place);
    } catch {
      return; // geen bereik: dan zonder weer
    }
    const today = isoDay();
    for (const el of slots) {
      const day = days[el.dataset.weather];
      if (!day || !el.isConnected) continue;
      const w = Weather.describe(day.code);
      const near = el.dataset.weather <= Stats.addDays(today, 1);
      el.textContent = `${w.icon} ${day.tMax}°/${day.tMin}° · ${day.rain}% regen · ${day.wind} km/u${near ? ` — ${Weather.clothing(day)}` : ''}`;
      el.title = w.text;
    }
  }

  // ---------- deze week ----------

  // Week om te plannen: op zondag de komende week, anders de lopende.
  function planningWeekStart(today = isoDay()) {
    const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
    return dow === 0 ? Stats.addDays(today, 1) : Stats.weekStart(today);
  }

  // Volgende trainingen om voor te stellen: uit het schema dat je volgt
  // (zonder keuze: waar je mee bezig bent, anders Souplesse), zonder wat al
  // gedaan of vooruit gepland is. Het schema op maat staat al op datum.
  function suggestionQueue() {
    const followed = activeProgramId();
    if (followed === CUSTOM_PROGRAM) return [];
    const done = completedPresetIds();
    const plannedPresets = new Set(Store.trainings.all().filter((t) => t.fromPreset && upcoming(t).length).map((t) => t.fromPreset));
    const started = PROGRAMS.filter((p) => p.trainings.some((t) => done.has(presetTrainingId(t.presetId))) && p.trainings.some((t) => !done.has(presetTrainingId(t.presetId))));
    const program = PROGRAMS.find((p) => p.id === followed) || started[started.length - 1] || PROGRAMS.find((p) => p.id === 'souplesse5k') || PROGRAMS[0];
    return program.trainings.filter((t) => !done.has(presetTrainingId(t.presetId)) && !plannedPresets.has(t.presetId)).map((t) => `preset:${t.presetId}`);
  }

  function trainingOptions(selected) {
    const all = Store.trainings.all().filter((t) => !t.planId || (t.plannedDates || []).length).sort((a, b) => a.name.localeCompare(b.name, 'nl'));
    const option = (value, label) => `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(label)}</option>`;
    const own = all.filter((t) => !t.fromPreset);
    return `
      ${own.length ? `<optgroup label="Mijn trainingen">${own.map((t) => option(t.id, t.name)).join('')}</optgroup>` : ''}
      ${visiblePrograms(selected).map((p) => `<optgroup label="Schema: ${esc(p.name)}">${p.trainings.map((t) => option(`preset:${t.presetId}`, t.name)).join('')}</optgroup>`).join('')}
      <optgroup label="Voorbeelden">${PRESETS.map((t) => option(`preset:${t.presetId}`, t.name)).join('')}</optgroup>`;
  }

  // Referentie voor het keuzemenu: een kopie van een voorbeeld telt als dat voorbeeld.
  const refOf = (t) => (t.fromPreset ? `preset:${t.fromPreset}` : t.id);

  function renderWeek(startParam) {
    const today = isoDay();
    const start = Workout.isDate(startParam || '') ? Stats.weekStart(startParam) : planningWeekStart(today);
    const days = [0, 1, 2, 3, 4, 5, 6].map((n) => Stats.addDays(start, n));
    const s = Store.settings();
    const defaultTime = s.runTime || '19:00';
    const queue = suggestionQueue();
    const planned = (day) => Store.trainings.all().filter((t) => (t.plannedDates || []).includes(day));
    const weekNo = Stats.isoWeek(start);

    app.innerHTML = `
      <section>
        <div class="section-head">
          <h2>Week ${weekNo}</h2>
          <div class="actions">
            <a class="btn small" href="#/week?start=${Stats.addDays(start, -7)}" aria-label="Vorige week">‹</a>
            <a class="btn small" href="#/week?start=${Stats.addDays(start, 7)}" aria-label="Volgende week">›</a>
          </div>
        </div>
        <p class="muted small">${esc(formatDay(start))} t/m ${esc(formatDay(days[6]))}. Vink de dagen aan waarop jullie rennen; de Souplessemethode gaat uit van 2 keer per week. Kies een tijd voor de gezamenlijke agenda (leeg = hele dag).</p>
        ${warningsHtml()}
        <form class="week-form">
          <ul class="week-days">
            ${days.map((day) => {
              const existing = planned(day);
              const past = day < today;
              const first = existing[0];
              const checked = Boolean(first);
              const ref = first ? refOf(first) : '';
              const time = first ? first.plannedTimes?.[day] || '' : defaultTime;
              return `
                <li class="card week-day ${past ? 'past' : ''}" data-day="${day}" data-had="${first ? esc(first.id) : ''}">
                  <label class="toggle-row"><input type="checkbox" name="run-${day}" ${checked ? 'checked' : ''} ${past ? 'disabled' : ''}>
                    <span><strong>${day === today ? 'Vandaag' : esc(formatDay(day))}</strong>${existing.length > 1 ? `<small>Ook gepland: ${existing.slice(1).map((t) => esc(t.name)).join(', ')}</small>` : ''}</span></label>
                  <div class="week-agenda small muted" data-agenda="${day}"></div>
                  <div class="week-pick" ${checked ? '' : 'hidden'}>
                    <select name="training-${day}" aria-label="Training op ${esc(formatDay(day))}" ${past ? 'disabled' : ''}>
                      <option value="">Kies een training…</option>
                      ${trainingOptions(ref)}
                    </select>
                    <input type="time" name="time-${day}" value="${esc(time)}" aria-label="Tijd" ${past ? 'disabled' : ''}>
                  </div>
                </li>`;
            }).join('')}
          </ul>
          <button class="btn primary" type="submit">Opslaan</button>
        </form>
        <div class="agenda-note muted small"></div>
      </section>`;

    // Suggesties schuiven door: een aangevinkte dag pakt de eerstvolgende
    // training uit het schema die nog niet op een andere dag gekozen is.
    function refreshSuggestions() {
      const taken = new Set();
      for (const li of app.querySelectorAll('.week-day')) {
        const box = li.querySelector('input[type=checkbox]');
        const select = li.querySelector('select');
        if (box.checked && select.value) taken.add(select.value);
      }
      for (const li of app.querySelectorAll('.week-day')) {
        const box = li.querySelector('input[type=checkbox]');
        const select = li.querySelector('select');
        li.querySelector('.week-pick').hidden = !box.checked;
        if (box.checked && !select.value) {
          const next = queue.find((r) => !taken.has(r));
          if (next) {
            select.value = next;
            taken.add(next);
          }
        }
      }
    }

    app.onchange = (e) => {
      if (e.target.type === 'checkbox') {
        const select = e.target.closest('.week-day').querySelector('select');
        if (!e.target.checked) select.value = '';
        refreshSuggestions();
      }
    };

    app.onsubmit = (e) => {
      e.preventDefault();
      let changed = 0;
      let lastTime = null;
      for (const li of app.querySelectorAll('.week-day')) {
        const day = li.dataset.day;
        if (day < today) continue;
        const f = e.target.elements;
        const on = f[`run-${day}`].checked;
        const ref = f[`training-${day}`].value;
        const time = f[`time-${day}`].value || '';
        const had = li.dataset.had ? Store.trainings.get(li.dataset.had) : null;
        const same = had && on && ref === refOf(had);
        if (had && !same) {
          unplanTraining(had.id, day);
          changed++;
        }
        if (on && ref) {
          if (same && (had.plannedTimes?.[day] || '') === time) continue;
          planTraining(same ? had.id : ref, day, time || null);
          if (time) lastTime = time;
          changed++;
        }
      }
      if (lastTime) Store.saveSettings({ runTime: lastTime });
      if (!changed) return toast('Niets gewijzigd');
      syncNow();
      toast('Week ingepland');
      navigate('#/plan');
    };

    showWeekAgenda(start);
  }

  // Afspraken uit de gezamenlijke agenda bij de dagen (als die gekoppeld is).
  async function showWeekAgenda(start) {
    if (loginRequired || !online) return;
    let data;
    try {
      data = await Api.get(`api/agenda/week?start=${start}`);
    } catch (err) {
      const note = app.querySelector('.agenda-note');
      if (note) note.textContent = `Gezamenlijke agenda niet beschikbaar${err.message ? `: ${err.message}` : ''}.`;
      return;
    }
    if (!data.configured) {
      const note = app.querySelector('.agenda-note');
      if (note) note.innerHTML = 'Koppel bij <a href="#/settings">Instellingen</a> de gezamenlijke agenda om hier jullie afspraken te zien.';
      return;
    }
    for (const el of app.querySelectorAll('[data-agenda]')) {
      const day = el.dataset.agenda;
      const items = data.events.filter((ev) => !ev.ours && ev.day <= day && (ev.allDay ? ev.endDay > day : ev.day === day));
      el.innerHTML = items.length
        ? items.map((ev) => `<div class="${ev.free ? 'free' : ''}">${ev.allDay ? 'Hele dag' : `${esc(ev.start)}–${esc(ev.end)}`} · ${esc(ev.subject)}</div>`).join('')
        : '<div>Geen afspraken</div>';
    }
  }

  // ---------- geschiedenis ----------

  // Formulier voor het loopdagboek: gevoel (RPE), pijn en een notitie.
  function logForm(h, title) {
    const rpe = h.rpe || 0;
    return `
      <form class="card log-form" data-log="${esc(h.id)}">
        <h3>${esc(title)}</h3>
        <fieldset class="rpe">
          <legend>Hoe zwaar voelde het? <span class="rpe-label muted small">${rpe ? esc(Stats.RPE_LABELS[rpe]) : 'Kies 1 (heel licht) tot 10 (maximaal)'}</span></legend>
          <div class="rpe-grid">
            ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `
              <label class="rpe-${n}"><input type="radio" name="rpe" value="${n}" ${n === rpe ? 'checked' : ''}><span>${n}</span></label>`).join('')}
          </div>
        </fieldset>
        <label class="field">Pijn of klachten?
          <select name="painArea">
            <option value="">Nee, nergens last van</option>
            ${Stats.PAIN_AREAS.map((a) => `<option value="${a.value}" ${a.value === h.painArea ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}
          </select>
        </label>
        <label class="field pain-level" ${h.painArea ? '' : 'hidden'}><span>Hoeveel last? <output>${h.painLevel || 3}</output>/10</span>
          <input type="range" name="painLevel" min="1" max="10" step="1" value="${h.painLevel || 3}">
        </label>
        <label class="field">Notitie
          <textarea name="note" rows="2" maxlength="${Stats.NOTE_LENGTH}" placeholder="Bijv. warm, zware benen, lekker ritme">${esc(h.note || '')}</textarea>
        </label>
        ${runDataFields(h)}
        <button class="btn primary" type="submit">Opslaan</button>
      </form>`;
  }

  // Afstand en gemiddelde hartslag (van je horloge) voor de progressie.
  function runDataFields(h) {
    return `
        <div class="field-row">
          <label class="field">Afstand (km)
            <input name="distance" type="text" inputmode="decimal" placeholder="bijv. 5,2" value="${h.distance ? String(Math.round(h.distance / 10) / 100).replace('.', ',') : ''}">
          </label>
          <label class="field">Gem. hartslag
            <input name="avgHr" type="number" inputmode="numeric" min="60" max="230" placeholder="bijv. 148" value="${h.avgHr || ''}">
          </label>
        </div>
        <p class="muted small">Optioneel, van je horloge. Hiermee zie je records, je voorspelde 5 km-tijd en je tempo bij gelijke hartslag onder <a href="#/progress">Progressie</a>.</p>`;
  }

  // "5,2" -> 5200 m; leeg -> null; onzin -> undefined.
  function parseKm(value) {
    const v = String(value || '').trim().replace(',', '.');
    if (!v) return null;
    const km = Number(v);
    return Number.isFinite(km) && km >= 0.1 && km <= 200 ? Math.round(km * 1000) : undefined;
  }

  function parseHr(value) {
    const v = String(value || '').trim();
    if (!v) return null;
    const n = Number(v);
    return Number.isInteger(n) && n >= 60 && n <= 230 ? n : undefined;
  }

  function bindLogForm(id, done) {
    app.onchange = app.oninput = (e) => {
      const form = e.target.closest('form[data-log]');
      if (!form) return;
      if (e.target.name === 'painArea') form.querySelector('.pain-level').hidden = !e.target.value;
      if (e.target.name === 'painLevel') form.querySelector('.pain-level output').textContent = e.target.value;
      if (e.target.name === 'rpe') form.querySelector('.rpe-label').textContent = Stats.RPE_LABELS[e.target.value];
    };
    app.onsubmit = (e) => {
      const form = e.target.closest('form[data-log]');
      if (!form) return;
      e.preventDefault();
      const rec = Store.history.get(id);
      if (!rec) return toast('Loopje niet gevonden');
      const f = form.elements;
      const painArea = f.painArea.value || null;
      const distance = parseKm(f.distance.value);
      const avgHr = parseHr(f.avgHr.value);
      if (distance === undefined) return toast('Afstand tussen 0,1 en 200 km');
      if (avgHr === undefined) return toast('Hartslag tussen 60 en 230');
      const { dirty, ...clean } = rec; // eslint-disable-line no-unused-vars
      Store.history.put({
        ...clean,
        rpe: f.rpe.value ? Number(f.rpe.value) : null,
        painArea,
        painLevel: painArea ? Number(f.painLevel.value) : null,
        note: f.note.value.trim().slice(0, Stats.NOTE_LENGTH) || null,
        distance,
        avgHr,
      });
      syncNow();
      toast('Opgeslagen');
      done();
    };
  }

  function renderLog(id) {
    const h = Store.history.get(id);
    if (!h) {
      app.innerHTML = '<p class="muted">Loopje niet gevonden.</p><a class="btn" href="#/history">Terug</a>';
      return;
    }
    app.innerHTML = `
      <section>
        <h2>${esc(h.name)}</h2>
        <p class="muted">${formatDate(h.startedAt)}, ${formatTime(h.startedAt)} · ${formatDuration(h.elapsed)}</p>
        ${logForm(h, 'Loopdagboek')}
        <a class="btn" href="#/history">Terug</a>
      </section>`;
    bindLogForm(id, () => navigate('#/history'));
  }

  function weekOverview() {
    const runs = allRuns();
    const weeks = Stats.weekSummaries({ history: runs, trainings: Store.trainings.all(), weeks: 6, today: isoDay() });
    const streak = Stats.weekStreak({ history: runs, today: isoDay() });
    const max = Math.max(...weeks.map((w) => w.seconds), 1);
    const label = (w, i) => (i === 0 ? 'Deze week' : i === 1 ? 'Vorige week' : `Week ${w.week}`);
    return `
      <div class="card weeks">
        <div class="section-head">
          <h3>Weekoverzicht</h3>
          ${streak >= 2 ? `<span class="streak">🔥 ${streak} weken op rij</span>` : ''}
        </div>
        ${weeks.map((w, i) => `
          <div class="week-row${w.current ? ' current' : ''}">
            <span class="week-label">${label(w, i)}</span>
            <div class="week-bar"><span style="width:${(w.seconds / max) * 100}%"></span></div>
            <span class="week-time">${w.seconds ? formatDuration(w.seconds) : '–'}</span>
            <span class="week-meta muted small">
              ${w.runs} loopje${w.runs === 1 ? '' : 's'}${w.km ? ` · ${String(w.km).replace('.', ',')} km` : ''}${w.planned ? ` · ${w.plannedDone}/${w.planned} gepland` : ''}${w.avgRpe ? ` · RPE ${String(w.avgRpe).replace('.', ',')}` : ''}${w.pain ? ` · ⚠️ ${w.pain}× pijn` : ''}
            </span>
          </div>`).join('')}
        ${loadLine()}
        ${painWarning(weeks)}
      </div>`;
  }

  // Twee weken achter elkaar pijn: een rustig advies, geen diagnose.
  function painWarning(weeks) {
    if (!(weeks[0].pain && weeks[1].pain)) return '';
    return '<p class="warning small">⚠️ Je meldt al twee weken pijn. Neem een paar dagen rust of loop rustiger, en ga bij aanhoudende klachten naar een fysiotherapeut.</p>';
  }

  // ---------- route ----------

  const routeState = { routes: [], index: 0, seed: 1, busy: false, graphKey: '', graph: null, message: '', view: null, big: false };

  function renderRoute() {
    const s = Store.settings();
    const prefs = { ...RoutePlan.DEFAULT_PREFS, ...(s.routePrefs || {}) };
    const check = (name, label, hint) => `
      <label class="toggle-row"><input type="checkbox" name="${name}" ${prefs[name] ? 'checked' : ''}>
        <span>${label}${hint ? `<small>${hint}</small>` : ''}</span></label>`;
    app.innerHTML = `
      <section class="route">
        <h2>Route</h2>
        <p class="muted small">Maakt een rondje vanaf je startpunt met wegen uit OpenStreetMap. Verlichting is het hoofdcriterium.</p>
        <form class="route-form">
          <label class="field">Start
            <span class="step-main">
              <input name="start" type="text" maxlength="120" placeholder="Adres of plaats" value="${esc(s.routeStart ? s.routeStart.name : '')}">
              <button type="button" class="btn small" data-act="find" aria-label="Zoek adres">🔎</button>
              <button type="button" class="btn small" data-act="here" aria-label="Gebruik mijn locatie">📍</button>
            </span>
          </label>
          <div class="step-main">
            <label class="field">Afstand (km)
              <input name="km" type="number" inputmode="decimal" min="2" max="30" step="0.5" value="${prefs.km}">
            </label>
            <label class="field">Verlichting
              <select name="lit">
                <option value="strict" ${prefs.lit === 'strict' ? 'selected' : ''}>Alleen verlicht</option>
                <option value="prefer" ${prefs.lit === 'prefer' ? 'selected' : ''}>Liever verlicht</option>
                <option value="off" ${prefs.lit === 'off' ? 'selected' : ''}>Maakt niet uit</option>
              </select>
            </label>
          </div>
          ${check('avoidBusy', 'Drukke wegen mijden', 'Provinciale en doorgaande wegen')}
          ${check('forestPaths', 'Bospaden toestaan', 'Onverharde paadjes door bos en heide; verlichting blijft apart gelden')}
          ${check('pavedOnly', 'Alleen verharde paden')}
          <button type="submit" class="btn primary" style="width:100%;margin-top:8px" data-act="make">Maak routes</button>
        </form>
        <p class="muted small" id="route-status"></p>
        <div id="route-result"></div>
      </section>`;

    const form = app.querySelector('.route-form');
    const status = (text) => {
      const el = document.getElementById('route-status');
      if (el) el.textContent = text;
    };
    const readPrefs = () => ({
      km: Math.min(30, Math.max(2, Number(String(form.elements.km.value).replace(',', '.')) || 8)),
      lit: form.elements.lit.value,
      avoidBusy: form.elements.avoidBusy.checked,
      forestPaths: form.elements.forestPaths.checked,
      pavedOnly: form.elements.pavedOnly.checked,
    });
    const find = async () => {
      const name = form.elements.start.value.trim();
      if (!name) return null;
      const saved = Store.settings().routeStart;
      if (saved && saved.name === name) return saved;
      const place = await RoutePlan.geocode(name);
      if (!place) {
        toast('Adres niet gevonden');
        return null;
      }
      Store.saveSettings({ routeStart: place });
      form.elements.start.value = place.name;
      return place;
    };
    const make = async (again) => {
      if (routeState.busy) return;
      const prefsNow = readPrefs();
      Store.saveSettings({ routePrefs: prefsNow });
      routeState.busy = true;
      try {
        status('Startpunt zoeken…');
        const start = await find();
        if (!start) {
          status('Vul een startadres in of tik op 📍.');
          return;
        }
        status('Wegen ophalen uit OpenStreetMap…');
        const radius = Math.min(6000, Math.max(1500, prefsNow.km * 450));
        const graphKey = JSON.stringify([start.lat, start.lon, Math.round(radius / 500), prefsNow.lit, prefsNow.forestPaths, prefsNow.pavedOnly, prefsNow.avoidBusy]);
        if (routeState.graphKey !== graphKey) {
          const ways = await RoutePlan.fetchArea(start, radius);
          routeState.graph = RoutePlan.buildGraph(ways, prefsNow);
          routeState.graphKey = graphKey;
        }
        routeState.seed = again ? routeState.seed + 1 : 1;
        const { routes, error } = await RoutePlan.generateLoops(routeState.graph, start, prefsNow.km, {
          seed: routeState.seed,
          onProgress: (done) => status(`Routes uitrekenen… ${Math.round(done * 100)}%`),
        });
        routeState.routes = routes;
        routeState.index = 0;
        routeState.view = null;
        routeState.start = start;
        routeState.km = prefsNow.km;
        routeState.message =
          { netwerk: 'Geen aaneengesloten wegennet met deze voorkeuren. Zet verlichting op "Liever verlicht" of sta bospaden toe.', start: 'Het startpunt ligt te ver van een weg of pad.', geen: 'Geen passend rondje gevonden. Probeer een andere afstand of ruimere voorkeuren.' }[error] || '';
        status(routeState.message);
      } catch {
        status('Wegen ophalen lukte niet (geen verbinding of OpenStreetMap druk). Probeer het zo opnieuw.');
      } finally {
        routeState.busy = false;
        if (location.hash.startsWith('#/route')) showRoutes();
      }
    };

    app.onsubmit = (e) => {
      e.preventDefault();
      make(false);
    };
    app.onclick = async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'find') {
        try {
          if (await find()) toast('Startpunt ingesteld');
        } catch {
          toast('Zoeken lukte niet (geen verbinding?)');
        }
      } else if (act === 'here') {
        if (!navigator.geolocation) return toast('Locatie niet beschikbaar op dit toestel');
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const place = { name: 'Mijn locatie', lat: pos.coords.latitude, lon: pos.coords.longitude };
            Store.saveSettings({ routeStart: place });
            form.elements.start.value = place.name;
          },
          (err) => toast(err.code === 1
            ? 'Locatie geweigerd: sta locatie toe voor deze site, of typ een adres en tik op 🔎'
            : err.code === 3
              ? 'Locatie bepalen duurde te lang. Typ een adres en tik op 🔎'
              : 'Locatie niet beschikbaar op dit toestel. Typ een adres en tik op 🔎'),
          { enableHighAccuracy: true, timeout: 15000 },
        );
      } else if (act === 'pick') {
        routeState.index = Number(e.target.closest('[data-act]').dataset.index);
        routeState.view = null;
        showRoutes();
      } else if (act === 'zoom-in' || act === 'zoom-out' || act === 'zoom-fit') {
        zoomRoute(act === 'zoom-in' ? 1 : act === 'zoom-out' ? -1 : 0);
      } else if (act === 'big') {
        routeState.big = !routeState.big;
        routeState.view = null;
        showRoutes();
      } else if (act === 'again') {
        make(true);
      } else if (act === 'gpx') {
        downloadGpx(false);
      } else if (act === 'share') {
        downloadGpx(true);
      }
    };
    showRoutes();
  }

  /** Zet de gekozen route als GPX-bestand klaar: downloaden, of delen via het deelmenu. */
  async function downloadGpx(share) {
    const route = routeState.routes[routeState.index];
    if (!route) return;
    const km = String(Math.round(route.stats.distance / 100) / 10).replace('.', ',');
    const name = `Rondje ${km} km`;
    const file = new File([RoutePlan.toGpx(route, name)], `rondje-${km.replace(',', '-')}km.gpx`, { type: 'application/gpx+xml' });
    if (share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name });
      } catch {
        /* geannuleerd */
      }
      return;
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  /** Tekent de gekozen route op een OpenStreetMap-achtergrond, met kleur per verlichtingsklasse. */
  function showRoutes() {
    const box = document.getElementById('route-result');
    if (!box) return;
    const routes = routeState.routes;
    if (routes.length === 0) {
      box.innerHTML = '';
      return;
    }
    attachRouteMap(box);
    const route = routes[routeState.index] || routes[0];
    const width = routeState.big ? box.clientWidth || 340 : Math.min(box.clientWidth || 340, 600);
    const height = routeState.big ? Math.max(320, Math.round(window.innerHeight * 0.65)) : 280;
    routeState.size = { width, height };
    const view = RoutePlan.mapView(route.points, width, height, routeState.view);
    routeState.shown = { zoom: view.zoom, center: view.center, fitZoom: view.fitZoom };
    const zoomed = view.zoom >= 15 ? 7 : 5;
    const doubled = (route.doubled || [])
      .map((pair) => { const a = view.project(pair[0]); const b = view.project(pair[1]); return `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="#d946ef" stroke-width="${zoomed + 4}" stroke-linecap="round" opacity=".85"/>`; })
      .join('');
    const color = { yes: '#16a34a', assumed: '#f59e0b', dark: '#ef4444' };
    const lines = route.segments
      .map((seg) => `<polyline fill="none" stroke="${color[seg.lit]}" stroke-width="${zoomed}" stroke-linecap="round" stroke-linejoin="round" points="${seg.points.map((p) => { const q = view.project(p); return `${q.x.toFixed(1)},${q.y.toFixed(1)}`; }).join(' ')}"/>`)
      .join('');
    const first = view.project(route.points[0]);
    const pct = (v) => `${Math.round(v * 100)}%`;
    const st = route.stats;
    box.innerHTML = `
      <div class="route-tabs">
        ${routes.map((r, i) => `<button type="button" class="btn small ${i === routeState.index ? 'primary' : ''}" data-act="pick" data-index="${i}">Route ${i + 1} · ${String(Math.round(r.stats.distance / 100) / 10).replace('.', ',')} km</button>`).join(' ')}
      </div>
      <div class="route-map" style="touch-action:none;cursor:grab;position:relative;width:${width}px;height:${height}px;overflow:hidden;border-radius:12px;background:#e5e7eb;margin:10px 0 4px">
        ${view.tiles.map((t) => `<img src="${t.url}" alt="" referrerpolicy="origin" style="position:absolute;left:${t.left.toFixed(1)}px;top:${t.top.toFixed(1)}px;width:256px;height:256px">`).join('')}
        <svg width="${width}" height="${height}" style="position:absolute;left:0;top:0">${doubled}${lines}<circle cx="${first.x.toFixed(1)}" cy="${first.y.toFixed(1)}" r="8" fill="#fff" stroke="#111" stroke-width="3"/></svg>
        <div style="position:absolute;left:6px;top:6px;display:flex;flex-direction:column;gap:4px">
          <button type="button" class="btn small" data-act="zoom-in" aria-label="Inzoomen">＋</button>
          <button type="button" class="btn small" data-act="zoom-out" aria-label="Uitzoomen">－</button>
          <button type="button" class="btn small" data-act="zoom-fit" aria-label="Hele route">⤢</button>
          <button type="button" class="btn small" data-act="big" aria-label="${routeState.big ? 'Kleiner' : 'Groter'}">${routeState.big ? '🗗' : '🗖'}</button>
        </div>
        <span style="position:absolute;right:4px;bottom:2px;font-size:10px;background:rgba(255,255,255,.8);color:#111;padding:0 4px;border-radius:4px">© OpenStreetMap</span>
      </div>
      <p class="small"><span style="color:#16a34a">━</span> verlicht (OSM) &nbsp; <span style="color:#f59e0b">━</span> aangenomen verlicht (woonstraat) &nbsp; <span style="color:#ef4444">━</span> donker${doubled ? ' &nbsp; <span style="color:#d946ef">━</span> dubbel gelopen' : ''}</p>
      <div class="route-stats step-main">
        <div class="card"><strong>${String(Math.round(st.distance / 100) / 10).replace('.', ',')} km</strong><br><small>afstand</small></div>
        <div class="card"><strong>${pct(st.litYes + st.litAssumed)}</strong><br><small>verlicht (${pct(st.litYes)} bevestigd)</small></div>
        <div class="card"><strong>${pct(st.litDark)}</strong><br><small>donker</small></div>
      </div>
      <p class="muted small">${pct(st.overlap)} dubbel gelopen${st.unpaved > 0.01 ? ` · ${pct(st.unpaved)} onverhard` : ''}${st.busy > 0.01 ? ` · ${pct(st.busy)} drukke weg` : ''}. Verlichting komt uit OpenStreetMap en ontbreekt soms; loop de eerste keer met daglicht of controleer de route.</p>
      <div class="step-main">
        <button type="button" class="btn" data-act="gpx">⬇ GPX</button>
        ${navigator.canShare ? '<button type="button" class="btn" data-act="share">Delen</button>' : ''}
        <button type="button" class="btn primary" data-act="again">Andere routes</button>
      </div>`;
  }

  /** Zoomt de routekaart (+1/-1) of terug naar de hele route (0); houdt het midden vast. */
  function zoomRoute(step, focus) {
    const shown = routeState.shown;
    const size = routeState.size;
    if (!shown || !size) return;
    if (step === 0) routeState.view = null;
    else {
      const zoom = Math.min(19, Math.max(3, shown.zoom + step));
      const fx = focus ? focus.x : size.width / 2;
      const fy = focus ? focus.y : size.height / 2;
      routeState.view = { zoom, center: RoutePlan.zoomCenter(shown.center, shown.zoom, zoom, fx, fy, size.width, size.height) };
    }
    showRoutes();
  }

  /** Slepen en scrollwiel op de routekaart (een keer koppelen per kaartvak). */
  function attachRouteMap(box) {
    if (box.dataset.mapBound) return;
    box.dataset.mapBound = '1';
    let drag = null;
    box.addEventListener('pointerdown', (e) => {
      const map = e.target.closest('.route-map');
      if (!map || e.target.closest('button')) return;
      drag = { x: e.clientX, y: e.clientY, map };
      map.setPointerCapture(e.pointerId);
    });
    box.addEventListener('pointermove', (e) => {
      if (!drag) return;
      drag.map.firstElementChild.style.transform = '';
      drag.map.style.setProperty('--dx', `${e.clientX - drag.x}px`);
      for (const child of drag.map.children) if (child.tagName === 'IMG' || child.tagName === 'svg') child.style.transform = `translate(${e.clientX - drag.x}px,${e.clientY - drag.y}px)`;
    });
    const end = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag = null;
      if (Math.abs(dx) + Math.abs(dy) < 3) return;
      const shown = routeState.shown;
      routeState.view = { zoom: shown.zoom, center: RoutePlan.panCenter(shown.center, shown.zoom, dx, dy) };
      showRoutes();
    };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
    box.addEventListener('wheel', (e) => {
      const map = e.target.closest('.route-map');
      if (!map) return;
      e.preventDefault();
      const rect = map.getBoundingClientRect();
      zoomRoute(e.deltaY < 0 ? 1 : -1, { x: e.clientX - rect.left, y: e.clientY - rect.top });
    }, { passive: false });
  }

  function renderHistory() {
    const items = allRuns().sort((a, b) => b.startedAt - a.startedAt);
    app.innerHTML = `
      <section>
        <div class="section-head">
          <h2>Geschiedenis</h2>
          <button class="btn small" data-act="export">📊 Excel</button>
        </div>
        <div class="head-actions">
          <a class="btn small" href="#/progress">📈 Progressie</a>
          <a class="btn small" href="#/log/new">＋ Loopje toevoegen</a>
        </div>
        ${weekOverview()}
        ${items.length === 0 ? '<p class="muted">Nog geen trainingen gelopen.</p>' : ''}
        <ul class="history">
          ${items.map((h) => h.fromStrava ? `
            <li class="strava-run">
              <div>
                <strong>${h.activity.source === 'health' ? '❤️' : '🟧'} ${esc(h.name)}</strong>
                <span class="muted">${formatDate(h.startedAt)}, ${formatTime(h.startedAt)} · ${h.activity.source === 'health' ? 'Apple Health' : 'Strava'}</span>
                <span class="small">${esc(activityLine(h.activity))}</span>
              </div>
              <div class="h-right"><span>${formatDuration(h.elapsed)}</span><a class="icon" href="#/analyse/${esc(h.id)}" aria-label="Aan training koppelen" title="Aan training koppelen">🔗</a>${h.activity.source === 'health' ? '' : `<a class="icon" href="#/analyse/${esc(h.id)}" aria-label="Analyse" title="Analyse">📊</a>`}</div>
            </li>` : `
            <li>
              <div>
                <strong>${h.completed ? '✅' : '⏹'} ${esc(h.name)}</strong>
                <span class="muted">${formatDate(h.startedAt)}, ${formatTime(h.startedAt)}</span>
                ${h.rpe || h.painArea ? `<span class="log-chips">
                  ${h.rpe ? `<span class="chip rpe-chip rpe-${h.rpe}">RPE ${h.rpe}</span>` : ''}
                  ${h.painArea ? `<span class="chip pain-chip">⚠️ ${esc(Stats.painLabel(h.painArea))} ${h.painLevel}/10</span>` : ''}
                </span>` : ''}
                ${h.activity ? `<span class="small">🟧 ${esc(activityLine(h.activity))}</span>` : runLine(h) ? `<span class="small">${esc(runLine(h))}</span>` : ''}
                ${h.note ? `<span class="log-note small">${esc(h.note)}</span>` : ''}
              </div>
              <div class="h-right">
                <span>${formatDuration(h.elapsed)}${h.completed ? '' : ` / ${formatDuration(h.planned)}`}</span>
                ${h.activity && h.activity.source !== 'health' ? `<a class="icon" href="#/analyse/${esc(h.id)}" aria-label="Analyse" title="Analyse">📊</a>` : ''}
                <a class="icon" href="#/log/${esc(h.id)}" aria-label="Gevoel en notitie" title="Gevoel en notitie">✎</a>
                <button class="icon" data-del="${esc(h.id)}" aria-label="Verwijderen">✕</button>
              </div>
            </li>`).join('')}
        </ul>
      </section>`;
    app.onclick = (e) => {
      if (e.target.closest('[data-act=export]')) return exportExcel();
      const btn = e.target.closest('[data-del]');
      if (!btn || !confirm('Deze training uit de geschiedenis verwijderen?')) return;
      Store.history.remove(btn.dataset.del);
      syncNow();
      renderHistory();
    };
  }

  // "5,2 km · 5:31 /km · ♥ 148" uit de handmatige gegevens.
  function runLine(h) {
    const parts = [];
    if (h.distance) parts.push(Workout.formatDistance(h.distance));
    if (h.distance && h.elapsed) parts.push(`${Zones.formatPace(Stats.paceOf(h.distance, h.elapsed))} /km`);
    if (h.avgHr) parts.push(`♥ ${h.avgHr}`);
    return parts.join(' · ');
  }

  // Een loopje toevoegen dat niet met de app ging (wedstrijd, losse run).
  function renderAddRun() {
    const now = new Date();
    app.innerHTML = `
      <section>
        <h2>Loopje toevoegen</h2>
        <p class="muted small">Voor een wedstrijd of een loopje zonder de app. Telt mee voor je weekoverzicht, belasting en progressie.</p>
        <form class="card log-form" data-add>
          <label class="field">Naam
            <input name="name" type="text" maxlength="80" placeholder="Bijv. parkrun" value="Loopje">
          </label>
          <div class="field-row">
            <label class="field">Datum<input name="day" type="date" value="${isoDay(now)}" max="${isoDay(now)}" required></label>
            <label class="field">Starttijd<input name="time" type="time" value="${String(now.getHours()).padStart(2, '0')}:00" required></label>
          </div>
          ${timeInput('elapsed', 0, 'Tijd')}
          ${runDataFields({})}
          <fieldset class="rpe">
            <legend>Hoe zwaar voelde het? <span class="muted small">optioneel</span></legend>
            <div class="rpe-grid">
              ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<label class="rpe-${n}"><input type="radio" name="rpe" value="${n}"><span>${n}</span></label>`).join('')}
            </div>
          </fieldset>
          <button class="btn primary" type="submit">Toevoegen</button>
        </form>
        <a class="btn" href="#/history">Annuleren</a>
      </section>`;
    app.onsubmit = (e) => {
      const form = e.target.closest('form[data-add]');
      if (!form) return;
      e.preventDefault();
      const f = form.elements;
      const elapsed = f.elapsed.value.trim() ? Workout.parseDuration(f.elapsed.value) : null;
      if (!elapsed) return toast('Vul de tijd in, bijv. 27:30');
      const distance = parseKm(f.distance.value);
      const avgHr = parseHr(f.avgHr.value);
      if (distance === undefined) return toast('Afstand tussen 0,1 en 200 km');
      if (avgHr === undefined) return toast('Hartslag tussen 60 en 230');
      const [y, m, d] = f.day.value.split('-').map(Number);
      const [hh, mm] = (f.time.value || '12:00').split(':').map(Number);
      const startedAt = new Date(y, m - 1, d, hh, mm).getTime();
      if (!Number.isFinite(startedAt) || startedAt > Date.now() + 60000) return toast('Kies een datum in het verleden');
      Store.history.put({
        trainingId: null,
        name: f.name.value.trim().slice(0, 80) || 'Loopje',
        startedAt,
        elapsed,
        planned: elapsed,
        completed: true,
        rpe: f.rpe.value ? Number(f.rpe.value) : null,
        note: null,
        painArea: null,
        painLevel: null,
        distance,
        avgHr,
      });
      syncNow();
      toast('Toegevoegd');
      navigate('#/history');
    };
  }

  // ---------- progressie: records, tempo bij gelijke hartslag, voorspelling ----------

  const MONTHS = ['jan', 'feb', 'mrt', 'apr', 'mei', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const monthLabel = (key) => MONTHS[Number(key.slice(5)) - 1];

  // Eenvoudige lijngrafiek (SVG) met één waarde per maand. `invert` = lager
  // is beter (tempo): dan staat sneller bovenaan.
  function lineChart(points, { format, invert = false, label }) {
    const vals = points.map((p) => p.value).filter((v) => v !== null);
    if (vals.length < 2) return '<p class="muted small">Nog te weinig maanden met gegevens voor een grafiek.</p>';
    const W = 320;
    const H = 140;
    const pad = { l: 44, r: 10, t: 12, b: 24 };
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (hi - lo < 1e-9) {
      lo -= 1;
      hi += 1;
    }
    const span = hi - lo;
    lo -= span * 0.15;
    hi += span * 0.15;
    const x = (i) => pad.l + (i * (W - pad.l - pad.r)) / Math.max(points.length - 1, 1);
    const y = (v) => {
      const f = (v - lo) / (hi - lo);
      return pad.t + (invert ? f : 1 - f) * (H - pad.t - pad.b);
    };
    const coords = points.map((p, i) => (p.value === null ? null : [x(i), y(p.value)])).filter(Boolean);
    const path = coords.map(([cx, cy], i) => `${i ? 'L' : 'M'}${cx.toFixed(1)},${cy.toFixed(1)}`).join(' ');
    const best = invert ? Math.min(...vals) : Math.max(...vals);
    const worst = invert ? Math.max(...vals) : Math.min(...vals);
    return `
      <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
        <line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(best).toFixed(1)}" y2="${y(best).toFixed(1)}"/>
        <line class="grid" x1="${pad.l}" x2="${W - pad.r}" y1="${y(worst).toFixed(1)}" y2="${y(worst).toFixed(1)}"/>
        <text class="axis" x="${pad.l - 6}" y="${(y(best) + 4).toFixed(1)}" text-anchor="end">${esc(format(best))}</text>
        <text class="axis" x="${pad.l - 6}" y="${(y(worst) + 4).toFixed(1)}" text-anchor="end">${esc(format(worst))}</text>
        <path class="line" d="${path}"/>
        ${coords.map(([cx, cy]) => `<circle class="dot" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.5"/>`).join('')}
        ${points.map((p, i) => `<text class="axis" x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="middle">${monthLabel(p.month)}</text>`).join('')}
      </svg>`;
  }

  function renderProgress() {
    const runs = allRuns();
    const p = profile();
    const sum = Progress.summary(runs, { profile: p, months: 6, isSteady: Progress.steadyFilter(Store.trainings.all(), Workout.findPreset) });
    const pred = sum.prediction;
    const source = !pred
      ? ''
      : pred.source === 'profile'
        ? `op basis van je wedstrijdtijd uit je profiel (${Workout.formatDistance(pred.race.meters)} in ${formatDuration(pred.race.seconds)})`
        : `op basis van ${esc(pred.run.name)} op ${formatDate(pred.run.startedAt)} (${Workout.formatDistance(Math.round(pred.run.meters))} in ${formatDuration(pred.run.seconds)})`;
    const t = sum.trend;
    const changeText = t.change === null ? '' : t.change < 0
      ? `<p class="good small">↗ ${Math.abs(t.change)} s/km sneller bij dezelfde hartslag dan in ${monthLabel(t.series.find((s) => s.pace !== null).month)}.</p>`
      : t.change > 0
        ? `<p class="muted small">↘ ${t.change} s/km trager bij dezelfde hartslag dan in ${monthLabel(t.series.find((s) => s.pace !== null).month)}. Vaak tijdelijk: warm weer, vermoeidheid of een drukke week.</p>`
        : '<p class="muted small">Gelijk gebleven.</p>';
    app.innerHTML = `
      <section>
        <div class="section-head">
          <h2>Progressie</h2>
          <a class="btn small" href="#/history">Geschiedenis</a>
        </div>
        ${sum.counted === 0 ? `
          <div class="card">
            <h3>Nog geen gegevens</h3>
            <p class="small">Vul bij een loopje de <strong>afstand</strong> en je <strong>gemiddelde hartslag</strong> in (✎ in de geschiedenis, of direct na het lopen). Staat het niet in de app, voeg het dan toe met <a href="#/log/new">＋ Loopje</a>.</p>
            <p class="muted small">Zodra er een automatische koppeling met je horloge is, komen deze gegevens vanzelf binnen.</p>
          </div>` : ''}
        <div class="card prediction">
          <h3>Voorspelde 5 km</h3>
          ${pred ? `
            <p class="big-total">${formatDuration(pred.time)}</p>
            <p class="muted small">VDOT ${String(pred.vdot).replace('.', ',')}, ${source}. 10 km: ${formatDuration(Zones.predictTime(pred.vdot, 10000))}.</p>
            ${pred.source === 'run' ? '<p class="muted small">Een training is geen wedstrijd: de echte 5 km-tijd ligt meestal iets sneller.</p>' : ''}` : '<p class="muted small">Nog geen loopje met afstand in de laatste 12 weken, en geen wedstrijdtijd in je profiel (Coach).</p>'}
          ${lineChart(sum.vdotTrend.map((v) => ({ month: v.month, value: v.time5k })), { format: formatDuration, invert: true, label: 'Voorspelde 5 km-tijd per maand' })}
        </div>
        <div class="card">
          <h3>Persoonlijke records</h3>
          ${sum.records.length ? `
            <ul class="records">
              ${sum.records.map((r) => `
                <li>
                  <span class="rec-dist">${esc(r.label)}</span>
                  <span class="rec-time">${r.exact ? '' : '≤ '}${formatDuration(r.time)}${r.recent ? ' <span class="chip new-chip">nieuw</span>' : ''}</span>
                  <span class="muted small">${Zones.formatPace(r.pace)} /km · ${formatDate(r.run.startedAt)}${r.exact ? '' : ` · uit ${Workout.formatDistance(Math.round(r.run.meters))}`}</span>
                </li>`).join('')}
            </ul>
            <p class="muted small">≤ = snelste gemiddelde tempo over een langere loop; je liep die afstand dus minstens zo snel.</p>` : '<p class="muted small">Nog geen loopjes van minstens 1 km met afstand.</p>'}
        </div>
        <div class="card">
          <h3>Tempo bij ${t.refHr} bpm</h3>
          <p class="muted small">Je tempo omgerekend naar dezelfde hartslag (${p.maxHr ? '70% van je hartslagreserve' : 'stel je max- en rusthartslag in bij Coach voor een persoonlijke waarde'}). Gaat de lijn omhoog, dan loop je sneller bij dezelfde inspanning. Alleen rustige, gelijkmatige loopjes tellen mee.</p>
          ${sum.withHr ? lineChart(t.series.map((s) => ({ month: s.month, value: s.pace })), { format: Zones.formatPace, invert: true, label: `Tempo bij ${t.refHr} bpm per maand` }) : '<p class="muted small">Nog geen loopjes met gemiddelde hartslag.</p>'}
          ${changeText}
        </div>
      </section>`;
  }

  // Eerst synchroniseren: de export komt van de server.
  async function exportExcel() {
    if (!online || loginRequired) return toast(loginRequired ? 'Log eerst in om te exporteren' : 'Geen verbinding met de server');
    await syncNow();
    if (!online || loginRequired) return toast('Synchroniseren mislukt, probeer het opnieuw');
    location.href = 'api/export.xlsx';
  }

  // ---------- coach: niveau, doel, belasting, schema op maat ----------

  function loadLine() {
    const l = Coach.loadSummary({ history: allRuns(), today: isoDay() });
    if (l.ratio === null) return `<p class="muted small">Belasting: ${l.acute} deze week (sessie-RPE × minuten). Na 3 weken lopen zie je hier of je niet te snel opbouwt.</p>`;
    const label = { laag: 'rustig aan', goed: 'goed opgebouwd', opletten: 'snel opgebouwd', hoog: 'te snel opgebouwd' }[l.status];
    return `<p class="small load-${l.status}">Belasting deze week ${l.acute} · gemiddeld ${l.chronic} · verhouding <strong>${String(l.ratio).replace('.', ',')}</strong> (${label})${l.unrated ? ` · ${l.unrated} loopje(s) zonder RPE geteld als ${Coach.DEFAULT_RPE}` : ''}</p>`;
  }

  function warningsHtml() {
    const list = Coach.warnings({ history: allRuns(), trainings: Store.trainings.all(), today: isoDay() });
    return list.map((w) => `<p class="warning small">⚠️ ${esc(w.text)}</p>`).join('');
  }

  function daysUntil(iso) {
    return Math.round((Date.parse(iso) - Date.parse(isoDay())) / 86400000);
  }

  function goalCard() {
    const p = profile();
    if (!p.goalDate || daysUntil(p.goalDate) < 0) return '';
    const vdot = currentVdot();
    const days = daysUntil(p.goalDate);
    const dist = p.goalDistance ? Workout.formatDistance(p.goalDistance) : '';
    const pred = vdot && p.goalDistance ? Zones.predictTime(vdot, p.goalDistance) : null;
    const taper = days <= 14 && days > 0 ? '<p class="muted small">Laatste twee weken: minder kilometers, wel korte stukjes op tempo. Je wordt nu niet fitter, wel uitgeruster.</p>' : '';
    return `
      <a class="card goal" href="#/coach">
        <strong>🎯 ${esc(p.goalName || `Doel: ${dist}`)}</strong>
        <span>${days === 0 ? 'Vandaag!' : `Nog ${days} dag${days === 1 ? '' : 'en'}`} · ${esc(formatDay(p.goalDate))}${dist && p.goalName ? ` · ${dist}` : ''}</span>
        ${pred ? `<span class="muted small">Voorspelling: ${formatDuration(pred)}${p.goalTime ? ` · doel ${formatDuration(p.goalTime)}` : ''}</span>` : ''}
        ${taper}
      </a>`;
  }

  function plansList() {
    const groups = {};
    for (const t of Store.trainings.all().filter((x) => x.planId)) (groups[t.planId] = groups[t.planId] || []).push(t);
    const done = new Set(Store.history.all().map((h) => `${h.trainingId}|${Stats.dayOf(h.startedAt)}`));
    return Object.entries(groups).map(([id, list]) => {
      const dates = list.flatMap((t) => (t.plannedDates || []).map((d) => ({ d, t }))).sort((a, b) => a.d.localeCompare(b.d));
      const finished = dates.filter(({ d, t }) => done.has(`${t.id}|${d}`)).length;
      const next = dates.find(({ d }) => d >= isoDay());
      return { id, name: list[0].name.split(':')[0].replace(/ wk \d+$/, ''), count: dates.length, finished, first: dates[0]?.d, last: dates[dates.length - 1]?.d, next };
    });
  }

  function timeInput(name, seconds, label) {
    return `<label class="field">${label}<input name="${name}" type="text" inputmode="numeric" placeholder="u:mm:ss of mm:ss" value="${seconds ? formatDuration(seconds) : ''}"></label>`;
  }

  function renderCoach() {
    const p = profile();
    const vdot = currentVdot();
    const paces = vdot && Zones.trainingPaces(vdot);
    const hr = Zones.hrZones(p.maxHr, p.restHr);
    const distOptions = (selected, list) => list.map((d) => `<option value="${d.meters}" ${d.meters === selected ? 'selected' : ''}>${esc(d.label)}</option>`).join('');
    const goalDistances = Zones.RACE_DISTANCES.filter((d) => d.meters >= 5000);
    const plans = plansList();
    const g = p.goalDistance && Coach.GOALS[p.goalDistance] ? p.goalDistance : 5000;
    const tomorrow = Stats.addDays(isoDay(), 1);
    app.innerHTML = `
      <section class="coach">
        <h2>Coach</h2>
        ${warningsHtml()}

        <form class="card" data-form="level">
          <h3>Mijn niveau</h3>
          <p class="muted small">Vul een recente wedstrijd of tijdrit in (voluit gelopen, liefst 5 of 10 km). Daaruit volgen je tempo's voor de Souplessemethode (Klaas Lok).</p>
          <label class="field">Afstand
            <select name="raceDistance"><option value="">Kies…</option>${distOptions(p.raceDistance, Zones.RACE_DISTANCES)}</select>
          </label>
          ${timeInput('raceTime', p.raceTime, 'Tijd')}
          <label class="field">Datum <input name="raceDate" type="date" max="${isoDay()}" value="${esc(p.raceDate || '')}"></label>
          <div class="plan-add">
            <label class="field">Max. hartslag <input name="maxHr" type="number" inputmode="numeric" min="120" max="230" value="${p.maxHr || ''}"></label>
            <label class="field">Rusthartslag <input name="restHr" type="number" inputmode="numeric" min="30" max="110" value="${p.restHr || ''}"></label>
          </div>
          <button class="btn primary" type="submit">Opslaan</button>
        </form>

        ${vdot ? `
          <div class="card">
            <h3>Jouw tempo's <span class="muted small">VDOT ${String(vdot).replace('.', ',')}</span></h3>
            ${p.raceDate && daysUntil(p.raceDate) < -120 ? '<p class="warning small">Je racetijd is ouder dan 4 maanden: loop een nieuwe tijdrit voor actuele tempo\'s.</p>' : ''}
            <table class="zones">
              ${Object.entries(Zones.SOUPLESSE_ZONES).map(([k, z]) => `<tr><th>${esc(z.label)}</th><td>${Zones.formatRange(paces[k])}</td></tr><tr class="zone-use"><td colspan="2">${esc(z.use)}</td></tr>`).join('')}
              <tr><th>${esc(Zones.PACE_ZONES.easy.label)}</th><td>${Zones.formatRange(paces.easy)}</td></tr><tr class="zone-use"><td colspan="2">Inlopen, uitlopen, dribbelen en de wisselduurloop.</td></tr>
            </table>
            <p class="muted small">Souplesse: snel maar ontspannen, herstel over dezelfde afstand (200 m snel, 200 m herstel: eerst ~20 s wandelen, dan dribbelen). Verzuren is niet de bedoeling.</p>
            <details><summary class="muted small">Klassieke zones (Daniels)</summary>
              <table class="zones">
                ${Object.entries(Zones.PACE_ZONES).map(([k, z]) => `<tr><th>${esc(z.label)}</th><td>${Zones.formatRange(paces[k])}</td></tr>`).join('')}
              </table>
            </details>
            <h4>Voorspelde wedstrijdtijden</h4>
            <table class="zones">
              ${Zones.RACE_DISTANCES.filter((d) => d.meters >= 5000).map((d) => `<tr><th>${esc(d.label)}</th><td>${formatDuration(Zones.predictTime(vdot, d.meters))}</td></tr>`).join('')}
            </table>
            <p class="muted small">Stappen met een doeltempo (🎯 in de editor) tonen en noemen dit tempo tijdens het lopen.</p>
          </div>` : ''}
        ${hr ? `
          <div class="card">
            <h3>Hartslagzones <span class="muted small">Karvonen</span></h3>
            <table class="zones">${hr.map((z) => `<tr><th>${esc(z.label)}</th><td>${z.bpm[0]}–${z.bpm[1]} spm</td></tr>`).join('')}</table>
          </div>` : ''}

        <div class="coach-shoes"></div>

        <form class="card" data-form="goal">
          <h3>Wedstrijddoel</h3>
          <label class="field">Naam <input name="goalName" type="text" maxlength="60" placeholder="Bijv. Singelloop Utrecht" value="${esc(p.goalName || '')}"></label>
          <label class="field">Afstand <select name="goalDistance"><option value="">Kies…</option>${distOptions(p.goalDistance, goalDistances)}</select></label>
          <label class="field">Datum <input name="goalDate" type="date" min="${isoDay()}" value="${esc(p.goalDate || '')}"></label>
          ${timeInput('goalTime', p.goalTime, 'Streeftijd (optioneel)')}
          ${p.goalDistance && p.goalTime ? `<p class="muted small">Daarvoor heb je VDOT ${String(Zones.vdotFromRace(p.goalDistance, p.goalTime)).replace('.', ',')} nodig${vdot ? `; nu ${String(vdot).replace('.', ',')}` : ''}.</p>` : ''}
          <button class="btn primary" type="submit">Opslaan</button>
        </form>

        <div class="card">
          <h3>Belasting</h3>
          ${loadLine()}
          <p class="muted small">Belasting = RPE × minuten per loopje. De verhouding vergelijkt de afgelopen week met je gemiddelde van 4 weken: tussen 0,8 en 1,3 is veilig opbouwen, boven 1,5 neemt de kans op blessures duidelijk toe.</p>
        </div>

        <form class="card" data-form="plan">
          <h3>Schema op maat</h3>
          <p class="muted small">Een schema naar je wedstrijd volgens de Souplessemethode: korte intervallen (~200/400 m) en om de week een wisselduurloop of ~800-1000 m, elke 4e week rustiger en afbouwen voor de wedstrijd. Geen lange langzame duurlopen. De trainingen komen in je planning, met doeltempo's uit je niveau.</p>
          <label class="field">Doel <select name="goalDistance">${Object.entries(Coach.GOALS).map(([m, x]) => `<option value="${m}" ${Number(m) === g ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
          <label class="field">Wedstrijddatum <input name="goalDate" type="date" min="${Stats.addDays(isoDay(), 28)}" value="${esc(p.goalDate && daysUntil(p.goalDate) >= 28 ? p.goalDate : '')}" required></label>
          <label class="field">Beginnen op <input name="startDate" type="date" min="${isoDay()}" value="${tomorrow}" required></label>
          <label class="field">Dagen per week <select name="days">${[2, 3].map((n) => `<option value="${n}" ${n === (p.daysPerWeek === 3 ? 3 : 2) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
          ${vdot ? '' : '<p class="muted small">Tip: vul eerst je niveau in, dan krijgen de stappen echte tempo\'s.</p>'}
          <div class="actions">
            <button class="btn" type="submit" data-mode="preview">Voorbeeld</button>
            <button class="btn primary" type="submit" data-mode="create">Inplannen</button>
          </div>
          <div class="plan-preview"></div>
        </form>

        ${plans.length ? `
          <div class="card">
            <h3>Mijn schema's</h3>
            ${plans.map((x) => `
              <div class="plan-row">
                <div>
                  <strong>${esc(x.name)}</strong>
                  <span class="muted small">${x.finished}/${x.count} gedaan · ${esc(formatDay(x.first))} – ${esc(formatDay(x.last))}${x.next ? ` · volgende: ${esc(formatDay(x.next.d))}` : ''}</span>
                </div>
                <button class="btn small danger" data-delplan="${esc(x.id)}">Verwijderen</button>
              </div>`).join('')}
          </div>` : ''}
      </section>`;

    if (online && !loginRequired) {
      Api.get('api/strava/status')
        .then((st) => {
          const box = app.querySelector('.coach-shoes');
          if (box && st.connected && shoesHtml(st.shoes)) box.innerHTML = `<div class="card"><h3>Schoenen <span class="muted small">Strava</span></h3>${shoesHtml(st.shoes)}<p class="muted small">Een loopschoen gaat zo'n 600-800 km mee; daarna dempt hij merkbaar minder.</p></div>`;
        })
        .catch(() => {});
    }

    app.onsubmit = (e) => {
      e.preventDefault();
      const form = e.target;
      const f = form.elements;
      const kind = form.dataset.form;
      try {
        if (kind === 'level') {
          const raceTime = f.raceTime.value.trim() ? Workout.parseDuration(f.raceTime.value) : null;
          if (raceTime !== null && !(raceTime >= 60)) return toast('Tijd als mm:ss of u:mm:ss');
          saveProfile({
            raceDistance: f.raceDistance.value ? Number(f.raceDistance.value) : null,
            raceTime,
            raceDate: f.raceDate.value || null,
            maxHr: f.maxHr.value ? Number(f.maxHr.value) : null,
            restHr: f.restHr.value ? Number(f.restHr.value) : null,
          });
        } else if (kind === 'goal') {
          const goalTime = f.goalTime.value.trim() ? Workout.parseDuration(f.goalTime.value) : null;
          if (goalTime !== null && !(goalTime >= 60)) return toast('Streeftijd als mm:ss of u:mm:ss');
          saveProfile({
            goalName: f.goalName.value.trim() || null,
            goalDistance: f.goalDistance.value ? Number(f.goalDistance.value) : null,
            goalDate: f.goalDate.value || null,
            goalTime,
          });
        } else if (kind === 'plan') {
          return planSubmit(form, e.submitter?.dataset.mode || 'preview');
        }
        syncNow();
        toast('Opgeslagen');
        renderCoach();
      } catch (err) {
        toast(err.message);
      }
    };

    app.onclick = (e) => {
      const del = e.target.closest('[data-delplan]');
      if (!del) return;
      const list = Store.trainings.all().filter((t) => t.planId === del.dataset.delplan);
      if (!confirm(`Dit schema (${list.length} trainingen) uit je planning verwijderen? Je geschiedenis blijft staan.`)) return;
      for (const t of list) Store.trainings.remove(t.id);
      syncNow();
      renderCoach();
    };
  }

  function planSubmit(form, mode) {
    const f = form.elements;
    const opts = {
      goalDistance: Number(f.goalDistance.value),
      goalDate: f.goalDate.value,
      startDate: f.startDate.value,
      daysPerWeek: Number(f.days.value),
      vdot: currentVdot(),
      goalTime: profile().goalDistance === Number(f.goalDistance.value) ? profile().goalTime : null,
      planId: `plan-${Store.newId().slice(0, 12)}`,
    };
    let weeks;
    try {
      weeks = Coach.generatePlan(opts);
    } catch (err) {
      return toast(err.message);
    }
    if (mode === 'create') {
      const trainings = Coach.planToTrainings(weeks);
      for (const t of trainings) Store.trainings.put(t);
      saveProfile({ daysPerWeek: opts.daysPerWeek, activeProgram: CUSTOM_PROGRAM });
      syncNow();
      toast(`${trainings.length} trainingen ingepland`);
      return navigate('#/plan');
    }
    const vdot = currentVdot();
    form.querySelector('.plan-preview').innerHTML = `
      ${weeks.map((w) => `
        <details class="plan-week">
          <summary><strong>Week ${w.week}</strong> · ${esc(Coach.PHASE_LABELS[w.phase])}${w.recovery ? ' · herstelweek' : ''} · ${w.minutes} min</summary>
          ${w.sessions.map((x) => `
            <div class="plan-session">
              <span class="plan-day">${esc(formatDay(x.date))}</span>
              <strong>${esc(x.name.split(': ').slice(1).join(': '))}</strong>
              <span class="muted small">${esc(Workout.outline(x))}</span>
              ${[...new Set(Workout.flatten(x).map((s) => s.target).filter(Boolean))].map((t) => `<span class="chip">${esc(targetText(t, vdot))}</span>`).join(' ')}
            </div>`).join('')}
        </details>`).join('')}
      <p class="muted small">${weeks.reduce((n, w) => n + w.sessions.length, 0)} trainingen. Tevreden? Tik op Inplannen.</p>`;
  }

  // ---------- analyse van één loopje (sinds 0.9) ----------

  // Geplande stappen bij een loopje: het logboek uit de app, anders de
  // training waar het loopje bij hoort, anders een training die op die dag
  // gepland stond (een loopje met de Watch staat alleen in Strava).
  function plannedStepsFor(run) {
    if (run.stepLog && run.stepLog.steps?.length) return { steps: run.stepLog.steps, label: run.name, stepLog: run.stepLog };
    const id = run.trainingId;
    if (id) {
      const t = id.startsWith('preset-') ? findPreset(id.slice(7)) : Store.trainings.get(id);
      if (t && t.items) return { steps: flatten(t), label: t.name };
    }
    return null;
  }

  function trainingsPlannedOn(day) {
    return Store.trainings.all().filter((t) => !t.deleted && (t.plannedDates || []).includes(day));
  }

  // Keuzes om een Strava-loopje aan een training te koppelen: wat er die
  // dag gepland stond, de trainingen van het gevolgde schema (gedaan met ✓)
  // en de eigen trainingen. Waarde 't:<id>' = trainingsrecord, 'p:<presetId>'
  // = voorbeeld/schematraining.
  function linkChoices(day) {
    const groups = [];
    const plannedThatDay = trainingsPlannedOn(day);
    if (plannedThatDay.length) groups.push({ label: `Gepland op ${formatDay(day)}`, items: plannedThatDay.map((t) => ({ value: `t:${t.id}`, label: t.name })) });
    const program = PROGRAMS.find((p) => p.id === activeProgramId());
    if (program) {
      const done = completedPresetIds();
      groups.push({ label: `Mijn schema: ${program.name}`, items: program.trainings.map((t) => ({ value: `p:${t.presetId}`, label: `${done.has(presetTrainingId(t.presetId)) ? '✓ ' : ''}${t.name}` })) });
    }
    const plannedIds = new Set(plannedThatDay.map((t) => t.id));
    const own = ownTrainings().filter((t) => !plannedIds.has(t.id)).sort((a, b) => a.name.localeCompare(b.name, 'nl'));
    if (own.length) groups.push({ label: 'Mijn trainingen', items: own.map((t) => ({ value: `t:${t.id}`, label: t.name })) });
    return groups;
  }

  // Keuze -> training plus het trainingId voor de geschiedenis (een
  // schematraining en een ingeplande kopie ervan tellen als 'preset-<id>').
  function resolveLinkChoice(value) {
    if (!value || value === 'none') return null;
    if (value.startsWith('p:')) {
      const training = findPreset(value.slice(2));
      return training ? { training, trainingId: presetTrainingId(training.presetId) } : null;
    }
    const training = Store.trainings.get(value.slice(2));
    if (!training) return null;
    return { training, trainingId: training.fromPreset ? presetTrainingId(training.fromPreset) : training.id };
  }

  // Voorstel volgens Stats.suggestLink (dezelfde regel als het automatisch
  // koppelen op de server); zonder voorstel 'Geen training'.
  function defaultLinkChoice(groups, day) {
    const pick = Stats.suggestLink({ day, trainings: Store.trainings.all(), history: Store.history.all(), programs: PROGRAMS, activeProgram: activeProgramId() });
    if (pick?.presetId) return `p:${pick.presetId}`;
    if (pick?.trainingId) return `t:${pick.trainingId}`;
    return groups.length ? 'none' : null;
  }

  function verdictText(seg) {
    if (!seg.verdict) return '';
    return { ok: '✓', slow: 'te traag', fast: 'te snel' }[seg.verdict];
  }

  // SVG-grafiek: tempo (wit, sneller = hoger) en hartslag (roze) over de
  // tijd, met de geplande stappen als gekleurde achtergrond.
  function analysisChart(streams, segments) {
    const pts = Analysis.chartSeries(streams, 360);
    if (pts.length < 2) return '';
    const W = 340;
    const H = 150;
    const endT = pts[pts.length - 1].t || 1;
    const x = (t) => ((t / endT) * W).toFixed(1);
    const paces = pts.map((p) => p.pace).filter(Boolean).sort((a, b) => a - b);
    const lo = paces[Math.floor(paces.length * 0.03)] || 240;
    const hi = paces[Math.floor(paces.length * 0.97)] || 600;
    const py = (p) => (8 + ((Math.min(hi, Math.max(lo, p)) - lo) / (hi - lo || 1)) * (H - 16)).toFixed(1);
    const hrs = pts.map((p) => p.hr).filter(Boolean);
    const hlo = hrs.length ? Math.min(...hrs) - 5 : 0;
    const hhi = hrs.length ? Math.max(...hrs) + 5 : 1;
    const hy = (h) => (H - 8 - ((h - hlo) / (hhi - hlo || 1)) * (H - 16)).toFixed(1);
    const line = (key, fy) => pts.filter((p) => p[key]).map((p) => `${x(p.t)},${fy(p[key])}`).join(' ');
    const bands = segments.map((s) => `<rect x="${x(s.start)}" y="0" width="${Math.max(0.5, x(s.end) - x(s.start)).toFixed(1)}" height="${H}" fill="${kindInfo(s.step.kind).color}" opacity=".22"/>`).join('');
    return `<svg class="an-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Tempo en hartslag over de tijd">
      ${bands}
      <polyline points="${line('pace', py)}" fill="none" stroke="#f1f5f9" stroke-width="1.4" vector-effect="non-scaling-stroke"/>
      ${hrs.length ? `<polyline points="${line('hr', hy)}" fill="none" stroke="#f472b6" stroke-width="1.4" vector-effect="non-scaling-stroke"/>` : ''}
    </svg>
    <div class="an-legend"><span><b style="background:#f1f5f9"></b>tempo (${Zones.formatPace(lo)}–${Zones.formatPace(hi)} /km)</span>${hrs.length ? `<span><b style="background:#f472b6"></b>hartslag (${hlo + 5}–${hhi - 5})</span>` : ''}${segments.length ? '<span class="muted">achtergrond = stappen</span>' : ''}</div>`;
  }

  async function renderAnalysis(id) {
    const run = allRuns().find((r) => r.id === decodeURIComponent(id || ''));
    if (!run) {
      app.innerHTML = '<p class="muted">Loopje niet gevonden.</p><a class="btn" href="#/history">Terug</a>';
      return;
    }
    const activity = run.activity || null;
    const head = `
      <a class="back muted small" href="#/history">← Geschiedenis</a>
      <h2>${esc(run.name)}</h2>
      <p class="muted small">${formatDate(run.startedAt)}, ${formatTime(run.startedAt)}${activity ? ` · ${esc(activityLine(activity))}` : ''}</p>`;
    if (!activity) {
      app.innerHTML = `<section class="analysis">${head}
        <div class="card"><p class="small">Voor de analyse per stap is per-seconde data nodig. Koppel Strava (Instellingen) en loop met je horloge mee; dit loopje heeft nog geen Strava-activiteit gevonden binnen 20 minuten van de start.</p></div></section>`;
      return;
    }
    app.innerHTML = `<section class="analysis">${head}<p class="muted small an-loading">Gegevens ophalen…</p></section>`;
    let detail;
    try {
      detail = await Api.get(`api/activities/${encodeURIComponent(activity.id)}/detail`);
    } catch (err) {
      if (!location.hash.startsWith('#/analyse')) return;
      app.querySelector('.an-loading').textContent = err.status === 409
        ? 'Strava is niet (meer) gekoppeld; koppel opnieuw in Instellingen.'
        : err.status === 429 ? 'Strava-limiet bereikt; probeer het over een kwartier opnieuw.' : 'Ophalen lukte niet (offline?).';
      return;
    }
    if (!location.hash.startsWith('#/analyse')) return;
    const streams = detail.streams;
    const laps = detail.activity?.laps || null;
    const day = isoDay(new Date(run.startedAt));
    const own = plannedStepsFor(run);
    // Een Strava-loopje zonder training kun je hier koppelen; dan telt het
    // als gedaan in schema, weekoverzicht en planning (sinds 0.11).
    const groups = own ? [] : linkChoices(day);
    const linkedByHand = !run.fromStrava && run.activityId && !run.stepLog;
    const vdot = currentVdot();
    const targetFor = (step) => (step.target && vdot ? Zones.targetPace(vdot, step.target) : null);

    const draw = (choice) => {
      let plan = own;
      if (!plan && choice && choice !== 'none') {
        const t = resolveLinkChoice(choice)?.training;
        if (t) plan = { steps: flatten(t), label: t.name };
      }
      const result = streams && plan
        ? Analysis.analyse({ steps: plan.steps, streams, laps, stepLog: plan.stepLog, activityStart: activity.startedAt, targetFor })
        : null;
      const segs = result ? result.segments : [];
      const efforts = detail.activity?.bestEfforts || (streams ? Analysis.bestEfforts(streams) : {});
      const effortRows = Object.entries(efforts).sort((a, b) => a[0] - b[0]);
      const sourceText = { laps: 'rondes van je horloge', app: 'de stappen zoals je ze in de app liep', plan: 'het plan, vanaf de start (geschat)' }[result?.source] || '';
      const lapRows = !result && laps ? laps : null;
      app.querySelector('.analysis').innerHTML = `${head}
        ${!streams ? '<div class="card"><p class="small">Strava heeft geen per-seconde data van dit loopje (handmatig ingevoerd of zonder GPS).</p></div>' : `
        <div class="card an-chart-card">${analysisChart(streams, segs)}</div>`}
        ${!own && groups.length ? `
          <div class="card an-link">
            <label class="an-choose small">Training:
              <select name="plan">
                ${groups.map((g) => `<optgroup label="${esc(g.label)}">${g.items.map((o) => `<option value="${esc(o.value)}"${o.value === choice ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</optgroup>`).join('')}
                <option value="none"${choice === 'none' ? ' selected' : ''}>Geen training</option>
              </select>
            </label>
            ${choice && choice !== 'none' ? '<button class="btn primary small" data-act="link">✓ Koppelen en afvinken</button><p class="muted small">Koppelen zet dit loopje bij de training: die telt dan als gedaan in je schema en planning.</p>' : ''}
          </div>` : ''}
        ${linkedByHand ? `
          <p class="an-linked small">🔗 Gekoppeld aan deze training. <button class="btn small" data-act="unlink">Ontkoppelen</button></p>` : ''}
        ${result ? `
          <div class="card an-steps">
            <h3>Plan en werkelijk</h3>
            <p class="muted small">Stapgrenzen uit ${sourceText}.</p>
            <table>
              <thead><tr><th>Stap</th><th>Doel</th><th>Tempo</th><th>♥</th><th></th></tr></thead>
              <tbody>${segs.map((s) => `
                <tr class="v-${s.verdict || 'none'}">
                  <td><i style="background:${kindInfo(s.step.kind).color}"></i>${esc(s.step.label || kindInfo(s.step.kind).label)}${s.step.rep ? ` <span class="muted">${s.step.rep}/${s.step.reps}</span>` : ''}${s.step.distance ? ` <span class="muted">${s.step.distance} m</span>` : ''}</td>
                  <td class="muted">${s.target ? (s.target.fromDistance ? Zones.formatPace(s.target.slow) : Zones.formatRange([s.target.slow, s.target.fast])) : '–'}</td>
                  <td>${s.pace ? Zones.formatPace(s.pace) : '–'}${s.distance && !s.step.distance ? `<span class="muted small"> ${s.distance} m</span>` : ''}</td>
                  <td>${s.avgHr || '–'}${s.hrDrop > 0 ? ` <span class="muted small">↓${s.hrDrop}</span>` : ''}</td>
                  <td class="an-verdict">${verdictText(s)}</td>
                </tr>`).join('')}</tbody>
            </table>
          </div>` : ''}
        ${result && result.insights.length ? result.insights.map((i) => `<div class="card an-tip an-${i.level}">${esc(i.text)}</div>`).join('') : ''}
        ${!result && streams ? (() => {
          const dec = Analysis.aerobicDecoupling(streams);
          return dec === null ? '' : `<div class="card an-tip an-${dec > 0.05 ? 'warn' : 'good'}">Ontkoppeling tempo/hartslag: ${String(Math.round(dec * 1000) / 10).replace('.', ',')}%. ${dec > 0.05 ? 'Je hartslag liep op bij gelijk tempo.' : 'Onder 5%: rustig en stabiel gelopen.'}</div>`;
        })() : ''}
        ${lapRows ? `
          <div class="card"><h3>Rondes</h3><table><thead><tr><th>#</th><th>Afstand</th><th>Tijd</th><th>Tempo</th></tr></thead><tbody>
            ${lapRows.map((l, i) => `<tr><td>${i + 1}</td><td>${l.distance} m</td><td>${formatDuration(Math.round(l.end - l.start))}</td><td>${l.distance > 20 ? Zones.formatPace(((l.end - l.start) / l.distance) * 1000) : '–'}</td></tr>`).join('')}
          </tbody></table></div>` : ''}
        ${effortRows.length ? `
          <div class="card"><h3>Snelste stukken in dit loopje</h3>
            <ul class="records">${effortRows.map(([m, sec]) => `<li><span>${Workout.formatDistance(Number(m))}</span><strong>${formatDuration(sec)}</strong><span class="muted small">${Zones.formatPace((sec / m) * 1000)} /km</span></li>`).join('')}</ul>
          </div>` : ''}`;
    };

    let choice = defaultLinkChoice(groups, day);
    draw(choice);
    app.onchange = (e) => {
      if (e.target.name !== 'plan') return;
      choice = e.target.value;
      draw(choice);
    };
    app.onclick = (e) => {
      if (e.target.closest('[data-act=link]')) {
        const picked = resolveLinkChoice(choice);
        if (!picked) return;
        const saved = Store.history.put({
          trainingId: picked.trainingId,
          name: picked.training.name,
          startedAt: activity.startedAt,
          elapsed: Math.min(24 * 3600, Math.round(activity.movingTime || activity.elapsedTime || 0)),
          planned: totalDuration(picked.training),
          completed: true,
          distance: activity.distance ? Math.round(activity.distance) : null,
          avgHr: activity.avgHr ? Math.round(activity.avgHr) : null,
          activityId: activity.id,
        });
        syncNow();
        toast('Gekoppeld: de training telt als gedaan');
        return navigate(`#/analyse/${encodeURIComponent(saved.id)}`);
      }
      if (e.target.closest('[data-act=unlink]')) {
        if (!confirm('Koppeling met deze training weghalen? Het Strava-loopje blijft gewoon staan.')) return;
        Store.history.remove(run.id);
        syncNow();
        toast('Ontkoppeld');
        navigate(`#/analyse/${encodeURIComponent(activity.id)}`);
      }
    };
  }

  // ---------- Strava ----------

  // Schoenen: na ~600 km vervangen overwegen, na ~800 km echt.
  function shoeState(km) {
    return km >= 800 ? { icon: '🔴', text: 'vervangen' } : km >= 600 ? { icon: '🟡', text: 'binnenkort vervangen' } : { icon: '🟢', text: '' };
  }

  function shoesHtml(shoes) {
    const active = (shoes || []).filter((x) => !x.retired);
    if (!active.length) return '';
    return `<ul class="shoes">${active.map((x) => {
      const km = Math.round(x.distance / 1000);
      const st = shoeState(km);
      return `<li><span>${st.icon} ${esc(x.name)}${x.primary ? ' <small class="muted">(standaard)</small>' : ''}</span><span>${km} km${st.text ? ` · ${st.text}` : ''}</span></li>`;
    }).join('')}</ul>`;
  }

  // Haalt nieuwe loopjes op bij Strava (hooguit eens per uur, tenzij `force`).
  async function stravaSync(force) {
    if (!online || loginRequired) return;
    const last = Number(localStorage.getItem('hl:stravaCheck') || 0);
    if (!force && Date.now() - last < 3600000) return;
    localStorage.setItem('hl:stravaCheck', String(Date.now()));
    try {
      const st = await Api.get('api/strava/status');
      if (!st.connected) return;
      const r = await Api.post('api/strava/sync');
      await syncNow();
      if (r.linked) toast(`${r.linked} Strava-loopje(s) gekoppeld aan je training`);
      else if (force) toast(r.imported ? `${r.imported} loopje(s) van Strava bijgewerkt` : 'Strava: niets nieuws');
      if (location.hash.startsWith('#/history')) renderHistory();
    } catch (err) {
      if (force) toast(err.message || 'Strava ophalen mislukt');
    }
  }

  async function showStravaStatus() {
    let st;
    try {
      st = await Api.get('api/strava/status');
    } catch {
      st = null;
    }
    const box = app.querySelector('.strava-info');
    if (!box) return;
    if (!st) return (box.innerHTML = '<p class="muted small">Status niet beschikbaar (offline?).</p>');
    const domain = esc(location.hostname);
    // Formulier voor client-id en -secret (opgeslagen op de server, versleuteld).
    const form = (current) => `
      <form class="strava-form">
        <label class="field">Client ID<input name="clientId" inputmode="numeric" autocomplete="off" required value="${esc(current || '')}" placeholder="bijv. 123456"></label>
        <label class="field">Client Secret<input name="clientSecret" type="password" autocomplete="off" ${current ? 'placeholder="Leeg laten = huidige houden"' : 'required'}></label>
        <div class="actions"><button class="btn primary" type="submit">Opslaan</button>${current ? '<button class="btn" type="button" data-act="strava-config-remove">Verwijderen</button>' : ''}</div>
      </form>`;
    if (!st.configured) {
      box.innerHTML = `
        <p class="muted small">Nog niet ingesteld. Maak een gratis API-app op <a href="https://www.strava.com/settings/api" target="_blank" rel="noopener">strava.com/settings/api</a> met als <em>Authorization Callback Domain</em> <code>${domain}</code>, en vul hieronder Client ID en Client Secret in. Het secret wordt versleuteld op de server bewaard.</p>
        ${form('')}`;
      return;
    }
    const appInfo = st.source === 'env'
      ? '<p class="muted small">API-app ingesteld via de serverconfiguratie (STRAVA_CLIENT_ID/SECRET).</p>'
      : `<details class="strava-app"><summary class="small">API-app: client-id ${esc(st.clientId)}</summary>
           ${st.connected ? '<p class="muted small">Ontkoppel eerst om een andere API-app in te stellen. Een nieuw secret van dezelfde app kun je wel opslaan.</p>' : ''}
           ${form(st.clientId)}</details>`;
    box.innerHTML = (st.connected
      ? `<p class="small">Gekoppeld${st.athlete ? ` als <strong>${esc(st.athlete)}</strong>` : ''}. ${st.lastSync ? `Laatst opgehaald: ${formatDate(st.lastSync)} ${formatTime(st.lastSync)}.` : ''}</p>
         ${shoesHtml(st.shoes)}
         <div class="actions">
           <button class="btn" data-act="strava-sync">🔄 Nu ophalen</button>
           <button class="btn" data-act="strava-off">Ontkoppelen</button>
         </div>
         <label class="toggle-row"><input type="checkbox" data-act="strava-hook" ${st.webhook ? 'checked' : ''}>
           <span>Automatisch bijwerken<small>Strava meldt een nieuw loopje meteen aan de app (webhook), ook als de app dicht is. Aanzetten kan alleen via het publieke https-adres.</small></span></label>`
      : `<p class="muted small">Haal je loopjes (afstand, tempo, hartslag) en schoenen op uit Strava. Alleen lezen.</p>
         <a class="btn strava-btn" href="api/strava/connect">Koppelen met Strava</a>`) + appInfo;
  }

  // Client-id en -secret opslaan vanuit het Strava-formulier.
  async function saveStravaConfig(formEl) {
    const button = formEl.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await Api.post('api/strava/config', { clientId: formEl.elements.clientId.value, clientSecret: formEl.elements.clientSecret.value });
      toast('Strava-instellingen opgeslagen');
      showStravaStatus();
    } catch (err) {
      toast(err.message || 'Opslaan mislukt');
      button.disabled = false;
    }
  }

  // ---------- meldingen en gezamenlijke agenda (instellingen) ----------

  function base64UrlToBytes(text) {
    const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  }

  const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  async function currentPushSubscription() {
    if (!pushSupported()) return null;
    const reg = await navigator.serviceWorker.getRegistration();
    return reg ? reg.pushManager.getSubscription() : null;
  }

  async function enablePush() {
    if (!pushSupported()) return toast('Meldingen werken hier niet. Op iPhone: zet de app eerst op je beginscherm en open hem daar.');
    // Toestemming direct in de klik vragen (iOS eist een gebruikersactie).
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return toast('Geen toestemming voor meldingen');
    try {
      const reg = await navigator.serviceWorker.ready;
      const { publicKey } = await Api.get('api/push/config');
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) });
      await Api.post('api/push/subscribe', { subscription: sub.toJSON() });
      toast('Meldingen staan aan op dit toestel');
    } catch (err) {
      toast(`Meldingen aanzetten lukte niet${err.message ? `: ${err.message}` : ''}`);
    }
  }

  async function disablePush() {
    const sub = await currentPushSubscription();
    if (!sub) return;
    try {
      await Api.post('api/push/unsubscribe', { endpoint: sub.endpoint });
    } catch {
      /* server niet bereikbaar: lokaal toch uitzetten */
    }
    await sub.unsubscribe().catch(() => {});
    toast('Meldingen uit op dit toestel');
  }

  async function showPushStatus() {
    const box = app.querySelector('.push-info');
    if (!box) return;
    let cfg;
    try {
      cfg = await Api.get('api/push/config');
    } catch {
      box.innerHTML = '<p class="muted small">Status niet beschikbaar (offline?).</p>';
      return;
    }
    const sub = await currentPushSubscription().catch(() => null);
    const p = cfg.prefs;
    const toggle = (key, label, timeKey, hint) => `
      <label class="toggle-row"><input type="checkbox" data-push="${key}" ${p[key] ? 'checked' : ''}>
        <span>${label}${hint ? `<small>${hint}</small>` : ''}</span></label>
      ${timeKey ? `<label class="field inline">Om <input type="time" data-push="${timeKey}" value="${esc(p[timeKey])}"></label>` : ''}`;
    if (!box.isConnected) return;
    box.innerHTML = `
      <p class="small">${sub ? '✅ Meldingen staan aan op dit toestel.' : 'Meldingen staan uit op dit toestel.'} ${cfg.devices ? `${cfg.devices} toestel${cfg.devices === 1 ? '' : 'len'} ontvangt meldingen.` : ''}</p>
      <div class="actions">
        ${sub ? '<button class="btn" data-act="push-test">Testmelding</button><button class="btn" data-act="push-off">Uitzetten</button>' : '<button class="btn primary" data-act="push-on">🔔 Meldingen aanzetten</button>'}
      </div>
      ${pushSupported() ? '' : '<p class="muted small">Op iPhone werken meldingen alleen als de app op je beginscherm staat (Deel → Zet op beginscherm), vanaf iOS 16.4.</p>'}
      ${toggle('trainingDay', 'Herinnering op een trainingsdag', 'dayTime')}
      ${toggle('weekly', 'Zondagavond: welke dagen rennen we deze week?', 'weeklyTime')}
      ${toggle('load', 'Waarschuwing als je belasting te snel oploopt', null, 'Gecontroleerd bij de dagelijkse herinnering, hooguit eens per week per soort')}
      <p class="muted small">Deze keuzes gelden voor alle toestellen.</p>`;
  }

  async function showGraphStatus() {
    const box = app.querySelector('.graph-info');
    if (!box) return;
    let st;
    try {
      st = await Api.get('api/agenda/status');
    } catch {
      box.innerHTML = '<p class="muted small">Status niet beschikbaar (offline?).</p>';
      return;
    }
    if (!box.isConnected) return;
    if (st.configured) {
      box.innerHTML = `
        <p class="small">Gekoppeld met <strong>${esc(st.mailbox)}</strong>. ${st.events} afspraak${st.events === 1 ? '' : 'en'} bijgehouden.
          ${st.lastSync ? `Laatst bijgewerkt: ${formatDate(st.lastSync)} ${formatTime(st.lastSync)}.` : ''}
          ${st.secretExpires ? `Clientgeheim geldig tot ${esc(formatDay(st.secretExpires))}.` : ''}</p>
        ${st.lastError ? `<p class="error small">Laatste fout (${formatTime(st.lastError.at)}): ${esc(st.lastError.message)}</p>` : ''}
        <div class="actions">
          <button class="btn" data-act="graph-sync">🔄 Nu bijwerken</button>
          ${st.source === 'app' ? '<button class="btn" data-act="graph-off">Ontkoppelen</button>' : ''}
        </div>`;
      return;
    }
    box.innerHTML = `
      <p class="muted small">Zet je geplande trainingen automatisch in een Microsoft 365-agenda, bijvoorbeeld jullie gezamenlijke. Vul het e-mailadres van die agenda in en log in met een beheerder van jullie Microsoft 365; de app maakt dan zelf de koppeling aan.</p>
      <form class="graph-auto">
        <label class="field">E-mailadres van de agenda<input name="mailbox" type="email" autocomplete="off" required></label>
        <button class="btn primary" type="submit">Inrichten met Microsoft</button>
      </form>
      <div class="graph-login card" hidden>
        <p class="small">Open <a class="graph-link" target="_blank" rel="noopener">microsoft.com/devicelogin</a>, vul deze code in en log in als beheerder:</p>
        <p class="graph-code"></p>
        <div class="actions"><button class="btn small" type="button" data-act="graph-copy">Code kopiëren</button></div>
      </div>
      <p class="graph-state small muted"></p>
      <details>
        <summary class="small">Handmatig instellen</summary>
        <p class="muted small">Met een eigen app-registratie met de machtiging Calendars.ReadWrite (zie de documentatie).</p>
      <form class="graph-form">
        <label class="field">Tenant (id of domein)<input name="tenantId" autocomplete="off" required placeholder="bijv. contoso.onmicrosoft.com"></label>
        <label class="field">Client-id<input name="clientId" autocomplete="off" required placeholder="00000000-0000-0000-0000-000000000000"></label>
        <label class="field">Clientgeheim<input name="clientSecret" type="password" autocomplete="off" required></label>
        <label class="field">E-mailadres van de agenda<input name="mailbox" type="email" autocomplete="off" required></label>
        <button class="btn" type="submit">Koppelen</button>
      </form>
      </details>`;
  }

  // Inloggen met een Microsoft-code; de server maakt daarna de
  // app-registratie, het geheim en de machtiging aan.
  async function startGraphSetup(form) {
    const button = form.querySelector('button');
    const login = app.querySelector('.graph-login');
    const state = app.querySelector('.graph-state');
    button.disabled = true;
    let id = '';
    try {
      const s = await Api.post('api/agenda/setup', { mailbox: form.elements.mailbox.value });
      id = s.id;
      login.querySelector('.graph-link').href = s.verificationUri;
      login.querySelector('.graph-code').textContent = s.userCode;
      login.hidden = false;
      state.textContent = 'Wachten op je inlog bij Microsoft…';
      const deadline = Date.now() + s.expiresIn * 1000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, s.interval * 1000));
        if (!login.isConnected) return Api.post(`api/agenda/setup/${id}/cancel`).catch(() => {});
        const r = await Api.post(`api/agenda/setup/${id}/poll`);
        if (r.status === 'pending') continue;
        if (r.status === 'done') {
          toast(`Agenda gekoppeld${r.organization ? ` (${r.organization})` : ''}`);
          return showGraphStatus();
        }
        throw new Error(r.message || 'De inlog is niet gelukt.');
      }
      throw new Error('De code is verlopen. Start opnieuw.');
    } catch (err) {
      if (login.isConnected) login.hidden = true;
      state.textContent = err.message || 'Inrichten mislukt';
      state.classList.add('error');
      if (id) Api.post(`api/agenda/setup/${id}/cancel`).catch(() => {});
    } finally {
      button.disabled = false;
    }
  }

  // Apple Health-export inlezen (in de browser) en de samenvattingen in
  // stukken naar de server sturen.
  async function importHealth(input) {
    const file = input.files && input.files[0];
    const status = app.querySelector('.health-status');
    if (!file || !status) return;
    if (typeof DecompressionStream === 'undefined') {
      status.textContent = 'Deze browser kan het zipbestand niet uitpakken (iOS 16.4 of nieuwer nodig).';
      return;
    }
    status.textContent = 'Lezen… 0%';
    let runs;
    try {
      runs = await Health.importExport(file, { onProgress: (f) => { status.textContent = `Lezen… ${Math.round(f * 100)}%`; } });
    } catch (err) {
      status.textContent = `Lezen mislukt: ${err.message}`;
      return;
    }
    if (!runs.length) {
      status.textContent = 'Geen hardloopworkouts gevonden in deze export.';
      return;
    }
    let imported = 0;
    let skipped = 0;
    try {
      for (let i = 0; i < runs.length; i += 1000) {
        status.textContent = `Versturen… ${i} van ${runs.length}`;
        const r = await Api.post('api/activities/import', { activities: runs.slice(i, i + 1000) });
        imported += r.imported;
        skipped += r.skipped;
      }
    } catch (err) {
      status.textContent = `Versturen mislukt: ${err.message}`;
      return;
    }
    await syncNow();
    status.textContent = `${imported} loopje(s) geïmporteerd${skipped ? `, ${skipped} overgeslagen (al bekend)` : ''}.`;
    input.value = '';
  }

  // ---------- instellingen ----------

  function renderSettings() {
    const settingsPage = location.hash.split('?')[0].split('/')[2] || '';
    const s = Store.settings();
    const voices = Cues.voices();
    const check = (key, label, hint) => `
      <label class="toggle-row"><input type="checkbox" data-key="${key}" ${s[key] ? 'checked' : ''}>
        <span>${label}${hint ? `<small>${hint}</small>` : ''}</span></label>`;
    const PAGES = {
      signalen: { icon: '🔊', title: 'Signalen en geluid', group: 'Training', hint: 'Piepjes, spraak, trillen, scherm uit' },
      weer: { icon: '🌤️', title: 'Weer', group: 'Training', hint: s.weatherPlace ? s.weatherPlace.name : 'Nog geen plaats' },
      strava: { icon: '🏃', title: 'Strava', group: 'Koppelingen', hint: 'Loopjes automatisch ophalen' },
      health: { icon: '❤️', title: 'Apple Health import', group: 'Koppelingen', hint: 'Oude loopjes importeren' },
      meldingen: { icon: '🔔', title: 'Meldingen', group: 'Planning en meldingen', hint: 'Pushmeldingen op dit toestel' },
      agenda: { icon: '📅', title: 'Agenda', group: 'Planning en meldingen', hint: 'Abonneerlink en Microsoft 365' },
      account: { icon: '🔐', title: 'Wachtwoord en API-toegang', group: 'Account en data', hint: 'Inloggen, tokens, koppeling testen' },
      export: { icon: '📊', title: 'Exporteren naar Excel', group: 'Account en data', hint: 'Geschiedenis en planning' }
    };
    const body = {
      signalen: `
<h4 class="settings-sub">Tijdens het lopen</h4>
        ${check('beeps', 'Piepjes bij elke nieuwe stap')}
        ${check('countdown', 'Aftellen (3-2-1) voor elke wissel')}
        ${check('halfway', 'Dubbel piepje halverwege een stap', 'Alleen bij stappen van een minuut of langer')}
        ${check('speech', 'Gesproken aankondiging', 'Bijv. "Wandelen, 1 minuut en 30 seconden, ronde 3 van 8"')}
        ${check('vibrate', 'Trillen', 'Werkt op Android; iPhone ondersteunt dit niet in de browser')}
        <label class="field">Stem
          <select data-key="voiceURI">
            <option value="">Standaard Nederlandse stem</option>
            ${voices.map((v) => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === s.voiceURI ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')}
          </select>
        </label>
        <label class="field">Volume signalen
          <input type="range" min="0.1" max="1" step="0.1" data-key="volume" value="${s.volume}">
        </label>
        <label class="field">Aftellen voor de start
          <select data-key="leadIn">
            ${[0, 3, 5, 10, 15].map((n) => `<option value="${n}" ${n === Number(s.leadIn) ? 'selected' : ''}>${n ? `${n} seconden` : 'Direct beginnen'}</option>`).join('')}
          </select>
        </label>
<h4 class="settings-sub">Scherm uit / muziek</h4>
        <label class="radio-row"><input type="radio" name="audioMode" value="background" ${s.audioMode === 'background' ? 'checked' : ''}>
          <span>Blijft werken met scherm uit<small>Aanbevolen. Op iPhone pauzeert dit wel muziek uit een andere app.</small></span></label>
        <label class="radio-row"><input type="radio" name="audioMode" value="mix" ${s.audioMode === 'mix' ? 'checked' : ''}>
          <span>Over mijn muziek heen<small>Scherm moet aan blijven; de app houdt het scherm wakker waar de browser dat toestaat.</small></span></label>
        <button class="btn" data-act="test">🔊 Geluid testen</button>
`,
      weer: `
        <p class="muted small">${s.weatherPlace ? `Weer voor <strong>${esc(s.weatherPlace.name)}</strong> bij je geplande trainingen.` : 'Nog geen plaats: kies er een om het weer bij je planning te zien.'} Bron: Open-Meteo.</p>
        <form class="weather-form plan-add">
          <input name="place" type="search" placeholder="Plaatsnaam" aria-label="Plaatsnaam" value="">
          <button class="btn" type="submit">Zoeken</button>
        </form>
        <div class="actions">
          <button class="btn" data-act="geo">📍 Mijn locatie</button>
          ${s.weatherPlace ? '<button class="btn" data-act="noweather">Weer uit</button>' : ''}
        </div>
`,
      strava: `
        <div class="strava-info"><p class="muted small">${loginRequired ? 'Log in om Strava te koppelen.' : 'Status ophalen…'}</p></div>
`,
      health: `
        <p class="muted small">Oude loopjes ophalen uit je Gezondheid-export (afstand, tijd, hartslag): in de Gezondheid-app op je iPhone → je profielfoto → <em>Exporteer alle gezondheidsgegevens</em>, en kies hier het bestand <code>export.zip</code>. Het bestand wordt op dit toestel gelezen; alleen de samenvatting per loopje gaat naar de server. Loopjes die al uit Strava komen worden overgeslagen.</p>
        ${loginRequired ? '<p class="muted small">Log in om te importeren.</p>' : `
        <label class="btn health-pick">📥 export.zip kiezen<input type="file" name="health" accept=".zip,.xml,application/zip,text/xml" hidden></label>
        <p class="muted small health-status" aria-live="polite"></p>`}
`,
      meldingen: `
        <div class="push-info"><p class="muted small">${loginRequired ? 'Log in om meldingen te krijgen.' : 'Status ophalen…'}</p></div>
`,
      agenda: `
        <p class="muted small">Abonneer je op je planning in de agenda van je telefoon of computer (of als kalender in Home Assistant). Wordt elk uur bijgewerkt.</p>
        <div class="calendar-info"><p class="muted small">${loginRequired ? 'Log in om de agendalink te zien.' : 'Link ophalen…'}</p></div>
<h4 class="settings-sub">Gezamenlijke agenda (Microsoft 365)</h4>
        <div class="graph-info"><p class="muted small">${loginRequired ? 'Log in om de agenda te koppelen.' : 'Status ophalen…'}</p></div>
`,
      account: `
        <p class="muted small">Stel je eigen wachtwoord in: daarmee log je in op elk toestel (naast de toegangscode) en beheer je de API-toegang.</p>
        <div class="actions"><a class="btn" href="#/settings/api">🔐 Wachtwoord instellen of wijzigen</a></div>
<h4 class="settings-sub">Koppelingen / API-toegang</h4>
        <p class="muted small">Tokens voor je dashboard (admin-API) aanmaken, intrekken en roteren, en de koppeling testen. Vraagt het beheerderswachtwoord.</p>
        <div class="actions">
          <a class="btn" href="#/settings/api">🔑 API-toegang</a>
          <a class="btn" href="#/settings/koppeling">🔌 Koppeling testen</a>
        </div>
`,
      export: `
        <button class="btn" data-act="export">📊 Geschiedenis en planning naar Excel</button>
`
    };
    const page = PAGES[settingsPage] ? settingsPage : null;
    const accountNote = loginRequired
      ? '<h3>Account</h3><p class="muted small">Niet ingelogd: je trainingen worden niet tussen je toestellen gedeeld.</p><div class="actions"><a class="btn primary" href="#/login">Inloggen</a></div>'
      : !online ? '<h3>Account</h3><p class="muted small">Offline: wijzigingen worden automatisch gesynchroniseerd zodra er weer verbinding is.</p>' : '';
    if (page) {
      app.innerHTML = `
      <section class="settings">
        <a class="back-link" href="#/settings">‹ Instellingen</a>
        <h2>${PAGES[page].title}</h2>
        ${body[page]}
        ${page === 'account' || page === 'export' ? accountNote : ''}
      </section>`;
    } else {
      let hub = '';
      let lastGroup = '';
      Object.entries(PAGES).forEach(([key, info]) => {
        if (info.group !== lastGroup) {
          hub += `<div class="settings-group">${info.group}</div>`;
          lastGroup = info.group;
        }
        hub += `<a class="settings-item" href="#/settings/${key}"><span class="ic">${info.icon}</span><span class="tx"><b>${esc(info.title)}</b><small>${esc(info.hint)}</small></span><span class="chev">›</span></a>`;
      });
      app.innerHTML = `
      <section class="settings">
        <h2>Instellingen</h2>
        <p class="muted small">Piepjes, weer en dit toestel gelden alleen hier; koppelingen en meldingen horen bij je account.</p>
        ${hub}
        ${accountNote}
      </section>`;
    }

    if (window.speechSynthesis && voices.length === 0) {
      // Stemmen laden asynchroon (vooral in Chrome).
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.onvoiceschanged = null;
        if (location.hash.startsWith('#/settings')) renderSettings();
      };
    }

    app.onsubmit = async (e) => {
      if (e.target.closest('.graph-auto')) {
        e.preventDefault();
        return startGraphSetup(e.target);
      }
      if (e.target.closest('.strava-form')) {
        e.preventDefault();
        return saveStravaConfig(e.target);
      }
      if (e.target.closest('.graph-form')) {
        e.preventDefault();
        const f = e.target.elements;
        const button = e.target.querySelector('button');
        button.disabled = true;
        try {
          const r = await Api.post('api/agenda/config', { tenantId: f.tenantId.value, clientId: f.clientId.value, clientSecret: f.clientSecret.value, mailbox: f.mailbox.value });
          toast(`Gekoppeld${r.calendar ? ` met agenda "${r.calendar}"` : ''}`);
          showGraphStatus();
        } catch (err) {
          toast(err.message || 'Koppelen mislukt');
          button.disabled = false;
        }
        return;
      }
      if (!e.target.closest('.weather-form')) return;
      e.preventDefault();
      const name = e.target.elements.place.value.trim();
      if (!name) return;
      try {
        const place = await Weather.geocode(name);
        if (!place) return toast('Plaats niet gevonden');
        Weather.clearCache();
        Store.saveSettings({ weatherPlace: place });
        toast(`Weer voor ${place.name}`);
        renderSettings();
      } catch {
        toast('Zoeken lukte niet (geen verbinding?)');
      }
    };

    if (!loginRequired) {
      showStravaStatus();
      showPushStatus();
      showGraphStatus();
    }

    if (!loginRequired) {
      fetch('api/calendar/info', { credentials: 'same-origin', cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then(({ path }) => {
          const box = app.querySelector('.calendar-info');
          if (!box) return;
          const url = new URL(path, location.href);
          const ingress = location.pathname.includes('/hassio_ingress/');
          box.innerHTML = ingress
            ? '<p class="muted small">Open de app via de tunnel of de poort (niet via het Home Assistant-zijpaneel) om de agendalink te zien: een agenda-app kan niet via Home Assistant inloggen.</p>'
            : `<input class="calendar-url" readonly value="${esc(url.href)}" aria-label="Agendalink">
               <div class="actions">
                 <a class="btn" href="${esc(url.href.replace(/^https?:/, 'webcal:'))}">📆 Abonneren</a>
                 <button class="btn" data-act="copycal">Link kopiëren</button>
               </div>
               <p class="muted small">Houd deze link voor jezelf: iedereen met de link ziet je planning.</p>`;
        })
        .catch(() => {
          const box = app.querySelector('.calendar-info');
          if (box) box.innerHTML = '<p class="muted small">Agendalink niet beschikbaar (offline?).</p>';
        });
    }

    app.onchange = (e) => {
      const el = e.target;
      if (el.dataset.push) {
        const value = el.type === 'checkbox' ? el.checked : el.value;
        if (el.type === 'time' && !value) return;
        Api.post('api/push/prefs', { prefs: { [el.dataset.push]: value } }).catch(() => toast('Opslaan lukte niet (offline?)'));
        return;
      }
      if (el.closest('.graph-form') || el.closest('.graph-auto') || el.closest('.strava-form')) return;
      if (el.name === 'place') return;
      if (el.name === 'health') return importHealth(el);
      if (el.name === 'audioMode') return Store.saveSettings({ audioMode: el.value });
      const key = el.dataset.key;
      if (!key) return;
      const value = el.type === 'checkbox' ? el.checked : key === 'leadIn' || key === 'volume' ? Number(el.value) : el.value;
      Store.saveSettings({ [key]: value });
    };
    app.onclick = async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'test') Cues.test(Store.settings());
      else if (act === 'push-on') enablePush().then(showPushStatus);
      else if (act === 'push-off') disablePush().then(showPushStatus);
      else if (act === 'push-test') {
        try {
          const r = await Api.post('api/push/test');
          toast(r.sent ? 'Testmelding verstuurd' : 'Geen toestel bereikt');
        } catch {
          toast('Versturen lukte niet');
        }
      } else if (act === 'graph-copy') {
        try {
          await navigator.clipboard.writeText(app.querySelector('.graph-code').textContent);
          toast('Code gekopieerd');
        } catch {
          toast('Kopiëren lukte niet');
        }
      } else if (act === 'graph-sync') {
        try {
          const r = await Api.post('api/agenda/sync');
          toast(`Agenda bijgewerkt (${r.created || 0} nieuw, ${r.updated || 0} gewijzigd, ${r.deleted || 0} weg)`);
        } catch (err) {
          toast(err.message || 'Bijwerken lukte niet');
        }
        showGraphStatus();
      } else if (act === 'graph-off') {
        if (!confirm('Agenda ontkoppelen? Toekomstige trainingsafspraken worden uit de agenda gehaald.')) return;
        try {
          await Api.post('api/agenda/disconnect');
          toast('Agenda ontkoppeld');
        } catch {
          toast('Ontkoppelen lukte niet');
        }
        showGraphStatus();
      }
      else if (act === 'export') exportExcel();
      else if (act === 'strava-sync') stravaSync(true).then(() => renderSettings());
      else if (act === 'strava-hook') {
        const on = e.target.checked;
        try {
          await Api.post(on ? 'api/strava/webhook/enable' : 'api/strava/webhook/disable');
          toast(on ? 'Automatisch bijwerken staat aan' : 'Automatisch bijwerken staat uit');
        } catch (err) {
          e.target.checked = !on;
          toast(err.message || 'Lukte niet');
        }
      }
      else if (act === 'strava-config-remove') {
        if (!confirm('Client-id en -secret van Strava verwijderen?')) return;
        try {
          await Api.post('api/strava/config/remove');
          toast('Strava-instellingen verwijderd');
          showStravaStatus();
        } catch (err) {
          toast(err.message || 'Verwijderen mislukt');
        }
      }
      else if (act === 'strava-off') {
        if (!confirm('Strava ontkoppelen? Opgehaalde loopjes blijven staan.')) return;
        try {
          await Api.post('api/strava/disconnect');
          toast('Strava ontkoppeld');
        } catch {
          toast('Ontkoppelen lukte niet');
        }
        renderSettings();
      }
      else if (act === 'noweather') {
        Store.saveSettings({ weatherPlace: null });
        Weather.clearCache();
        renderSettings();
      } else if (act === 'geo') {
        if (!navigator.geolocation) return toast('Locatie wordt niet ondersteund');
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            Weather.clearCache();
            Store.saveSettings({ weatherPlace: { name: 'mijn locatie', lat: Weather.round(pos.coords.latitude), lon: Weather.round(pos.coords.longitude) } });
            toast('Locatie opgeslagen');
            renderSettings();
          },
          () => toast('Geen toegang tot je locatie'),
          { maximumAge: 3600000, timeout: 15000 }
        );
      } else if (act === 'copycal') {
        const input = app.querySelector('.calendar-url');
        try {
          await navigator.clipboard.writeText(input.value);
          toast('Link gekopieerd');
        } catch {
          input.select();
          toast('Selecteer en kopieer de link');
        }
      }
    };
  }

  // ---------- inloggen ----------

  function renderLogin() {
    app.innerHTML = `
      <form class="login card">
        <h2>Inloggen</h2>
        <p class="muted">Vul je wachtwoord in (of de toegangscode van de server). Dit toestel onthoudt de inlog een jaar.</p>
        <input type="password" name="code" autocomplete="current-password" placeholder="Wachtwoord of toegangscode" aria-label="Wachtwoord of toegangscode" required>
        <button class="btn primary" type="submit">Inloggen</button>
        <p class="error" hidden></p>
      </form>`;
    app.onsubmit = async (e) => {
      e.preventDefault();
      const err = app.querySelector('.error');
      try {
        await Api.login(app.querySelector('[name=code]').value);
        loginRequired = false;
        document.body.classList.remove('locked');
        await syncNow();
        navigate('#/');
      } catch (ex) {
        err.textContent = ex instanceof Api.ApiError ? ex.message : 'Geen verbinding met de server.';
        err.hidden = false;
      }
    };
  }

  // ---------- automatisch bijwerken ----------

  // Versie (hash van de app-shell) waarmee deze pagina geladen is. Een
  // geïnstalleerde PWA blijft op de telefoon dagen in het geheugen staan;
  // zonder deze controle draait hij dan door op de oude code. Bij terugkeer
  // naar de app (en elke 10 min) vragen we de serverversie op en herladen we
  // als die anders is, behalve tijdens het lopen, in de editor of het
  // dagboekformulier.
  let loadedVersion = null;
  let reloading = false;

  async function checkForUpdate() {
    if (reloading || !loadedVersion || document.visibilityState !== 'visible') return;
    const busy = /^#\/(run|edit|log|login)/.test(location.hash) || (Store.activeRun() && !Store.activeRun().finished);
    if (busy) return;
    let st;
    try {
      st = await Api.status();
    } catch {
      return; // offline: later opnieuw
    }
    if (!st.version || st.version === loadedVersion) return;
    reloading = true;
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      await reg?.update();
    } catch {
      /* geen service worker: gewoon herladen */
    }
    location.reload();
  }

  // ---------- opstarten ----------

  async function boot() {
    // Service worker alleen buiten Ingress: daar wisselt het pad per sessie,
    // dus een installatie zou daar nooit bruikbaar zijn.
    if ('serviceWorker' in navigator && !location.pathname.includes('/hassio_ingress/')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
    window.addEventListener('hashchange', render);
    document.addEventListener('click', onWatchClick);
    window.addEventListener('online', syncNow);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !location.hash.startsWith('#/run')) syncNow();
      checkForUpdate();
    });
    setInterval(checkForUpdate, 10 * 60 * 1000);

    try {
      const status = await Api.status();
      loadedVersion = status.version || null;
      loginRequired = !status.authenticated;
      if (!status.authenticated && !status.configured) {
        document.getElementById('status').textContent = 'Geen toegangscode ingesteld: stel access_code (add-on) of ACCESS_CODE (server) in.';
        document.getElementById('status').hidden = false;
      }
    } catch {
      online = false;
    }
    if (online && !loginRequired) await syncNow();
    setStatus();
    stravaSync(false);
    // Een lopende training heeft voorrang (bijv. na herladen van de pagina).
    const active = Store.activeRun();
    if (active && !active.finished && !location.hash.startsWith('#/run')) location.hash = '#/run/active';
    else render();
    setInterval(() => {
      if (!location.hash.startsWith('#/run') && document.visibilityState === 'visible') syncNow();
    }, 60 * 1000);
  }

  boot();
})();
