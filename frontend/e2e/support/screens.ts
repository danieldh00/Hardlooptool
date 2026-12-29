import type { Visitor } from './api-mock'

/**
 * Every screen (route) of the SPA, with the view file that renders it and the API mocks it
 * needs. The smoke test opens every screen in this list; add a screen here when adding a route.
 */
export interface Screen {
  name: string
  path: string
  /** View file relative to `frontend/`, used to select screens touched by a PR. */
  view: string
  /** Who is signed in when the screen is checked (see `mockApi`); defaults to the owner. */
  visitor?: Visitor
}

export const screens: Screen[] = [
  { name: 'home', path: '/#/', view: 'src/views/HomeView.vue' },
  { name: 'edit', path: '/#/edit/new', view: 'src/views/EditorView.vue' },
  { name: 'plan', path: '/#/plan', view: 'src/views/PlanView.vue' },
  { name: 'history', path: '/#/history', view: 'src/views/HistoryView.vue' },
  { name: 'coach', path: '/#/coach', view: 'src/views/CoachView.vue' },
  { name: 'analyse', path: '/#/analyse/h-2', view: 'src/views/AnalysisView.vue' },
  { name: 'settings', path: '/#/settings', view: 'src/views/SettingsView.vue' },
  { name: 'settings-atleet', path: '/#/settings/atleet', view: 'src/views/settings/AthleteSettings.vue' },
  { name: 'settings-signalen', path: '/#/settings/signalen', view: 'src/views/settings/SignalsSettings.vue' },
  { name: 'settings-strava', path: '/#/settings/strava', view: 'src/views/settings/StravaSettings.vue' },
  { name: 'settings-garmin', path: '/#/settings/garmin', view: 'src/views/settings/GarminSettings.vue' },
  { name: 'settings-watch', path: '/#/settings/watch', view: 'src/views/settings/WatchSettings.vue' },
  { name: 'settings-meldingen', path: '/#/settings/meldingen', view: 'src/views/settings/PushSettings.vue' },
  { name: 'settings-agenda', path: '/#/settings/agenda', view: 'src/views/settings/AgendaSettings.vue' },
  { name: 'settings-accounts', path: '/#/settings/accounts', view: 'src/views/settings/AccountsSettings.vue' },
  { name: 'settings-inloggen', path: '/#/settings/inloggen', view: 'src/views/settings/SignInSettings.vue' },
  { name: 'settings-api', path: '/#/settings/api', view: 'src/views/AccessView.vue' },
  { name: 'settings-koppeling', path: '/#/settings/koppeling', view: 'src/views/ConnectionTestView.vue' },
  { name: 'pas', path: '/#/pas', view: 'src/views/StrideView.vue' },
  { name: 'dashboard', path: '/#/dashboard', view: 'src/views/DashboardView.vue' },
  { name: 'jaar', path: '/#/jaar', view: 'src/views/YearView.vue' },
  { name: 'route', path: '/#/route', view: 'src/views/RouteView.vue' },
  { name: 'progress', path: '/#/progress', view: 'src/views/ProgressView.vue' },
  { name: 'inzicht', path: '/#/inzicht', view: 'src/views/InsightView.vue' },
  { name: 'inzicht-log', path: '/#/inzicht/log', view: 'src/views/insight/TrainingLog.vue' },
  { name: 'inzicht-vorm', path: '/#/inzicht/vorm', view: 'src/views/insight/FormInsight.vue' },
  { name: 'inzicht-doelen', path: '/#/inzicht/doelen', view: 'src/views/insight/GoalsInsight.vue' },
  { name: 'inzicht-vergelijken', path: '/#/inzicht/vergelijken', view: 'src/views/insight/CompareInsight.vue' },
  { name: 'inzicht-warmtekaart', path: '/#/inzicht/warmtekaart', view: 'src/views/insight/HeatInsight.vue' },
  { name: 'inzicht-ontdekken', path: '/#/inzicht/ontdekken', view: 'src/views/insight/ExploreInsight.vue' },
  { name: 'inzicht-rondjes', path: '/#/inzicht/rondjes', view: 'src/views/insight/RoutesInsight.vue' },
  { name: 'inzicht-segmenten', path: '/#/inzicht/segmenten', view: 'src/views/insight/SegmentsInsight.vue' },
  { name: 'garmin', path: '/#/garmin', view: 'src/views/GarminView.vue' },
  { name: 'samen', path: '/#/samen', view: 'src/views/TogetherView.vue' },
  { name: 'samen-training', path: '/#/samen/0193a1c2-7d4e-7f00-8a00-0000000000aa', view: 'src/views/TogetherDetailView.vue' },
  { name: 'week', path: '/#/week', view: 'src/views/WeekView.vue' },
  { name: 'log-new', path: '/#/log/new', view: 'src/views/AddRunView.vue' },
  { name: 'run', path: '/#/run/preset:start-to-run-1', view: 'src/views/RunView.vue' },
  { name: 'login', path: '/#/login', view: 'src/views/LoginView.vue', visitor: 'guest' },
]

/** Files outside `src/views/` that can change how every screen looks or is tested. */
const sharedPrefixes = ['.github/workflows/e2e.yml', 'src/', 'e2e/', 'public/', 'index.html', 'package.json', 'package-lock.json', 'vite.config.ts', 'playwright.config.ts', 'tsconfig', '.env']

/**
 * On a PR only the changed screens are checked (E2E_CHANGED_FILES, newline separated, paths
 * relative to `frontend/`). A change to shared code (components, styles, router, App.vue,
 * the test setup or dependencies) can affect every screen, so then all screens run.
 * Without the variable (nightly, master) all screens run; set but empty (a PR that does not
 * touch the frontend) runs none.
 */
export function selectScreens(changedFiles: string | undefined, all: Screen[] = screens): Screen[] {
  if (changedFiles === undefined) {
    return all
  }
  const files = changedFiles.split('\n').map((f) => f.trim()).filter((f) => f !== '')
  const screenViews = new Set(all.map((screen) => screen.view))
  const views = files.filter((f) => screenViews.has(f))
  // Anything else under src/views/ (a helper or sub-component next to a view) may affect any screen.
  const shared = files.filter((f) => !screenViews.has(f) && sharedPrefixes.some((p) => f.startsWith(p)))
  if (shared.length > 0) {
    return all
  }
  return all.filter((screen) => views.includes(screen.view))
}
