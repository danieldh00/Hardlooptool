const crypto = require('crypto');

// De agendakoppeling automatisch inrichten, zoals in Aquatech: een
// beheerder van de Microsoft 365-omgeving logt in met een Microsoft-code en
// -link (device code flow), waarna de app zelf een app-registratie, een
// clientgeheim en de toepassingsmachtiging Calendars.ReadWrite aanmaakt. Het
// token van de beheerder blijft alleen in het geheugen tot alles is
// ingericht en wordt nooit bewaard; bewaard worden tenant-id, client-id en
// het (versleutelde) clientgeheim. Alleen vaste Microsoft-hosts.

const LOGIN = 'https://login.microsoftonline.com/organizations/oauth2/v2.0';
const GRAPH = 'https://graph.microsoft.com/v1.0';
// Openbare client "Microsoft Graph Command Line Tools" (Graph PowerShell),
// bedoeld voor inloggen met Graph-beheerrechten. Te vervangen met
// GRAPH_SETUP_CLIENT_ID.
const DEFAULT_SETUP_CLIENT = '14d82eec-204b-4c2f-b7e8-296a70dab67e';
const SCOPES = ['Application.ReadWrite.All', 'AppRoleAssignment.ReadWrite.All', 'Organization.Read.All'].map((s) => `https://graph.microsoft.com/${s}`).join(' ');
const GRAPH_APP_ID = '00000003-0000-0000-c000-000000000000';
const ROLE = 'Calendars.ReadWrite';
const APP_NAME = 'Hardlopen agenda';
// Markering waaraan we een door Hardlopen aangemaakte app herkennen; een app
// met alleen dezelfde naam wordt niet aangeraakt.
const APP_TAG = 'hardlopen-agenda';
const SESSION_MS = 15 * 60 * 1000;
const SECRET_MONTHS = 24;
const MANUAL_HINT = 'Gebruik anders het handmatige stappenplan (Instellingen → Handmatig instellen).';

const setupError = (message, status = 424) => Object.assign(new Error(message), { status, code: 'graph_setup_failed' });

// Foutantwoord van de Microsoft-inlog -> Nederlandse melding.
function loginProblem(body) {
  const found = /AADSTS(\d{4,7})/.exec(String(body?.error_description || ''));
  const code = found ? found[1] : '';
  const known = {
    65001: 'Er is nog geen toestemming gegeven voor de inlog-app. Log in als globale beheerder en geef toestemming voor de organisatie (AADSTS65001).',
    90094: 'Er is beheerderstoestemming nodig. Log in als globale beheerder (AADSTS90094).',
    90095: 'Er is beheerderstoestemming nodig. Log in als globale beheerder (AADSTS90095).',
    700016: 'De inlog-app is niet bekend in deze Microsoft-omgeving (AADSTS700016).',
    50105: 'Dit account heeft geen toegang tot de inlog-app (AADSTS50105).',
    53003: 'Een beleid voor voorwaardelijke toegang blokkeert deze inlog (AADSTS53003).',
    50076: 'Microsoft vraagt meervoudige verificatie (AADSTS50076); rond die af en probeer opnieuw.',
  };
  const text = known[code] || (code ? `Microsoft weigerde de inlog (AADSTS${code}).` : 'Microsoft weigerde de inlog.');
  return `${text} ${MANUAL_HINT}`;
}

function createGraphSetup({ fetchImpl = globalThis.fetch, now = () => Date.now(), clientId = process.env.GRAPH_SETUP_CLIENT_ID || DEFAULT_SETUP_CLIENT } = {}) {
  const sessions = new Map(); // id -> { deviceCode, interval, nextPoll, expiresAt, mailbox, token?, result?, provisioning? }

  async function call(url, init) {
    let res;
    try {
      res = await fetchImpl(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(20_000) });
    } catch {
      throw setupError('Microsoft is niet bereikbaar vanaf de server.');
    }
    let body = {};
    try {
      body = await res.json();
    } catch {
      body = {};
    }
    return { status: res.status, body };
  }

  const graph = (token, method, path, payload) =>
    call(`${GRAPH}${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: payload ? JSON.stringify(payload) : undefined });

  function expectOk(result, doing) {
    if (result.status >= 200 && result.status < 300) return;
    const code = result.body?.error?.code ? ` (${String(result.body.error.code).slice(0, 60)})` : '';
    if (result.status === 401 || result.status === 403) throw setupError(`Microsoft weigerde ${doing}${code}. Log in met een account met de rol globale beheerder en probeer opnieuw.`);
    throw setupError(`Microsoft gaf een fout bij ${doing} (${result.status})${code}. ${MANUAL_HINT}`);
  }

  // Maakt de app, het geheim en de machtiging aan (of vernieuwt het geheim
  // van de bestaande app).
  async function provision(token) {
    const org = await graph(token, 'GET', '/organization?$select=id,displayName');
    expectOk(org, 'het opvragen van de organisatie');
    const organization = org.body.value?.[0];
    if (!organization?.id) throw setupError('Microsoft gaf de organisatie niet terug.');
    const resource = await graph(token, 'GET', `/servicePrincipals?$filter=appId eq '${GRAPH_APP_ID}'&$select=id,appRoles`);
    expectOk(resource, 'het opvragen van Microsoft Graph');
    const graphPrincipal = resource.body.value?.[0];
    const role = (graphPrincipal?.appRoles || []).find((r) => r.value === ROLE && (r.allowedMemberTypes || []).includes('Application'));
    if (!role) throw setupError(`De machtiging ${ROLE} is niet gevonden in deze Microsoft-omgeving.`);

    const existing = await graph(token, 'GET', `/applications?$filter=${encodeURIComponent(`displayName eq '${APP_NAME}'`)}&$select=id,appId,tags`);
    expectOk(existing, 'het zoeken naar de app');
    const found = existing.body.value || [];
    if (found.length > 1 || (found.length === 1 && !(found[0].tags || []).includes(APP_TAG))) {
      throw setupError(`Er bestaat al een app "${APP_NAME}" die niet door Hardlopen is aangemaakt (of er zijn er meerdere). Hernoem of verwijder die in Entra en probeer opnieuw.`, 409);
    }
    let application = found[0];
    if (!application) {
      const created = await graph(token, 'POST', '/applications', {
        displayName: APP_NAME,
        signInAudience: 'AzureADMyOrg',
        tags: [APP_TAG],
        requiredResourceAccess: [{ resourceAppId: GRAPH_APP_ID, resourceAccess: [{ id: role.id, type: 'Role' }] }],
      });
      expectOk(created, 'het aanmaken van de app');
      application = created.body;
    }
    const principals = await graph(token, 'GET', `/servicePrincipals?$filter=appId eq '${application.appId}'&$select=id`);
    expectOk(principals, 'het opvragen van de app-identiteit');
    let principal = principals.body.value?.[0];
    if (!principal) {
      const createdPrincipal = await graph(token, 'POST', '/servicePrincipals', { appId: application.appId });
      expectOk(createdPrincipal, 'het aanmaken van de app-identiteit');
      principal = createdPrincipal.body;
    }
    const assignment = await graph(token, 'POST', `/servicePrincipals/${graphPrincipal.id}/appRoleAssignedTo`, { principalId: principal.id, resourceId: graphPrincipal.id, appRoleId: role.id });
    const already = assignment.status === 400 && /already exists|MultipleObjects/i.test(JSON.stringify(assignment.body));
    if (!already) expectOk(assignment, `het verlenen van de machtiging ${ROLE}`);
    const end = new Date(now());
    end.setMonth(end.getMonth() + SECRET_MONTHS);
    const password = await graph(token, 'POST', `/applications/${application.id}/addPassword`, {
      passwordCredential: { displayName: `Hardlopen ${new Date(now()).toISOString().slice(0, 10)}`, endDateTime: end.toISOString() },
    });
    expectOk(password, 'het aanmaken van het clientgeheim');
    if (!password.body.secretText) throw setupError('Microsoft gaf het clientgeheim niet terug.');
    return { tenantId: organization.id, clientId: application.appId, clientSecret: password.body.secretText, secretExpires: end.toISOString(), organization: String(organization.displayName || '').slice(0, 100) };
  }

  async function start({ mailbox }) {
    for (const [id, s] of sessions) if (s.expiresAt <= now()) sessions.delete(id);
    const { status, body } = await call(`${LOGIN}/devicecode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, scope: SCOPES }).toString(),
    });
    if (status !== 200 || !body.device_code || !body.user_code) throw setupError(status === 200 ? `Microsoft gaf geen inlogcode. ${MANUAL_HINT}` : loginProblem(body));
    const id = crypto.randomBytes(16).toString('hex');
    const interval = Math.max(5, Number(body.interval) || 5);
    const expiresAt = now() + Math.min(SESSION_MS, (Number(body.expires_in) || 900) * 1000);
    sessions.set(id, { deviceCode: body.device_code, interval, nextPoll: 0, expiresAt, mailbox });
    const uri = String(body.verification_uri || '');
    return { id, userCode: String(body.user_code), verificationUri: /^https:\/\//.test(uri) ? uri : 'https://microsoft.com/devicelogin', expiresIn: Math.round((expiresAt - now()) / 1000), interval };
  }

  // Een tweede poll tijdens het inrichten wacht op dezelfde uitkomst.
  function provisionFor(session) {
    if (!session.provisioning) {
      session.provisioning = provision(session.token)
        .then((result) => {
          session.result = { ...result, mailbox: session.mailbox };
          session.token = null;
          return { status: 'done', result: session.result };
        })
        .finally(() => {
          session.provisioning = null;
        });
    }
    return session.provisioning;
  }

  async function poll(id) {
    const session = sessions.get(id);
    if (!session) return { status: 'expired', message: 'De inlogsessie bestaat niet meer. Start opnieuw.' };
    if (session.expiresAt <= now()) {
      sessions.delete(id);
      return { status: 'expired', message: 'De code is verlopen. Start opnieuw.' };
    }
    if (session.result) return { status: 'done', result: session.result };
    if (session.token) return provisionFor(session);
    if (session.nextPoll > now()) return { status: 'pending' };
    session.nextPoll = now() + session.interval * 1000;
    const { status, body } = await call(`${LOGIN}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: clientId, device_code: session.deviceCode }).toString(),
    });
    if (status !== 200) {
      const code = String(body?.error || '');
      if (code === 'authorization_pending') return { status: 'pending' };
      if (code === 'slow_down') {
        session.interval += 5;
        session.nextPoll = now() + session.interval * 1000;
        return { status: 'pending' };
      }
      sessions.delete(id);
      if (code === 'expired_token') return { status: 'expired', message: 'De code is verlopen. Start opnieuw.' };
      if (code === 'authorization_declined' && !/AADSTS/.test(String(body.error_description || ''))) return { status: 'denied', message: `De inlog is geweigerd. ${MANUAL_HINT}` };
      return { status: 'denied', message: loginProblem(body) };
    }
    session.token = body.access_token;
    session.expiresAt = now() + SESSION_MS;
    return provisionFor(session);
  }

  const cancel = (id) => sessions.delete(id);

  return { start, poll, cancel, provision };
}

module.exports = { createGraphSetup, loginProblem, APP_NAME, APP_TAG, ROLE, DEFAULT_SETUP_CLIENT };
