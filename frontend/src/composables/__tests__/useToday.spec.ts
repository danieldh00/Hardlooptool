import { beforeEach, describe, expect, it } from 'vitest'

import { choicesFor, resultOfToday, sportOfToday } from '../useToday'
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

  describe('after the training of today', () => {
    const steps = [{ type: 'step', kind: 'run', duration: 1800, label: 'Lopen' }] as const
    const plan = (name: string) => Store.trainings.put({ name, items: [...steps], plannedDates: [isoDay()] })
    const ran = (trainingId: string | null, elapsed = 1800) => Store.history.put({ name: 'Gelopen', trainingId, startedAt: Date.now(), elapsed, planned: 1800, completed: true })

    it('shows it as the result, also when it was linked to another training', () => {
      const planned = plan('6 × 400 m')
      expect(resultOfToday('run')).toBeNull()
      const run = ran('preset-sp5k2-w1-t2')
      expect(resultOfToday('run')?.id).toBe(run.id)
      expect(resultOfToday('ride')).toBeNull()
      expect(choicesFor('run').map((choice) => choice.ref)).not.toContain(planned.id)
    })

    it('keeps offering a second training of the day and one after a false start', () => {
      const [first, second] = [plan('Ochtend'), plan('Avond')]
      ran(null, 90)
      expect(resultOfToday('run')).toBeNull()
      ran(first.id)
      expect(resultOfToday('run')).toBeNull()
      expect(choicesFor('run')[0]?.ref).toBe(second.id)
      ran(second.id)
      expect(resultOfToday('run')).not.toBeNull()
    })
  })
})
