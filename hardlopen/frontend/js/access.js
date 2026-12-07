// Instellingen > Koppelingen / API-toegang: tokens voor de admin-API
// (het dashboard) beheren en de koppeling testen. Praat met api/access/*;
// de server bewaart alleen hashes. Een nieuw token staat alleen in het
// geheugen van dit scherm tot je op "Bewaard" tikt of weggaat.
const AccessUi = (() => {
  let revealed = null; // { token, item, rotated }
  let lastScreen = null;

  const SCOPE_LABEL = { read: 'Lezen', write: 'Lezen en schrijven' };
  const ACTION_LABEL = {
    password_set: 'Wachtwoord ingesteld',
    password_changed: 'Wachtwoord gewijzigd',
    password_reset: 'Wachtwoord gereset met toegangscode',
    login: 'Ingelogd',
    login_rejected: 'Inloggen mislukt',
    password_rejected: 'Onjuist wachtwoord of toegangscode',
    unlocked: 'Beheer ontgrendeld',
    token_created: 'Token aangemaakt',
    token_rotated: 'Token geroteerd',
    token_revoked: 'Token ingetrokken',
    api_write: 'Wijziging via de API',
  };

  // Wachtwoord vragen in een eigen dialoog (prompt() toont het in beeld).
  function askPassword(title) {
    return new Promise((resolve) => {
      let dlg = document.getElementById('password-dialog');
      if (!dlg) {
        dlg = document.createElement('dialog');
        dlg.id = 'password-dialog';
        dlg.className = 'password-dialog';
        dlg.innerHTML = `
          <form method="dialog">
            <h3></h3>
            <label class="field">Wachtwoord
              <input type="password" name="password" autocomplete="current-password" required>
            </label>
            <div class="actions">
              <button class="btn primary" value="ok">Bevestigen</button>
              <button class="btn" value="cancel" formnovalidate>Annuleren</button>
            </div>
          </form>`;
        document.body.appendChild(dlg);
      }
      const input = dlg.querySelector('input');
      dlg.querySelector('h3').textContent = title;
      input.value = '';
      dlg.onclose = () => {
        const value = dlg.returnValue === 'ok' ? input.value : null;
        input.value = '';
        resolve(value);
      };
      dlg.showModal();
      input.focus();
    });
  }

  function when(ms, ctx) {
    return ms ? `${ctx.formatDate(ms)} ${ctx.formatTime(ms)}` : 'nooit';
  }

  function apiBase() {
    return new URL('api/admin/v1', location.href).href;
  }

  // ---------- gedeelde toestanden ----------

  function loginNeeded(ctx) {
    return `<p class="muted">Log eerst in met de toegangscode.</p>
      <div class="actions"><a class="btn primary" href="#/login">Inloggen</a></div>`;
  }

  function setupForm() {
    return `
      <div class="card">
        <h3>Wachtwoord instellen</h3>
        <p class="muted small">Eenmalig. Met dit wachtwoord log je voortaan in op elk toestel, open je dit beheer en bevestig je elke wijziging. Bevestig met de toegangscode van de app.</p>
        <form class="access-form" data-form="setup">
          <label class="field">Toegangscode van de app
            <input type="password" name="accessCode" autocomplete="off" required></label>
          <label class="field">Nieuw wachtwoord (min. 12 tekens)
            <input type="password" name="newPassword" autocomplete="new-password" minlength="12" required></label>
          <label class="field">Herhaal wachtwoord
            <input type="password" name="repeat" autocomplete="new-password" minlength="12" required></label>
          <button class="btn primary" type="submit">Instellen</button>
        </form>
      </div>`;
  }

  function unlockForm() {
    return `
      <div class="card">
        <h3>Beheer ontgrendelen</h3>
        <form class="access-form" data-form="unlock">
          <label class="field">Wachtwoord
            <input type="password" name="password" autocomplete="current-password" required></label>
          <button class="btn primary" type="submit">Ontgrendelen</button>
        </form>
        <details class="access-details">
          <summary>Wachtwoord vergeten?</summary>
          <p class="muted small">Stel een nieuw wachtwoord in met de toegangscode. <strong>Alle API-tokens worden dan ingetrokken</strong>; maak daarna een nieuw token voor het dashboard.</p>
          <form class="access-form" data-form="reset">
            <label class="field">Toegangscode van de app
              <input type="password" name="accessCode" autocomplete="off" required></label>
            <label class="field">Nieuw wachtwoord (min. 12 tekens)
              <input type="password" name="newPassword" autocomplete="new-password" minlength="12" required></label>
            <label class="field">Herhaal wachtwoord
              <input type="password" name="repeat" autocomplete="new-password" minlength="12" required></label>
            <button class="btn danger" type="submit">Resetten en tokens intrekken</button>
          </form>
        </details>
      </div>`;
  }

  function header(ctx, title, back = '#/settings') {
    return `<div class="section-head"><h2>${ctx.esc(title)}</h2><a class="btn small" href="${back}">‹ Terug</a></div>`;
  }

  // ---------- API-toegang ----------

  function tokenRow(t, ctx) {
    return `
      <div class="card token-row">
        <div class="section-head">
          <strong>${ctx.esc(t.name)}</strong>
          <span class="chip">${ctx.esc(SCOPE_LABEL[t.scope] || t.scope)}</span>
        </div>
        <p class="small muted">Token <code>${ctx.esc(t.hint)}</code> · aangemaakt ${when(t.createdAt, ctx)}<br>
          Laatst gebruikt: ${when(t.lastUsedAt, ctx)} · laatst gesynct: ${when(t.lastSyncAt, ctx)}</p>
        <div class="actions">
          <button class="btn small" data-act="rotate" data-id="${ctx.esc(t.id)}">Roteren</button>
          <button class="btn small danger" data-act="revoke" data-id="${ctx.esc(t.id)}">Intrekken</button>
        </div>
      </div>`;
  }

  function revealCard(ctx) {
    if (!revealed) return '';
    return `
      <div class="card token-reveal" role="status">
        <h3>${revealed.rotated ? 'Nieuw token na roteren' : 'Nieuw token'}: ${ctx.esc(revealed.item.name)}</h3>
        <p class="small"><strong>Kopieer het nu: het wordt maar één keer getoond.</strong> Daarna zie je alleen nog <code>${ctx.esc(revealed.item.hint)}</code>.
          ${revealed.rotated ? 'Het oude token werkt vanaf nu niet meer: zet dit nieuwe token meteen in het dashboard.' : ''}</p>
        <input class="calendar-url token-value" readonly value="${ctx.esc(revealed.token)}" aria-label="Nieuw token">
        <div class="actions">
          <button class="btn primary" data-act="copy-token">Kopiëren</button>
          <button class="btn" data-act="done-token">Bewaard</button>
        </div>
      </div>`;
  }

  async function renderTokens(ctx) {
    const { app, esc } = ctx;
    app.innerHTML = `<section class="settings">${header(ctx, 'API-toegang')}<p class="muted small">Laden…</p></section>`;
    if (ctx.loginRequired) return (app.innerHTML = `<section class="settings">${header(ctx, 'API-toegang')}${loginNeeded(ctx)}</section>`);
    let status;
    try {
      status = await Api.get('api/access/status');
    } catch (err) {
      if (err.status === 401) return (app.innerHTML = `<section class="settings">${header(ctx, 'API-toegang')}${loginNeeded(ctx)}</section>`);
      return (app.innerHTML = `<section class="settings">${header(ctx, 'API-toegang')}<p class="muted">Niet bereikbaar (offline?).</p></section>`);
    }
    if (!ctx.isCurrent()) return;
    const intro = '<p class="muted small">Tokens waarmee je dashboard de admin-API van deze app gebruikt. De app bewaart alleen een hash; het token zelf zie je één keer.</p>';
    if (!status.passwordSet) return (app.innerHTML = `<section class="settings">${header(ctx, 'API-toegang')}${intro}${setupForm()}</section>`);
    if (!status.unlocked) return (app.innerHTML = `<section class="settings">${header(ctx, 'API-toegang')}${intro}${unlockForm()}</section>`);

    let data;
    let audit;
    try {
      [data, audit] = await Promise.all([Api.get('api/access/tokens'), Api.get('api/access/audit')]);
    } catch (err) {
      if (err.status === 403) return renderTokens(ctx);
      return ctx.toast(err.message || 'Laden mislukt');
    }
    if (!ctx.isCurrent()) return;
    const active = data.items.filter((t) => !t.revokedAt);
    const revoked = data.items.filter((t) => t.revokedAt);
    app.innerHTML = `
      <section class="settings">
        ${header(ctx, 'API-toegang')}
        ${intro}
        <p class="small">🔓 Ontgrendeld tot ${ctx.formatTime(status.unlockedUntil)}. <button class="btn small" data-act="lock">Vergrendelen</button></p>
        ${revealCard(ctx)}
        <h3>Nieuw token</h3>
        <form class="access-form card" data-form="create">
          <label class="field">Naam
            <input name="name" maxlength="60" placeholder="bv. Dashboard" required></label>
          <label class="radio-row"><input type="radio" name="scope" value="read" checked>
            <span>Lezen<small>Alleen ophalen (meta, trainingen, geschiedenis…).</small></span></label>
          <label class="radio-row"><input type="radio" name="scope" value="write">
            <span>Lezen en schrijven<small>Ook aanmaken, wijzigen en verwijderen.</small></span></label>
          <button class="btn primary" type="submit">Token aanmaken</button>
        </form>
        <h3>Actieve tokens (${active.length})</h3>
        ${active.length ? active.map((t) => tokenRow(t, ctx)).join('') : '<p class="muted small">Nog geen tokens. Zonder actief token bestaat de admin-API niet (404).</p>'}
        ${data.env.length ? `
          <div class="card">
            <strong>Terugval uit de serverconfiguratie</strong>
            <p class="small muted">${data.env.map((t) => esc(SCOPE_LABEL[t.scope])).join(' en ')}-token uit <code>.env</code> of een secret werkt nog. Niet meer nodig zodra het dashboard een token van hier gebruikt; laat het dan leeg bij een volgende installatie.</p>
          </div>` : ''}
        ${revoked.length ? `
          <details class="access-details"><summary>Ingetrokken (${revoked.length})</summary>
            ${revoked.map((t) => `<p class="small muted">${esc(t.name)} <code>${esc(t.hint)}</code> · ingetrokken ${when(t.revokedAt, ctx)}${t.rotatedTo ? ' (geroteerd)' : ''}</p>`).join('')}
          </details>` : ''}
        <div class="actions"><a class="btn" href="#/settings/koppeling">🔌 Koppeling testen</a></div>
        <details class="access-details"><summary>Auditlog (laatste ${audit.items.length})</summary>
          ${audit.items.length ? audit.items.map((e) => `<p class="small"><span class="muted">${when(e.ts, ctx)}</span> · ${esc(ACTION_LABEL[e.action] || e.action)}${e.target ? ` · ${esc(e.target)}` : ''}${e.status ? ` · ${esc(e.status)}` : ''}<br><span class="muted">${esc(e.actor || '')}</span></p>`).join('') : '<p class="muted small">Nog leeg.</p>'}
        </details>
        <details class="access-details"><summary>Wachtwoord wijzigen</summary>
          <form class="access-form" data-form="change">
            <label class="field">Huidig wachtwoord
              <input type="password" name="password" autocomplete="current-password" required></label>
            <label class="field">Nieuw wachtwoord (min. 12 tekens)
              <input type="password" name="newPassword" autocomplete="new-password" minlength="12" required></label>
            <label class="field">Herhaal nieuw wachtwoord
              <input type="password" name="repeat" autocomplete="new-password" minlength="12" required></label>
            <button class="btn" type="submit">Wijzigen</button>
          </form>
        </details>
      </section>`;
  }

  // ---------- Koppeling testen ----------

  // Bereikbaarheid zoals een buitenstaander zonder token hem ziet: 401 = de
  // API draait en vraagt om een token; 404 = uit; een omleiding of netwerkfout
  // = Cloudflare Access staat ervoor (dan test je met het service token
  // vanaf het dashboard).
  async function probe() {
    try {
      const res = await fetch('api/admin/v1/meta', { credentials: 'omit', cache: 'no-store', redirect: 'manual' });
      if (res.type === 'opaqueredirect' || res.status === 302 || res.status === 403) return { state: 'access', text: 'Afgeschermd door Cloudflare Access (verwacht als je /api/admin/* met een service token beveiligt).' };
      if (res.status === 401) return { state: 'ok', text: 'Bereikbaar: de API vraagt om een token (401 zonder token, zoals bedoeld).' };
      if (res.status === 404) return { state: 'off', text: 'Uit: er is nog geen actief token (404).' };
      return { state: 'warn', text: `Onverwacht antwoord: HTTP ${res.status}.` };
    } catch {
      return { state: 'access', text: 'Geen direct antwoord: waarschijnlijk Cloudflare Access of geen verbinding.' };
    }
  }

  async function renderTest(ctx) {
    const { app, esc } = ctx;
    const head = header(ctx, 'Koppeling testen', '#/settings/api');
    app.innerHTML = `<section class="settings">${head}<p class="muted small">Testen…</p></section>`;
    if (ctx.loginRequired) return (app.innerHTML = `<section class="settings">${head}${loginNeeded(ctx)}</section>`);
    let status;
    try {
      status = await Api.get('api/access/status');
    } catch (err) {
      return (app.innerHTML = `<section class="settings">${head}${err.status === 401 ? loginNeeded(ctx) : '<p class="muted">Niet bereikbaar (offline?).</p>'}</section>`);
    }
    if (!ctx.isCurrent()) return;
    if (!status.passwordSet || !status.unlocked) {
      app.innerHTML = `<section class="settings">${head}${status.passwordSet ? unlockForm() : setupForm()}</section>`;
      return;
    }
    let info;
    let reach;
    try {
      [info, reach] = await Promise.all([Api.get('api/access/overview'), probe()]);
    } catch (err) {
      if (err.status === 403) return renderTest(ctx);
      return ctx.toast(err.message || 'Testen mislukt');
    }
    if (!ctx.isCurrent()) return;
    const icon = { ok: '✅', off: '⚪', access: '🔒', warn: '⚠️' }[reach.state];
    app.innerHTML = `
      <section class="settings">
        ${head}
        <div class="card">
          <p><strong>${info.enabled ? '✅ Admin-API staat aan' : '⚪ Admin-API staat uit'}</strong></p>
          <p class="small">${icon} ${esc(reach.text)}</p>
          <p class="small muted">Basis-URL voor het dashboard:</p>
          <input class="calendar-url" readonly value="${esc(apiBase())}" aria-label="Basis-URL admin-API">
          <div class="actions"><button class="btn small" data-act="copy-base">URL kopiëren</button></div>
        </div>
        <div class="card">
          <p class="small">App-versie <strong>${esc(info.appVersion)}</strong> · contract <strong>${esc(info.contractVersion)}</strong></p>
          <p class="small">Dashboard laatst gesynct: <strong>${when(info.lastSyncAt, ctx)}</strong><br>
            API laatst gebruikt: ${when(info.lastUsedAt, ctx)} · actieve tokens: ${info.activeTokens}${info.envTokens.length ? ` (+ ${info.envTokens.length} uit serverconfiguratie)` : ''}</p>
        </div>
        <h3>Gepubliceerde collecties</h3>
        <table class="access-table">
          <thead><tr><th>Collectie</th><th>Records</th><th>Rechten</th></tr></thead>
          <tbody>
            ${info.collections.map((c) => `<tr><td>${esc(c.label || c.name)}<br><code class="small">${esc(c.name)}</code></td><td>${esc(c.count)}</td><td class="small">${['lezen', c.creatable ? 'aanmaken' : '', c.writable ? 'wijzigen' : '', c.deletable ? 'verwijderen' : ''].filter(Boolean).join(', ')}</td></tr>`).join('')}
          </tbody>
        </table>
        <h3>Test met een token</h3>
        <p class="muted small">Optioneel: plak een token om te zien wat het dashboard krijgt. Het token gaat alleen van dit toestel naar deze app en wordt niet bewaard.</p>
        <form class="access-form" data-form="probe-token">
          <input class="calendar-url" type="password" name="token" placeholder="hlt_…" autocomplete="off" aria-label="Token om te testen">
          <div class="actions"><button class="btn" type="submit">Testen</button></div>
        </form>
        <div class="probe-result"></div>
        <div class="actions"><button class="btn" data-act="retest">🔄 Opnieuw testen</button></div>
      </section>`;
  }

  async function probeToken(token, ctx) {
    const box = ctx.app.querySelector('.probe-result');
    if (!box) return;
    box.innerHTML = '<p class="muted small">Bezig…</p>';
    try {
      const res = await fetch('api/admin/v1/meta', { credentials: 'omit', cache: 'no-store', redirect: 'manual', headers: { Authorization: `Bearer ${token}` } });
      if (res.status === 200) {
        const meta = await res.json();
        box.innerHTML = `<p class="small">✅ Token werkt: contract ${ctx.esc(meta.contractVersion)}, ${meta.collections.length} collecties.</p>`;
      } else if (res.status === 401) box.innerHTML = '<p class="small">❌ Token wordt geweigerd (ingetrokken, geroteerd of verkeerd gekopieerd).</p>';
      else if (res.type === 'opaqueredirect' || res.status === 403) box.innerHTML = '<p class="small">🔒 Cloudflare Access houdt dit verzoek tegen; test vanaf het dashboard met het service token.</p>';
      else box.innerHTML = `<p class="small">⚠️ HTTP ${res.status}</p>`;
    } catch {
      box.innerHTML = '<p class="small">🔒 Geen antwoord: waarschijnlijk Cloudflare Access of geen verbinding.</p>';
    }
  }

  // ---------- acties ----------

  function formValues(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  function bind(ctx, rerender) {
    const { app, toast } = ctx;
    const fail = (err) => toast(err.status === 429 ? 'Te veel pogingen, probeer het over een kwartier opnieuw' : err.message || 'Mislukt');

    app.onsubmit = async (e) => {
      const form = e.target.closest('form[data-form]');
      if (!form) return;
      e.preventDefault();
      const kind = form.dataset.form;
      const v = formValues(form);
      try {
        if ((kind === 'setup' || kind === 'reset' || kind === 'change') && v.newPassword !== v.repeat) return toast('De wachtwoorden zijn niet gelijk');
        if (kind === 'setup') {
          await Api.post('api/access/password', { accessCode: v.accessCode, newPassword: v.newPassword });
          toast('Wachtwoord ingesteld: je kunt er voortaan mee inloggen');
        } else if (kind === 'reset') {
          if (!confirm('Alle API-tokens worden ingetrokken. Doorgaan?')) return;
          const r = await Api.post('api/access/password', { reset: true, accessCode: v.accessCode, newPassword: v.newPassword });
          toast(`Wachtwoord gereset, ${r.revoked} token(s) ingetrokken`);
        } else if (kind === 'change') {
          await Api.post('api/access/password', { password: v.password, newPassword: v.newPassword });
          toast('Wachtwoord gewijzigd');
        } else if (kind === 'unlock') {
          await Api.post('api/access/unlock', { password: v.password });
        } else if (kind === 'create') {
          const password = await askPassword(`Token "${v.name}" aanmaken`);
          if (password === null) return;
          revealed = await Api.post('api/access/tokens', { name: v.name, scope: v.scope, password });
        } else if (kind === 'probe-token') {
          if (v.token) await probeToken(v.token.trim(), ctx);
          form.reset();
          return;
        }
        rerender(ctx);
      } catch (err) {
        fail(err);
      }
    };

    app.onclick = async (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      try {
        if (act === 'lock') {
          await Api.post('api/access/lock');
          revealed = null;
          rerender(ctx);
        } else if (act === 'copy-token' || act === 'copy-base') {
          const input = app.querySelector(act === 'copy-token' ? '.token-value' : '.calendar-url');
          try {
            await navigator.clipboard.writeText(input.value);
          } catch {
            input.select();
            document.execCommand('copy');
          }
          toast('Gekopieerd');
        } else if (act === 'done-token') {
          revealed = null;
          rerender(ctx);
        } else if (act === 'rotate' || act === 'revoke') {
          const id = btn.dataset.id;
          const question = act === 'rotate'
            ? 'Roteren: je krijgt een nieuw token en het huidige werkt direct niet meer.'
            : 'Intrekken: dit token werkt direct niet meer.';
          if (!confirm(question)) return;
          const password = await askPassword(act === 'rotate' ? 'Token roteren' : 'Token intrekken');
          if (password === null) return;
          const r = await Api.post(`api/access/tokens/${encodeURIComponent(id)}/${act}`, { password });
          if (act === 'rotate') revealed = { ...r, rotated: true };
          else toast('Token ingetrokken');
          rerender(ctx);
        } else if (act === 'retest') rerender(ctx);
      } catch (err) {
        fail(err);
      }
    };
  }

  // view: 'api' (tokens) of 'koppeling' (testen).
  function render(view, ctx) {
    const screen = view === 'koppeling' ? renderTest : renderTokens;
    if (lastScreen !== view && view !== 'api') revealed = null;
    lastScreen = view;
    bind(ctx, screen);
    return screen(ctx);
  }

  // Verlaat je het scherm, dan is een nog getoond token weg.
  function leave() {
    revealed = null;
    lastScreen = null;
  }

  return { render, leave };
})();
