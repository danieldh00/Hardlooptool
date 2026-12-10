import { createRouter, createWebHashHistory } from 'vue-router'

import { api, type AuthFailure } from '@/api/http'
import { forgetUser } from '@/session'

import { authGuard, onAuthFailure } from './guard'

/** Hash routes, same URLs as the legacy PWA (`#/plan`, `#/history`, ...). */
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/HomeView.vue') },
    { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue'), meta: { public: true } },
  ],
})

router.beforeEach(authGuard)

function handleAuthFailure(reason: AuthFailure): void {
  const target = onAuthFailure(reason, router.currentRoute.value, { forget: forgetUser })
  if (target !== null) void router.replace(target)
}
api.setAuthFailureHandler(handleAuthFailure)

export default router
