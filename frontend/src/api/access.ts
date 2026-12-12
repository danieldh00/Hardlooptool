import { z } from 'zod/mini'

import { api, type ApiClient } from './http'

/** API access for the dashboard (`/api/access/*`): password, unlocking, tokens, audit log and overview. */
const statusSchema = z.object({ passwordSet: z.boolean(), unlocked: z.boolean(), unlockedUntil: z.nullish(z.number()) })
const tokenSchema = z.object({
  id: z.string(),
  name: z.string(),
  scope: z.string(),
  hint: z.string(),
  createdAt: z.nullish(z.number()),
  lastUsedAt: z.nullish(z.number()),
  lastSyncAt: z.nullish(z.number()),
  revokedAt: z.nullish(z.number()),
  rotatedTo: z.nullish(z.string()),
})
const tokensSchema = z.object({ items: z.array(tokenSchema), env: z._default(z.array(z.object({ scope: z.string() })), []) })
const auditSchema = z.object({
  items: z.array(z.object({ ts: z.nullish(z.number()), action: z.string(), target: z.nullish(z.string()), status: z.nullish(z.union([z.string(), z.number()])), actor: z.nullish(z.string()) })),
})
const createdSchema = z.object({ token: z.string(), item: tokenSchema })
const overviewSchema = z.object({
  enabled: z.boolean(),
  appVersion: z.string(),
  contractVersion: z.string(),
  lastSyncAt: z.nullish(z.number()),
  lastUsedAt: z.nullish(z.number()),
  activeTokens: z.number(),
  envTokens: z._default(z.array(z.unknown()), []),
  collections: z.array(
    z.object({ name: z.string(), label: z.nullish(z.string()), count: z.union([z.number(), z.string()]), creatable: z.optional(z.boolean()), writable: z.optional(z.boolean()), deletable: z.optional(z.boolean()) }),
  ),
})
const resetSchema = z.looseObject({ revoked: z.optional(z.number()) })
const okSchema = z.looseObject({})
const metaSchema = z.looseObject({ contractVersion: z.string(), collections: z.array(z.unknown()) })

export type AccessStatus = z.infer<typeof statusSchema>
export type AccessToken = z.infer<typeof tokenSchema>
export type AccessTokens = z.infer<typeof tokensSchema>
export type AccessAudit = z.infer<typeof auditSchema>
export type CreatedToken = z.infer<typeof createdSchema>
export type AccessOverview = z.infer<typeof overviewSchema>

export const fetchAccessStatus = (client: ApiClient = api): Promise<AccessStatus> => client.request('/api/access/status', { schema: statusSchema })
export const fetchTokens = (client: ApiClient = api): Promise<AccessTokens> => client.request('/api/access/tokens', { schema: tokensSchema })
export const fetchAudit = (client: ApiClient = api): Promise<AccessAudit> => client.request('/api/access/audit', { schema: auditSchema })
export const fetchOverview = (client: ApiClient = api): Promise<AccessOverview> => client.request('/api/access/overview', { schema: overviewSchema })

export const setPassword = (body: { accessCode: string; newPassword: string }, client: ApiClient = api): Promise<unknown> =>
  client.request('/api/access/password', { method: 'POST', body, schema: okSchema })
export const changePassword = (body: { password: string; newPassword: string }, client: ApiClient = api): Promise<unknown> =>
  client.request('/api/access/password', { method: 'POST', body, schema: okSchema })
export const resetPassword = (body: { accessCode: string; newPassword: string }, client: ApiClient = api): Promise<{ revoked?: number }> =>
  client.request('/api/access/password', { method: 'POST', body: { reset: true, ...body }, schema: resetSchema })
export const unlockAccess = (password: string, client: ApiClient = api): Promise<unknown> => client.request('/api/access/unlock', { method: 'POST', body: { password }, schema: okSchema })
export const lockAccess = (client: ApiClient = api): Promise<unknown> => client.request('/api/access/lock', { method: 'POST', schema: okSchema })

export const createToken = (body: { name: string; scope: string; password: string }, client: ApiClient = api): Promise<CreatedToken> =>
  client.request('/api/access/tokens', { method: 'POST', body, schema: createdSchema })
export const rotateToken = (id: string, password: string, client: ApiClient = api): Promise<CreatedToken> =>
  client.request(`/api/access/tokens/${encodeURIComponent(id)}/rotate`, { method: 'POST', body: { password }, schema: createdSchema })
export const revokeToken = (id: string, password: string, client: ApiClient = api): Promise<unknown> =>
  client.request(`/api/access/tokens/${encodeURIComponent(id)}/revoke`, { method: 'POST', body: { password }, schema: okSchema })

export type Reachability = { state: 'ok' | 'off' | 'access' | 'warn'; text: string }

/**
 * Reachability of the admin API as an outsider without a token sees it: 401 = running and asking for a token,
 * 404 = off, a redirect or network failure = Cloudflare Access in front. This is the only place that needs a raw
 * `fetch`: the shared client would attach the session cookie and follow redirects.
 */
export async function probeAdminApi(token?: string, fetcher: typeof fetch = fetch): Promise<Reachability & { status: number | null; meta?: z.infer<typeof metaSchema> }> {
  try {
    const res = await fetcher('/api/admin/v1/meta', { credentials: 'omit', cache: 'no-store', redirect: 'manual', ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}) })
    if (res.type === 'opaqueredirect' || res.status === 302 || res.status === 403) return { state: 'access', status: res.status, text: 'Afgeschermd door Cloudflare Access (verwacht als je /api/admin/* met een service token beveiligt).' }
    if (res.status === 401) return { state: 'ok', status: 401, text: 'Bereikbaar: de API vraagt om een token (401 zonder token, zoals bedoeld).' }
    if (res.status === 404) return { state: 'off', status: 404, text: 'Uit: er is nog geen actief token (404).' }
    if (res.status === 200) {
      const parsed = metaSchema.safeParse(await res.json())
      return { state: 'ok', status: 200, text: 'Token werkt.', ...(parsed.success ? { meta: parsed.data } : {}) }
    }
    return { state: 'warn', status: res.status, text: `Onverwacht antwoord: HTTP ${String(res.status)}.` }
  } catch {
    return { state: 'access', status: null, text: 'Geen direct antwoord: waarschijnlijk Cloudflare Access of geen verbinding.' }
  }
}
