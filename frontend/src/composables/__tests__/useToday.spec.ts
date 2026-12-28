import { beforeEach, describe, expect, it } from 'vitest'

import { choicesFor, sportOfToday } from '../useToday'
import { isoDay } from '@/domain/app-data'
import { Store } from '@/domain/storage'

describe('what the start screen offers', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('offers running examples and the sessions of another sport', () => {
    expect(sportOfToday()).toBe('run')
    expect(choicesFor('run').length).toBeGreaterThan(1)
    expect(choicesFor('swim').map((choice) => choice.ref)).toEqual(['preset:swim-blokken-1', 'preset:swim-techniek-1'])
  })

  it('puts the training planned for today first and opens on its sport', () => {
    const saved = Store.trainings.put({ name: 'Mijn rit', sport: 'ride', items: [{ type: 'step', kind: 'run', duration: 600, label: 'Fietsen' }], plannedDates: [isoDay()] })
    expect(sportOfToday()).toBe('ride')
    expect(choicesFor('ride')[0]).toMatchObject({ ref: saved.id, label: 'Vandaag' })
    Store.history.put({ name: 'Mijn rit', sport: 'ride', trainingId: saved.id, startedAt: Date.now(), elapsed: 600, planned: 600, completed: true })
    expect(choicesFor('ride').map((choice) => choice.ref)).not.toContain(saved.id)
  })
})
