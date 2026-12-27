import { describe, expect, it } from 'vitest'

import { headwear, moodOf, moodText, outfitFor, skyOf } from '../athlete-mood'
import type { Outside } from '../outside'

const outside = (patch: Partial<Outside> = {}): Outside => ({ temperature: 10, feels: 10, code: 0, wind: 5, snow: false, ...patch })
const fresh = (score: number): { score: number; title: string } => ({ score, title: '' })

describe('the mood of the athlete', () => {
  it('goes from a slow walk to a fast upright run', () => {
    const [worn, tired, rested] = [moodOf(fresh(10)), moodOf(fresh(35)), moodOf(fresh(85))]
    expect([worn.walk, tired.walk, rested.walk]).toEqual([true, false, false])
    expect(worn.slump).toBeGreaterThan(tired.slump)
    expect(tired.slump).toBeGreaterThan(rested.slump)
    expect(rested.effort).toBeGreaterThan(tired.effort)
    expect(rested.smile).toBeGreaterThan(worn.smile)
  })

  it('works without trainings and without a watch', () => {
    expect(moodOf(null)).toEqual({ walk: false, effort: 0.55, slump: 0, sleepy: 0, smile: 0 })
    expect(moodText(moodOf(null), null, null)).toBe('')
  })

  it('shows a short night in the eyes', () => {
    expect(moodOf(fresh(85), 4.5).sleepy).toBeGreaterThan(moodOf(fresh(85), 8).sleepy)
    expect(moodText(moodOf(fresh(85), 4.5), fresh(85), null, 4.5)).toBe('Je sliep maar 4:30 uur en dat zie je.')
  })
})

describe('clothes and sky', () => {
  it('wears a hat only in the frost', () => {
    expect(outfitFor(outside({ temperature: 0, feels: 0 }))).toEqual({ hat: true, gloves: true, sleeves: true, tights: true })
    expect(outfitFor(outside({ temperature: 4, feels: 3 }))).toMatchObject({ hat: false, gloves: true })
    expect(outfitFor(outside({ temperature: 20, feels: 20 }))).toEqual({ hat: false, gloves: false, sleeves: false, tights: false })
    expect(outfitFor(null).hat).toBe(false)
  })

  it('snows, rains or freezes over', () => {
    expect(skyOf(outside({ code: 75, temperature: -1, snow: true }))).toMatchObject({ falling: 'snow', heavy: 1, ground: 'snow', breath: true })
    expect(skyOf(outside({ code: 61 }))).toMatchObject({ falling: 'rain', ground: 'green', breath: false })
    expect(skyOf(outside({ code: 0, temperature: -3 }))).toMatchObject({ falling: null, cover: 0, ground: 'frost' })
  })

  it('keeps his cap on in every weather', () => {
    const frost = outside({ temperature: -4, feels: -8 })
    expect(headwear('m', outfitFor(frost))).toBe('cap')
    expect(headwear('m', outfitFor(outside({ feels: 25 })))).toBe('cap')
    expect(headwear('f', outfitFor(frost))).toBe('knit')
    expect(headwear('f', outfitFor(outside()))).toBeNull()
    expect(moodText(moodOf(null), null, frost, null, 'm')).toBe('Het voelt als min 8 graden: handschoenen en lange tight.')
  })

  it('tells what it feels like', () => {
    expect(moodText(moodOf(null), null, outside({ temperature: 1, feels: -1 }))).toBe('Het voelt als min 1 graad: muts en handschoenen.')
  })
})
