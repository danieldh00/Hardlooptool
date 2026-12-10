/** Screens and states of the old app that the visual baseline captures. Hash routes are identical in the new SPA. */
export interface BaselineScreen {
  name: string
  hash: string
  /** Signed out: the API reports "not authenticated". */
  signedOut?: boolean
  /** Click this selector first (for example to open a collapsed section). */
  click?: string
  /** localStorage entries (key without the `hl:` prefix) set before the app starts. */
  seed?: Record<string, unknown>
}

const NOW = new Date('2026-12-10T12:00:00+01:00').getTime()
const steps = [
  { kind: 'ready', label: 'Klaar voor de start', duration: 5 },
  { kind: 'warmup', label: 'Warming-up', duration: 300 },
  { kind: 'run', label: 'Hardlopen', duration: 400, rep: 1, reps: 3, target: 'interval' },
  { kind: 'walk', label: 'Wandelen', duration: 120, rep: 1, reps: 3 },
  { kind: 'cooldown', label: 'Cooldown', duration: 300 },
]
const activeRun = (accumulatedMs: number, running: boolean): Record<string, unknown> => ({
  steps,
  trainingId: 't-interval-400',
  name: 'Interval 6 × 400 m',
  accumulatedMs: running ? 0 : accumulatedMs,
  runningSince: running ? NOW - accumulatedMs : null,
  startedAt: NOW - accumulatedMs,
  finished: false,
  marks: [[NOW - accumulatedMs, 0, 1]],
})

export const baselineScreens: BaselineScreen[] = [
  { name: 'home', hash: '#/' },
  { name: 'edit-new', hash: '#/edit/new' },
  { name: 'edit-interval', hash: '#/edit/t-interval-400' },
  { name: 'run-start', hash: '#/run/t-interval-400' },
  { name: 'run-preset', hash: '#/run/preset:start-to-run-1' },
  { name: 'run-active', hash: '#/run/active', seed: { activeRun: activeRun(400_000, true) } },
  { name: 'run-paused', hash: '#/run/active', seed: { activeRun: activeRun(100_000, false) } },
  { name: 'run-done', hash: '#/run/active', seed: { activeRun: activeRun(500_000, true) }, click: '[data-act=stop]' },
  { name: 'plan', hash: '#/plan' },
  { name: 'week', hash: '#/week' },
  { name: 'route', hash: '#/route' },
  { name: 'coach', hash: '#/coach' },
  { name: 'coach-preview', hash: '#/coach', click: 'button:has-text("Voorbeeld")' },
  { name: 'history', hash: '#/history' },
  { name: 'log-new', hash: '#/log/new' },
  { name: 'log-edit', hash: '#/log/h-1' },
  { name: 'progress', hash: '#/progress' },
  { name: 'analyse', hash: '#/analyse/h-2' },
  { name: 'analyse-strava', hash: '#/analyse/strava-1002' },
  { name: 'analyse-none', hash: '#/analyse/h-1' },
  { name: 'settings', hash: '#/settings' },
  { name: 'settings-signalen', hash: '#/settings/signalen' },
  { name: 'settings-weer', hash: '#/settings/weer' },
  { name: 'settings-strava', hash: '#/settings/strava' },
  { name: 'settings-health', hash: '#/settings/health' },
  { name: 'settings-meldingen', hash: '#/settings/meldingen' },
  { name: 'settings-agenda', hash: '#/settings/agenda' },
  { name: 'settings-account', hash: '#/settings/account' },
  { name: 'settings-export', hash: '#/settings/export' },
  { name: 'settings-api', hash: '#/settings/api' },
  { name: 'settings-koppeling', hash: '#/settings/koppeling' },
  { name: 'login', hash: '#/login', signedOut: true },
]
