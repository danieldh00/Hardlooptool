import { shallowReactive } from 'vue'

import type { Graph, Route, ViewState } from '@/domain/routeplan'

/** Route screen state; module-level so the routes survive leaving and re-entering the screen. */
export const routeState = shallowReactive<{
  routes: Route[]
  index: number
  seed: number
  busy: boolean
  graphKey: string
  graph: Graph | null
  view: ViewState | null
  big: boolean
}>({ routes: [], index: 0, seed: 1, busy: false, graphKey: '', graph: null, view: null, big: false })
