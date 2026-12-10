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
