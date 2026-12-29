import { describe, expect, it } from 'vitest'

import { readTypedTime } from '../typed-time'

describe('readTypedTime', () => {
  it.each([
    ['27:30', 1650], ['2730', 1650], ['27,30', 1650], ['27.30', 1650], [' 930 ', 570], ['1:05:00', 3900], ['10500', 3900], ['1,05,00', 3900],
    ['123456', 45_296], ['90:00', 5400], ['9000', 5400], ['0:45', 45],
  ])('reads %s', (text, seconds) => {
    expect(readTypedTime(text)).toBe(seconds)
  })

  it.each(['', '5', '45', 'abc', '27:3', '27:60', '2760', '1:60:00', '1234567', '1:2:3:4', '-27:30', '27:', ':30'])('refuses "%s"', (text) => {
    expect(readTypedTime(text)).toBeNaN()
  })
})
