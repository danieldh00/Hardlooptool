/** Screens and states of the old app that the visual baseline captures. Hash routes are identical in the new SPA. */
export interface BaselineScreen {
  name: string
  hash: string
  /** Signed out: the API reports "not authenticated". */
  signedOut?: boolean
  /** Click this selector first (for example to open a collapsed section). */
  click?: string
}

export const baselineScreens: BaselineScreen[] = [
  { name: 'home', hash: '#/' },
  { name: 'edit-new', hash: '#/edit/new' },
  { name: 'edit-interval', hash: '#/edit/t-interval-400' },
  { name: 'run-start', hash: '#/run/t-interval-400' },
  { name: 'run-preset', hash: '#/run/preset:start-to-run-1' },
  { name: 'plan', hash: '#/plan' },
  { name: 'week', hash: '#/week' },
  { name: 'route', hash: '#/route' },
  { name: 'coach', hash: '#/coach' },
  { name: 'history', hash: '#/history' },
  { name: 'log-new', hash: '#/log/new' },
  { name: 'log-edit', hash: '#/log/h-1' },
  { name: 'progress', hash: '#/progress' },
  { name: 'analyse', hash: '#/analyse/h-2' },
  { name: 'settings', hash: '#/settings' },
  { name: 'settings-api', hash: '#/settings/api' },
  { name: 'settings-koppeling', hash: '#/settings/koppeling' },
  { name: 'login', hash: '#/login', signedOut: true },
]
