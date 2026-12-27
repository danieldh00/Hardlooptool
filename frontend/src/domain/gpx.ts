import type { Streams } from './analysis'
import { xml } from './routeplan'

/** GPX 1.1 of a recorded training: place, time, height and heart rate per point. Null without a route. */
export function workoutGpx(streams: Streams, startedAt: number, name: string): string | null {
  if (!streams.ll?.length) return null
  const points = streams.ll.map(([lat, lon], i) => {
    const [alt, hr] = [streams.alt?.[i], streams.hr?.[i]]
    const height = alt == null ? '' : `<ele>${alt.toFixed(1)}</ele>`
    const heart = hr ? `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${String(hr)}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>` : ''
    return `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}">${height}<time>${new Date(startedAt + (streams.t[i] ?? 0) * 1000).toISOString()}</time>${heart}</trkpt>`
  })
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Workout tracker" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <trk>
    <name>${xml(name)}</name>
    <trkseg>
${points.join('\n')}
    </trkseg>
  </trk>
</gpx>
`
}
