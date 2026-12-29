import { z } from 'zod/mini'

import { api, type ApiClient } from './http'

/** Appointments of the shared calendar for one week (`configured` is false until the calendar is linked). */
const agendaSchema = z.object({
  configured: z.boolean(),
  events: z._default(
    z.array(
      z.object({
        day: z.string(),
        endDay: z.optional(z.string()),
        allDay: z.optional(z.boolean()),
        // No time (null) for an appointment that takes the whole day.
        start: z.nullish(z.string()),
        end: z.nullish(z.string()),
        subject: z.optional(z.string()),
        ours: z.optional(z.boolean()),
        free: z.optional(z.boolean()),
      }),
    ),
    [],
  ),
})

export type AgendaWeek = z.infer<typeof agendaSchema>

export function fetchAgendaWeek(start: string, client: ApiClient = api): Promise<AgendaWeek> {
  return client.request(`/api/agenda/week?start=${encodeURIComponent(start)}`, { schema: agendaSchema })
}

/** Microsoft 365 link (`/api/agenda/*`) and the calendar feed link (`/api/calendar/info`). */
const statusSchema = z.object({
  configured: z.boolean(),
  source: z.optional(z.nullable(z.string())),
  mailbox: z.optional(z.nullable(z.string())),
  events: z._default(z.number(), 0),
  lastSync: z.optional(z.nullable(z.number())),
  secretExpires: z.optional(z.nullable(z.string())),
  lastError: z.optional(z.nullable(z.object({ at: z.number(), message: z.string() }))),
})
export type AgendaStatus = z.infer<typeof statusSchema>

const configSchema = z.looseObject({ calendar: z.nullish(z.string()) })
const syncSchema = z.looseObject({ created: z.optional(z.number()), updated: z.optional(z.number()), deleted: z.optional(z.number()) })
const setupSchema = z.object({ id: z.string(), verificationUri: z.string(), userCode: z.string(), expiresIn: z.number(), interval: z.number() })
const pollSchema = z.looseObject({ status: z.enum(['pending', 'done', 'denied', 'expired']), organization: z.nullish(z.string()), message: z.nullish(z.string()) })
const disconnectSchema = z.looseObject({ left: z.optional(z.number()) })
const okSchema = z.looseObject({})
const infoSchema = z.object({ path: z.string() })

export type AgendaSetup = z.infer<typeof setupSchema>
export type AgendaPoll = z.infer<typeof pollSchema>

export const fetchAgendaStatus = (client: ApiClient = api): Promise<AgendaStatus> => client.request('/api/agenda/status', { schema: statusSchema })

export const saveAgendaConfig = (config: { tenantId: string; clientId: string; clientSecret: string; mailbox: string }, client: ApiClient = api) =>
  client.request('/api/agenda/config', { method: 'POST', body: config, schema: configSchema })

export const syncAgenda = (client: ApiClient = api) => client.request('/api/agenda/sync', { method: 'POST', schema: syncSchema })

/** `left`: appointments that could not be removed and are still in the calendar. */
export const disconnectAgenda = (client: ApiClient = api): Promise<{ left?: number | undefined }> => client.request('/api/agenda/disconnect', { method: 'POST', schema: disconnectSchema })

export const startAgendaSetup = (mailbox: string, client: ApiClient = api): Promise<AgendaSetup> =>
  client.request('/api/agenda/setup', { method: 'POST', body: { mailbox }, schema: setupSchema })

export const pollAgendaSetup = (id: string, client: ApiClient = api): Promise<AgendaPoll> =>
  client.request(`/api/agenda/setup/${encodeURIComponent(id)}/poll`, { method: 'POST', schema: pollSchema })

export const cancelAgendaSetup = (id: string, client: ApiClient = api): Promise<unknown> =>
  client.request(`/api/agenda/setup/${encodeURIComponent(id)}/cancel`, { method: 'POST', schema: okSchema })

/** Path of the secret calendar feed (`.ics`), relative to the app. */
export const fetchCalendarPath = async (client: ApiClient = api): Promise<string> => (await client.request('/api/calendar/info', { schema: infoSchema })).path
