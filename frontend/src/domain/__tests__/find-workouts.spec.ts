import { describe, expect, it } from 'vitest'

import { findWorkouts } from '../find-workouts'
import type { Run } from '../types'

const run = (name: string, date: string, extra: Partial<Run> = {}): Run => ({ id: name, name, sport: 'run', startedAt: Date.parse(date), elapsed: 3600, distance: 10_020, completed: true, ...extra })
const runs = [run('Avondloop', '2026-12-10T18:00:00Z'), run('Rit naar Fôret', '2024-06-02T10:00:00Z', { sport: 'ride', distance: 42_000, note: 'Wind tegen' })]
const names = (query: string): string[] => findWorkouts(runs, query).map((item) => item.name)

describe('findWorkouts', () => {
  it('returns everything without a query', () => {
    expect(names('  ')).toHaveLength(2)
  })

  it('finds by part of the name, note, sport and month, in any order and without accents', () => {
    expect(names('LOOP')).toEqual(['Avondloop'])
    expect(names('foret')).toEqual(['Rit naar Fôret'])
    expect(names('tegen juni')).toEqual(['Rit naar Fôret'])
    expect(names('fietsen')).toEqual(['Rit naar Fôret'])
    expect(names('december 2026')).toEqual(['Avondloop'])
    expect(names('december tegen')).toEqual([])
  })

  it('matches a number only from its start', () => {
    expect(names('10 km')).toEqual(['Avondloop'])
    expect(names('42')).toEqual(['Rit naar Fôret'])
    expect(names('26')).toEqual([])
  })
})
