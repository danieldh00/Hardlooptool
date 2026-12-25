import { nextTick } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'

import { api, type AuthFailure } from '@/api/http'
import { scroller } from '@/scroller'
import { forgetUser } from '@/session'

import { authGuard, onAuthFailure } from './guard'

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
    { path: '/progress', name: 'progress', component: () => import('@/views/ProgressView.vue') },
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue'), meta: { public: true } },
  ],
})

router.beforeEach(authGuard)

/** Where the history list was when a training was opened, to return to the same spot. */
let listTop = 0
router.beforeEach((to, from) => {
  if (from.name === 'history') listTop = to.name === 'analyse' || to.name === 'log' ? scroller().scrollTop : 0
})
/** A new screen starts at the top instead of where the previous one was. */
router.afterEach((to, from, failure) => {
  if (failure || to.path === from.path || from.name === undefined) return
  const back = to.name === 'history' && (from.name === 'analyse' || from.name === 'log')
  void nextTick(() => {
    scroller().scrollTop = back ? listTop : 0
  })
})

function handleAuthFailure(reason: AuthFailure): void {
  const target = onAuthFailure(reason, router.currentRoute.value, { forget: forgetUser })
  if (target !== null) void router.replace(target)
}
api.setAuthFailureHandler(handleAuthFailure)

export default router
