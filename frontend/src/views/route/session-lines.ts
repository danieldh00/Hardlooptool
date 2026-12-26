import type { LatLon } from '@/domain/routeplan'
import type { PlacedLeg } from '@/domain/session-route'
import { KINDS } from '@/domain/workout'

/** The steps that get a number: the hard ones, or every step when none stands out. */
export function numberedLegs(legs: PlacedLeg[]): PlacedLeg[] {
  const moving = legs.filter((leg) => leg.to > leg.from)
  const hard = moving.filter((leg) => leg.hard)
  return hard.length ? hard : moving
}

/** The route in pieces, each in the colour of its step. */
export const sessionParts = (legs: PlacedLeg[]): { color: string; points: LatLon[] }[] => legs.filter((leg) => leg.to > leg.from).map((leg) => ({ color: KINDS[leg.kind].color, points: leg.points }))

/** Where the numbered steps begin. */
export const sessionPins = (legs: PlacedLeg[]): (LatLon & { text: string; name: string })[] =>
  numberedLegs(legs).flatMap((leg, index) => (leg.points[0] ? [{ ...leg.points[0], text: String(index + 1), name: `${String(index + 1)} ${leg.label}` }] : []))
