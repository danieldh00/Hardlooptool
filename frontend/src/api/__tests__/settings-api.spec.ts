import { describe, expect, it } from 'vitest'

import { fakeApi } from '@/__tests__/fake-api'
import * as access from '@/api/access'
import { importActivities } from '@/api/activities'
import * as agenda from '@/api/agenda'
import * as push from '@/api/push'
import * as strava from '@/api/strava'


describe('strava', () => {
  const client = fakeApi({
    'POST /api/strava/config': [200, {}],
    'POST /api/strava/config/remove': [200, {}],
    'POST /api/strava/disconnect': [200, {}],
    'POST /api/strava/sync': [200, { imported: 2 }],
    'POST /api/strava/webhook/enable': [200, {}],
    'POST /api/strava/webhook/disable': [200, {}],
  })
  it('calls every endpoint', async () => {
    await strava.saveStravaConfig('1', 'x', client)
    await strava.removeStravaConfig(client)
    await strava.disconnectStrava(client)
    await strava.syncStrava(client)
    await strava.setStravaWebhook(true, client)
    await strava.setStravaWebhook(false, client)
    expect(strava.STRAVA_CONNECT_URL).toBe('/api/strava/connect')
  })
})

describe('push', () => {
  const client = fakeApi({
    'GET /api/push/config': [200, { publicKey: 'k', devices: 1, prefs: { trainingDay: true } }],
    'POST /api/push/prefs': [200, {}],
    'POST /api/push/subscribe': [200, {}],
    'POST /api/push/unsubscribe': [200, {}],
    'POST /api/push/test': [200, { sent: 1 }],
  })
  it('reads config with defaults and posts changes', async () => {
    const config = await push.fetchPushConfig(client)
    expect(config.prefs.dayTime).toBe('08:00')
    expect(config.prefs.trainingDay).toBe(true)
    await push.savePushPrefs({ load: true }, client)
    await push.subscribePush({ endpoint: 'e' }, client)
    await push.unsubscribePush('e', client)
    expect((await push.testPush(client)).sent).toBe(1)
  })
})

describe('agenda', () => {
  const client = fakeApi({
    'GET /api/agenda/status': [200, { configured: true, mailbox: 'a@b.test', events: 3 }],
    'POST /api/agenda/config': [200, { calendar: 'Gezamenlijk' }],
    'POST /api/agenda/sync': [200, { created: 1 }],
    'POST /api/agenda/disconnect': [200, {}],
    'POST /api/agenda/setup': [200, { id: 's1', verificationUri: 'https://x.test', userCode: 'ABC', expiresIn: 60, interval: 1 }],
    'POST /api/agenda/setup/s1/poll': [200, { status: 'pending' }],
    'POST /api/agenda/setup/s1/cancel': [200, {}],
    'GET /api/calendar/info': [200, { path: 'api/calendar/t.ics' }],
  })
  it('covers status, config, sync, setup and calendar path', async () => {
    expect((await agenda.fetchAgendaStatus(client)).events).toBe(3)
    expect((await agenda.saveAgendaConfig({ tenantId: 't', clientId: 'c', clientSecret: 's', mailbox: 'm' }, client)).calendar).toBe('Gezamenlijk')
    expect((await agenda.syncAgenda(client)).created).toBe(1)
    await agenda.disconnectAgenda(client)
    const setup = await agenda.startAgendaSetup('a@b.test', client)
    expect(setup.userCode).toBe('ABC')
    expect((await agenda.pollAgendaSetup('s1', client)).status).toBe('pending')
    await agenda.cancelAgendaSetup('s1', client)
    expect(await agenda.fetchCalendarPath(client)).toBe('api/calendar/t.ics')
  })
})

describe('activities import', () => {
  it('posts the batch', async () => {
    const client = fakeApi({ 'POST /api/activities/import': [200, { imported: 2, skipped: 1 }] })
    expect(await importActivities([{}, {}, {}], client)).toEqual({ imported: 2, skipped: 1 })
  })
})

describe('access', () => {
  const token = { id: 't1', name: 'Dashboard', scope: 'read', hint: 'hlt_ab' }
  const client = fakeApi({
    'GET /api/access/status': [200, { passwordSet: true, unlocked: true, unlockedUntil: 5 }],
    'GET /api/access/tokens': [200, { items: [token] }],
    'GET /api/access/audit': [200, { items: [{ action: 'login', ts: 1 }] }],
    'GET /api/access/overview': [200, { enabled: true, appVersion: '1', contractVersion: '1.8.0', activeTokens: 1, collections: [{ name: 'trainings', count: 3 }] }],
    'POST /api/access/password': [200, { revoked: 2 }],
    'POST /api/access/unlock': [200, {}],
    'POST /api/access/lock': [200, {}],
    'POST /api/access/tokens': [200, { token: 'hlt_secret', item: token }],
    'POST /api/access/tokens/t1/rotate': [200, { token: 'hlt_new', item: token }],
    'POST /api/access/tokens/t1/revoke': [200, {}],
  })
  it('reads status, tokens, audit and overview', async () => {
    expect((await access.fetchAccessStatus(client)).unlocked).toBe(true)
    expect((await access.fetchTokens(client)).env).toEqual([])
    expect((await access.fetchAudit(client)).items).toHaveLength(1)
    expect((await access.fetchOverview(client)).envTokens).toEqual([])
  })
  it('manages the password and the lock', async () => {
    await access.setPassword({ accessCode: 'a', newPassword: 'b' }, client)
    await access.changePassword({ password: 'a', newPassword: 'b' }, client)
    expect((await access.resetPassword({ accessCode: 'a', newPassword: 'b' }, client)).revoked).toBe(2)
    await access.unlockAccess('p', client)
    await access.lockAccess(client)
  })
  it('creates, rotates and revokes tokens', async () => {
    expect((await access.createToken({ name: 'n', scope: 'read', password: 'p' }, client)).token).toBe('hlt_secret')
    expect((await access.rotateToken('t1', 'p', client)).token).toBe('hlt_new')
    await access.revokeToken('t1', 'p', client)
  })
})

describe('probeAdminApi', () => {
  const answer = (status: number, body?: unknown, type: ResponseType = 'basic'): typeof fetch => () => {
    const response = new Response(body === undefined ? null : JSON.stringify(body), { status })
    Object.defineProperty(response, 'type', { value: type })
    return Promise.resolve(response)
  }
  it('maps the status codes', async () => {
    expect((await access.probeAdminApi(undefined, answer(401))).state).toBe('ok')
    expect((await access.probeAdminApi(undefined, answer(404))).state).toBe('off')
    expect((await access.probeAdminApi(undefined, answer(403))).state).toBe('access')
    expect((await access.probeAdminApi(undefined, answer(0 + 200, {}, 'opaqueredirect'))).state).toBe('access')
    expect((await access.probeAdminApi(undefined, answer(500))).state).toBe('warn')
  })
  it('reads the meta with a token and survives a network failure', async () => {
    const ok = await access.probeAdminApi('hlt_x', answer(200, { contractVersion: '1.8.0', collections: [1, 2] }))
    expect(ok.meta?.collections).toHaveLength(2)
    expect((await access.probeAdminApi(undefined, () => Promise.reject(new Error('net')))).status).toBeNull()
  })
})
