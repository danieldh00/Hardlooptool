import { createRequire } from 'node:module'
import { inflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import type { Activity, HistoryRecord } from '../../types'
import type { TrainingRecord } from '../../workout'
import { buildExportSheets } from '../sheets'
import { crc32, writeXlsx } from '../xlsx'

/* eslint-disable @typescript-eslint/no-explicit-any */
const load = createRequire(import.meta.url)
const legacy: any = load('../../../../../hardlopen/backend/src/exportXlsx.js')

const T = Date.UTC(2026, 11, 10, 9, 30)
const day = 86400000
const meta = { updatedAt: 1 }
const trainings = [
  { ...meta, id: 'tr1', name: 'Rustige duurloop', items: [{ type: 'step', kind: 'warmup', duration: 300 }, { type: 'repeat', times: 4, steps: [{ type: 'step', kind: 'fast', duration: 60, distance: 200 }, { type: 'step', kind: 'easy', duration: 60 }] }], plannedDates: ['2026-12-08', '2026-12-14'] },
  { ...meta, id: 'tr2', name: 'Verwijderd', items: [], deleted: true },
] as unknown as TrainingRecord[]
const history = [
  { ...meta, id: 'h1', trainingId: 'tr1', name: 'Rustige duurloop', startedAt: T - 2 * day, elapsed: 1800, planned: 1800, completed: true, rpe: 6, painArea: 'knee', painLevel: 3, note: 'Prima & zonnig <ok>', distance: 5200, avgHr: 150 },
  { ...meta, id: 'h2', trainingId: null, name: 'Los loopje', startedAt: T - 9 * day, elapsed: 3000, planned: 3000, completed: false, distance: 8000, avgHr: 148 },
  { ...meta, id: 'h3', trainingId: null, name: 'Weg', startedAt: T - 5 * day, elapsed: 60, planned: 60, completed: true, deleted: true },
] as unknown as HistoryRecord[]
const activities = [{ ...meta, id: 'strava-1', name: 'Ochtendloop', startedAt: T - 20 * day, distance: 10000, movingTime: 3300, elapsedTime: 3400, elevation: 20, avgHr: 152, maxHr: 175, source: 'strava' }] as unknown as Activity[]
const profile = { ...meta, id: 'athlete', maxHr: 190, restHr: 55, raceDistance: 5000, raceTime: 1500 }
const today = '2026-12-10'

/** jsdom's Blob has no arrayBuffer(); FileReader works everywhere. */
const readBlob = (blob: Blob): Promise<ArrayBuffer> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      resolve(reader.result as ArrayBuffer)
    }
    reader.onerror = () => {
      reject(new Error('read failed'))
    }
    reader.readAsArrayBuffer(blob)
  })

describe('excel export', () => {
  it('has the same sheets, columns and rows as the export of the previous app, plus the sport in the history and the sport and source of an activity', () => {
    const snapshot = { trainings, history, activities, profile: [profile] }
    const old = legacy.buildExportSheets(snapshot, { timeZone: 'Europe/Amsterdam', today })
    const next = buildExportSheets({ trainings, history, activities, profile, timeZone: 'Europe/Amsterdam', today })
    expect(next.map((s) => s.name)).toEqual(old.map((s: { name: string }) => (s.name === 'Strava' ? 'Activiteiten' : s.name)))
    const [first, ...others] = next.map((sheet) => {
      if (sheet.name !== 'Activiteiten') return sheet
      expect(sheet.columns.slice(-2).map((column) => column.header)).toEqual(['Sport', 'Bron'])
      return { ...sheet, name: 'Strava', columns: sheet.columns.slice(0, -2), rows: sheet.rows.map((row) => row.slice(0, -2)) }
    })
    expect(first?.columns.slice(-1)[0]?.header).toBe('Sport')
    expect(first?.rows.every((row) => row[row.length - 1] === 'Hardlopen')).toBe(true)
    expect([{ ...first, columns: first?.columns.slice(0, -1), rows: first?.rows.map((row) => row.slice(0, -1)) }, ...others]).toEqual(old)
    expect(next.length).toBeGreaterThanOrEqual(5)
  })

  it('writes a valid zip with every sheet', async () => {
    const sheets = buildExportSheets({ trainings, history, activities, profile, today })
    const bytes = new Uint8Array(await readBlob(await writeXlsx(sheets)))
    const view = new DataView(bytes.buffer)
    expect(view.getUint32(0, true)).toBe(0x04034b50)

    // Walk the local headers and inflate each entry; the CRC must match.
    const files = new Map<string, string>()
    let pos = 0
    while (view.getUint32(pos, true) === 0x04034b50) {
      const crc = view.getUint32(pos + 14, true)
      const size = view.getUint32(pos + 18, true)
      const nameLength = view.getUint16(pos + 26, true)
      const name = new TextDecoder().decode(bytes.subarray(pos + 30, pos + 30 + nameLength))
      const start = pos + 30 + nameLength
      const data = new Uint8Array(inflateRawSync(bytes.subarray(start, start + size)))
      expect(crc32(data)).toBe(crc)
      files.set(name, new TextDecoder().decode(data))
      pos = start + size
    }
    expect([...files.keys()]).toContain('xl/workbook.xml')
    expect(files.get('xl/workbook.xml')).toContain('name="Geschiedenis"')
    expect(files.get('xl/worksheets/sheet1.xml')).toContain('Prima &amp; zonnig &lt;ok&gt;')
    expect(files.get('xl/worksheets/sheet1.xml')).not.toContain('Weg')
  })
})
