import { z } from 'zod'

import { api, type ApiClient } from './http'

/** Appointments of the shared calendar for one week (`configured` is false until the calendar is linked). */
const agendaSchema = z.object({
  configured: z.boolean(),
  events: z
    .array(
      z.object({
        day: z.string(),
        endDay: z.string().optional(),
        allDay: z.boolean().optional(),
        start: z.string().optional(),
        end: z.string().optional(),
        subject: z.string().optional(),
        ours: z.boolean().optional(),
        free: z.boolean().optional(),
      }),
    )
    .default([]),
})

export type AgendaWeek = z.infer<typeof agendaSchema>

export function fetchAgendaWeek(start: string, client: ApiClient = api): Promise<AgendaWeek> {
  return client.request(`/api/agenda/week?start=${encodeURIComponent(start)}`, { schema: agendaSchema })
}

/** Microsoft 365 link (`/api/agenda/*`) and the calendar feed link (`/api/calendar/info`). */
const statusSchema = z.object({
  configured: z.boolean(),
  source: z.string().nullable().optional(),
  mailbox: z.string().nullable().optional(),
  events: z.number().default(0),
  lastSync: z.number().nullable().optional(),
  secretExpires: z.string().nullable().optional(),
  lastError: z.object({ at: z.number(), message: z.string() }).nullable().optional(),
})
export type AgendaStatus = z.infer<typeof statusSchema>

const configSchema = z.object({ calendar: z.string().nullish() }).loose()
const syncSchema = z.object({ created: z.number().optional(), updated: z.number().optional(), deleted: z.number().optional() }).loose()
const setupSchema = z.object({ id: z.string(), verificationUri: z.string(), userCode: z.string(), expiresIn: z.number(), interval: z.number() })
const pollSchema = z.object({ status: z.enum(['pending', 'done', 'error']), organization: z.string().nullish(), message: z.string().nullish() }).loose()
const okSchema = z.object({}).loose()
const infoSchema = z.object({ path: z.string() })

export type AgendaSetup = z.infer<typeof setupSchema>
export type AgendaPoll = z.infer<typeof pollSchema>

export const fetchAgendaStatus = (client: ApiClient = api): Promise<AgendaStatus> => client.request('/api/agenda/status', { schema: statusSchema })

export const saveAgendaConfig = (config: { tenantId: string; clientId: string; clientSecret: string; mailbox: string }, client: ApiClient = api) =>
  client.request('/api/agenda/config', { method: 'POST', body: config, schema: configSchema })

export const syncAgenda = (client: ApiClient = api) => client.request('/api/agenda/sync', { method: 'POST', schema: syncSchema })

export const disconnectAgenda = (client: ApiClient = api): Promise<unknown> => client.request('/api/agenda/disconnect', { method: 'POST', schema: okSchema })

export const startAgendaSetup = (mailbox: string, client: ApiClient = api): Promise<AgendaSetup> =>
  client.request('/api/agenda/setup', { method: 'POST', body: { mailbox }, schema: setupSchema })

export const pollAgendaSetup = (id: string, client: ApiClient = api): Promise<AgendaPoll> =>
  client.request(`/api/agenda/setup/${encodeURIComponent(id)}/poll`, { method: 'POST', schema: pollSchema })

export const cancelAgendaSetup = (id: string, client: ApiClient = api): Promise<unknown> =>
  client.request(`/api/agenda/setup/${encodeURIComponent(id)}/cancel`, { method: 'POST', schema: okSchema })

/** Path of the secret calendar feed (`.ics`), relative to the app. */
export const fetchCalendarPath = async (client: ApiClient = api): Promise<string> => (await client.request('/api/calendar/info', { schema: infoSchema })).path
