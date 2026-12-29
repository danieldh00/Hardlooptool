import { describe, expect, it } from 'vitest'

import { chartSeries, pointAt } from '@/domain/analysis'
import type { Activity } from '@/domain/types'
import { effectText, formRows, loadRows } from '@/domain/watch-metrics'

const run: Activity = {
  id: 'garmin-1', updatedAt: 1, name: 'Duurloop', sport: 'Run', startedAt: 1, distance: 5000, movingTime: 1800, elapsedTime: 1800, avgCadence: 84,
  metrics: { trainingLoad: 143, aerobicEffect: 3.1, effectLabel: 'AEROBIC_BASE', power: 262, maxPower: 410, strideLength: 108, groundContact: 249, verticalOscillation: 9.1, verticalRatio: 8.4, batteryChange: -18 },
}

describe('watch metrics', () => {
  it('lists what was measured', () => {
    expect(formRows(run).map((row) => `${row.label} ${row.value}`)).toEqual(['Vermogen 262 W', 'Stappen per minuut 168', 'Paslengte 1,08 m', 'Voet op de grond 249 ms', 'Op en neer 9,1 cm'])
    expect(loadRows(run).map((row) => row.value)).toEqual(['143', '3,1', '-18'])
    expect(effectText(run)).toBe('Rustig: goed voor je basis.')
  })

  it('stays empty without a watch and for an unknown effect', () => {
    const bare: Activity = { ...run, metrics: undefined, avgCadence: null }
    expect([...formRows(bare), ...loadRows(bare)]).toEqual([])
    expect(effectText({ ...run, metrics: { effectLabel: 'NEW_ONE' } })).toBeNull()
  })

  it('smooths power and skips gaps', () => {
    const streams = { t: [0, 5, 10, 60], d: [0, 15, 30, 180], pw: [200, null, 300, null], cad: [80, 81, 82, 83] }
    expect(chartSeries(streams).map((point) => point.power)).toEqual([250, 250, 250, null])
    expect(pointAt(streams, 5)).toMatchObject({ power: 250, cadence: 81 })
  })
})
