import { z } from 'zod/mini'

import { api, type ApiClient } from './http'

/** Thinned GPS lines of all trainings (`/api/tracks`) and the user's own segments (`/api/segments`). */
const tracksSchema = z.object({
  tracks: z.array(z.object({ id: z.string(), points: z.string() })),
  next: z.number(),
  more: z.boolean(),
})
const segmentSchema = z.object({ id: z.string(), name: z.string(), sport: z.string(), distance: z.number(), points: z.string() })
const segmentsSchema = z.object({ segments: z.array(segmentSchema) })

export type SegmentRecord = z.infer<typeof segmentSchema>

export function fetchTracks(after: number, client: ApiClient = api): Promise<z.infer<typeof tracksSchema>> {
  return client.request(`/api/tracks?after=${String(after)}`, { schema: tracksSchema })
}
export async function fetchSegments(client: ApiClient = api): Promise<SegmentRecord[]> {
  return (await client.request('/api/segments', { schema: segmentsSchema })).segments
}
export async function addSegment(segment: Omit<SegmentRecord, 'id'>, client: ApiClient = api): Promise<SegmentRecord[]> {
  return (await client.request('/api/segments', { method: 'POST', body: segment, schema: segmentsSchema })).segments
}
export async function removeSegment(id: string, client: ApiClient = api): Promise<SegmentRecord[]> {
  return (await client.request(`/api/segments/${encodeURIComponent(id)}`, { method: 'DELETE', schema: segmentsSchema })).segments
}
