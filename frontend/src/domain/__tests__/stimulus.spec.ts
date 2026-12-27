import { describe, expect, it } from 'vitest'

import { stimulusAdvice, stimulusOf, stimulusTitle } from '../stimulus'

/** A sample every five seconds; `parts` are [minutes, bpm]. */
function streams(...parts: [number, number | null][]) {
  const hr = [parts[0]?.[1] ?? null, ...parts.flatMap(([minutes, bpm]) => Array.from({ length: minutes * 12 }, () => bpm))]
  const t = hr.map((_, index) => index * 5)
  return { t, d: t, hr }
}

describe('stimulusOf', () => {
  it('counts 30 minutes moderate, 20 minutes vigorous or a mix as good', () => {
    expect(stimulusOf(streams([30, 130]), 200)?.level).toBe('good')
    expect(stimulusOf(streams([29, 130]), 200)?.level).toBe('light')
    expect(stimulusOf(streams([20, 160]), 200)?.level).toBe('good')
    expect(stimulusOf(streams([15, 130], [10, 160]), 200)).toEqual({ level: 'good', easy: 0, moderate: 900, vigorous: 600 })
  })
  it('measures against the own maximum, so the same heart rate can mean something else', () => {
    expect(stimulusOf(streams([30, 125]), 200)?.level).toBe('light')
    expect(stimulusOf(streams([30, 125]), 160)?.level).toBe('good')
  })
  it('calls long above 90% hard', () => {
    expect(stimulusOf(streams([10, 130], [20, 185]), 200)?.level).toBe('good')
    expect(stimulusOf(streams([10, 130], [21, 185]), 200)?.level).toBe('hard')
  })
  it('gives no answer without a maximum or with too little measured', () => {
    expect(stimulusOf(streams([30, 150]), null)).toBeNull()
    expect(stimulusOf({ t: [0, 60], d: [0, 100] }, 190)).toBeNull()
    expect(stimulusOf(streams([15, 150], [15, null]), 190)).toBeNull()
  })
})

describe('the words', () => {
  it('answers for both in one sentence', () => {
    expect(stimulusTitle([{ name: 'Jij', level: 'good' }, { name: 'Partner', level: 'good' }])).toBe('Jullie kregen allebei een goede prikkel')
    expect(stimulusTitle([{ name: 'De ander', level: 'light' }, { name: 'Jij', level: 'good' }])).toBe('De ander kreeg een lichte prikkel, jij een goede prikkel')
  })
  it('only advises when something can be better', () => {
    expect(stimulusAdvice('good', true)).toBeNull()
    expect(stimulusAdvice('hard', true)).toContain('rustiger')
  })
})
