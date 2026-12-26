import type { Activity } from './types'

const NAMES = { strava: 'Strava', garmin: 'Garmin', health: 'Apple Health' } as const

/** Where an activity came from, for texts like "via Garmin". Without a source it is from Strava (oldest data). */
export const sourceName = (activity: Pick<Activity, 'source'>): string => NAMES[activity.source ?? 'strava']
