import { describe, expect, it } from 'vitest'

import { fakeApi } from '@/__tests__/fake-api'

import { fetchAgendaWeek, pollAgendaSetup } from '../agenda'

describe('shared calendar', () => {
  it('accepts an appointment that takes the whole day', async () => {
    const event = { day: '2026-12-28', endDay: '2026-12-29', start: null, end: null, subject: 'Verjaardag', allDay: true, free: true, ours: false }
    const client = fakeApi({ 'GET /api/agenda/week?start=2026-12-28': [200, { configured: true, events: [event] }] })
    expect((await fetchAgendaWeek('2026-12-28', client)).events).toEqual([event])
  })

  it.each(['pending', 'denied', 'expired'])('knows the answer %s while waiting for the sign-in', async (status) => {
    const client = fakeApi({ 'POST /api/agenda/setup/x/poll': [200, { status, message: 'Uitleg' }] })
    expect(await pollAgendaSetup('x', client)).toEqual({ status, message: 'Uitleg' })
  })
})
