import { shallowReactive } from 'vue'

import type { Graph, Route, ViewState } from '@/domain/routeplan'
import type { SessionRoute } from '@/domain/session-route'

/** Route screen state; module-level so the routes survive leaving and re-entering the screen. */
export const routeState = shallowReactive<{
  routes: (Route | SessionRoute)[]
  /** The training the shown routes were made for; null for a plain distance. */
  session: { ref: string; name: string; key: string } | null
  /** The training chosen in the form ('' = only a distance). */
  chosen: string
  index: number
  seed: number
  busy: boolean
  graphKey: string
  graph: Graph | null
  view: ViewState | null
  big: boolean
}>({ routes: [], session: null, chosen: '', index: 0, seed: 1, busy: false, graphKey: '', graph: null, view: null, big: false })
