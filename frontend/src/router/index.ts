import { nextTick } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'

import { api, type AuthFailure } from '@/api/http'
import { backGuard } from '@/composables/backCloses'
import { showToast, syncNow } from '@/composables/useAppState'
import { Store } from '@/domain/storage'
import { scroller } from '@/scroller'
import { forgetUser } from '@/session'

import { authGuard, confirmSession, onAuthFailure } from './guard'
import { recoverScreen, screenLoaded } from './recover'

/** Hash routes, same URLs as the legacy PWA (`#/plan`, `#/history`, ...). */
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/HomeView.vue') },
    { path: '/edit/:id?', name: 'edit', component: () => import('@/views/EditorView.vue') },
    { path: '/run/:id', name: 'run', component: () => import('@/views/RunView.vue') },
    { path: '/plan', name: 'plan', component: () => import('@/views/PlanView.vue') },
    { path: '/week', name: 'week', component: () => import('@/views/WeekView.vue') },
    { path: '/log/new', name: 'log-new', component: () => import('@/views/AddRunView.vue') },
    { path: '/log/:id', name: 'log', component: () => import('@/views/LogView.vue') },
    { path: '/history', name: 'history', component: () => import('@/views/HistoryView.vue') },
    { path: '/coach', name: 'coach', component: () => import('@/views/CoachView.vue') },
    { path: '/analyse/:id', name: 'analyse', component: () => import('@/views/AnalysisView.vue') },
    { path: '/settings/api', name: 'settings-api', component: () => import('@/views/AccessView.vue') },
    { path: '/settings/koppeling', name: 'settings-koppeling', component: () => import('@/views/ConnectionTestView.vue') },
    { path: '/settings/:page?', name: 'settings', component: () => import('@/views/SettingsView.vue') },
    { path: '/pas', name: 'pas', component: () => import('@/views/StrideView.vue') },
    { path: '/dashboard', name: 'dashboard', component: () => import('@/views/DashboardView.vue') },
    { path: '/jaar', name: 'jaar', component: () => import('@/views/YearView.vue') },
    { path: '/route', name: 'route', component: () => import('@/views/RouteView.vue') },
    { path: '/garmin', name: 'garmin', component: () => import('@/views/GarminView.vue') },
    { path: '/samen', name: 'samen', component: () => import('@/views/TogetherView.vue') },
    { path: '/samen/:id', name: 'samen-training', component: () => import('@/views/TogetherDetailView.vue') },
    { path: '/progress', name: 'progress', component: () => import('@/views/ProgressView.vue') },
    { path: '/inzicht/:page?', name: 'inzicht', component: () => import('@/views/InsightView.vue') },
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue'), meta: { public: true } },
  ],
})

router.beforeEach(backGuard)
router.beforeEach((to) => authGuard(to, onExpired))
router.onError((error, to) => {
  recoverScreen(error, router.resolve(to).href, showToast)
})

/** A link from the calendar or a message can point to a training this device does not have yet: get it before the screen opens. */
const MAX_WAIT_MS = 8000
router.beforeEach(async (to) => {
  const id = String(to.params.id ?? 'new')
  if ((to.name !== 'run' && to.name !== 'edit') || id === 'new' || id === 'active' || id.startsWith('preset:') || Store.trainings.get(id)) return
  await Promise.race([syncNow(), new Promise((resolve) => setTimeout(resolve, MAX_WAIT_MS))])
})

/** Where a list of trainings was when one was opened, to return to the same spot. */
const LISTS = ['history', 'progress']
let list: { name: unknown; top: number } | null = null
router.beforeEach((to, from) => {
  if (LISTS.includes(String(from.name))) list = to.name === 'analyse' || to.name === 'log' ? { name: from.name, top: scroller().scrollTop } : null
})
/** A new screen starts at the top instead of where the previous one was. */
router.afterEach((to, from, failure) => {
  if (!failure) screenLoaded()
  if (failure || to.path === from.path || from.name === undefined) return
  const top = list?.name === to.name && (from.name === 'analyse' || from.name === 'log') ? list?.top : 0
  void nextTick(() => {
    scroller().scrollTop = top ?? 0
  })
})

function handleAuthFailure(reason: AuthFailure): void {
  const target = onAuthFailure(reason, router.currentRoute.value, { forget: forgetUser })
  if (target !== null) void router.replace(target)
}
api.setAuthFailureHandler(handleAuthFailure)
function onExpired(): void {
  handleAuthFailure('unauthenticated')
}

/** The connection is back, or a minute passed: the server may answer now. */
export function recheckSession(): void {
  confirmSession(onExpired)
}

export default router
