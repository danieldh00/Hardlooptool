<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue'
import { useRoute } from 'vue-router'

import { type Coverage, describeDiagnose, diagnoseRoads, fetchCoverage, startWarm, warmStatus, warmStep, type WarmStatus } from '@/api/roads'
import AppButton from '@/components/ui/AppButton.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import SelectField from '@/components/ui/SelectField.vue'
import SheetPanel from '@/components/ui/SheetPanel.vue'
import StatTile from '@/components/ui/StatTile.vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import ListRow from '@/components/ui/ListRow.vue'
import { routeChoices, trainingByRef } from '@/composables/useSessionRoute'
import { saveFile } from '@/composables/saveFile'
import { showToast } from '@/composables/useAppState'
import { loadTracks, onFoot } from '@/composables/useTracks'
import { loadWays } from '@/composables/useWays'
import { currentVdot } from '@/domain/app-data'
import { isOpen, knownShares, walkedGround } from '@/domain/explore'
import * as RoutePlan from '@/domain/routeplan'
import * as SessionPlan from '@/domain/session-route'
import { Store } from '@/domain/storage'
import { formatDuration, totalDuration } from '@/domain/workout'
import { keepOnDevice, keeping, kept, keptId } from '@/views/route/kept'
import KeptRoutes from '@/views/route/KeptRoutes.vue'
import RouteMap from '@/views/route/RouteMap.vue'
import SendToWatch from '@/views/route/SendToWatch.vue'
import SessionLegs from '@/views/route/SessionLegs.vue'
import { sessionParts, sessionPins } from '@/views/route/session-lines'
import WarmMap from '@/views/route/WarmMap.vue'
import { routeState } from '@/views/route/state'

/** "Route": loops from a start point, for a distance or for the steps of one training. */
const state = routeState

const stored = Store.settings()
const usual = reactive<RoutePlan.RoutePrefs>({ ...RoutePlan.DEFAULT_PREFS, ...(stored.routePrefs as Partial<RoutePlan.RoutePrefs> | null) })
/** Looking for new paths happens by day and in the woods, so it has its own preferences next to those of an evening run. */
const exploring = reactive<RoutePlan.RoutePrefs>({ ...RoutePlan.DEFAULT_PREFS, lit: 'off', forestPaths: true, km: usual.km, ...(stored.routeNewPrefs as Partial<RoutePlan.RoutePrefs> | undefined) })
const startName = ref(stored.routeStart?.name ?? '')
const km = ref<string | number>(usual.km)
const status = ref('')
/** Preload of a large area around the start into the server cache. */
const warmKm = ref<string | number>(stored.routeWarmKm ?? 20)
const warming = ref(false)
/** Centre of the preload circle and what the server cache already holds around it. */
const warmCenter = ref<RoutePlan.LatLon | null>(stored.routeStart ? { lat: stored.routeStart.lat, lon: stored.routeStart.lon } : null)
const coverage = ref<Coverage | null>(null)
const warmRadiusKm = computed(() => Math.min(20, Math.max(2, Number(String(warmKm.value).replace(',', '.')) || 20)))
const sheet = ref(false)

const page = useRoute()
/** Prefer paths that were never walked. */
const fresh = ref(page.query.nieuw === '1')
const prefs = computed(() => (fresh.value ? exploring : usual))
const asked = typeof page.query.training === 'string' ? page.query.training : ''
if (asked) state.chosen = asked
/** The training to make a route for, with the distance of every step; null = only a distance. */
const plan = computed(() => {
  const training = state.chosen ? trainingByRef(state.chosen) : null
  if (!training || !SessionPlan.canHaveRoute(training, currentVdot())) return null
  const legs = SessionPlan.sessionLegs(training, currentVdot())
  return { ref: state.chosen, name: training.name, key: SessionPlan.stepsKey(training), legs, meters: SessionPlan.sessionMeters(legs), duration: totalDuration(training) }
})
const choices = computed(() => routeChoices(plan.value ? state.chosen : ''))
const chosen = computed({ get: () => (plan.value ? state.chosen : ''), set: (value: string) => { state.chosen = value } })
/** What the shown route has of new paths, in metres; undefined when they were not asked for. */
const newMeters = computed(() => route.value?.stats.fresh)
const NEW_COLORS = { fresh: '#19b36b', known: '#7d8ea3' }
const newsParts = computed(() => route.value?.news?.map((part) => ({ color: part.fresh ? NEW_COLORS.fresh : NEW_COLORS.known, points: part.points })))
/** On the map: the steps of the training or the new paths, or the lighting. */
const showLight = ref(false)
const box = ref<HTMLElement | null>(null)
const boxWidth = ref(340)
const side = ref<HTMLElement | null>(null)
const sideWidth = ref(340)
/** Desktop (>= 900 px): the map fills the right-hand column. */
const desktop = ref(false)
const canShare = typeof navigator.canShare === 'function'

const litOptions = [
  { value: 'strict', label: 'Alleen verlicht' },
  { value: 'prefer', label: 'Liever verlicht' },
  { value: 'off', label: 'Maakt niet uit' },
]

function measure(): void {
  boxWidth.value = box.value?.clientWidth || 340
  sideWidth.value = side.value?.clientWidth || 340
  desktop.value = window.innerWidth >= 900
}
onMounted(() => {
  void loadCoverage()
  void warmStatus().then((now) => {
    if (now.state === 'running') { showWarm(now); void pollWarm() } else if (now.state === 'failed') showWarm(now)
  }).catch(() => undefined)
  measure()
  // Coming from a training with a known start point: no need to press the button first.
  if (startName.value && ((asked && plan.value && state.session?.ref !== asked) || (fresh.value && !route.value?.news))) void make(false)
  window.addEventListener('resize', measure)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', measure)
  window.clearTimeout(warmTimer)
})

const route = computed(() => state.routes[state.index] ?? state.routes[0])
const mapWidth = computed(() => (state.big || desktop.value ? boxWidth.value : Math.min(boxWidth.value, 600)))
const mapHeight = computed(() =>
  state.big ? Math.max(320, Math.round(window.innerHeight * 0.65)) : desktop.value ? Math.max(420, window.innerHeight - 260) : 280,
)
const km1 = (meters: number): string => String(Math.round(meters / 100) / 10).replace('.', ',')
const pct = (value: number): string => `${String(Math.round(value * 100))}%`
/** What the watch shows in its list. */
const routeName = computed(() => (session.value && state.session ? state.session.name : `Rondje ${km1(route.value?.stats.distance ?? 0)} km`))
const session = computed<SessionPlan.SessionRoute | null>(() => (route.value && 'legs' in route.value ? (route.value as SessionPlan.SessionRoute) : null))
const saved = computed(() => session.value !== null && state.session !== null && Store.sessionRoutes()[state.session.ref]?.savedAt === savedAt.value)
const savedAt = ref(0)
/** Keeps the shown route with the training; it opens by itself on the start screen of that training. */
function keep(): void {
  if (!session.value || !state.session) return
  savedAt.value = Date.now()
  Store.saveSessionRoute(state.session.ref, { key: state.session.key, savedAt: savedAt.value, route: session.value })
  showToast('De route staat klaar bij je training')
  void keepOnDevice(keptId(state.session.ref), state.session.name, session.value)
}
/** The plain loop that was saved last, to tell that the shown one is already on this device. */
const keptLoop = shallowRef<{ id: string; route: unknown } | null>(null)
const loopKept = computed(() => keptLoop.value !== null && keptLoop.value.route === route.value && (keeping.id === keptLoop.value.id || kept.value.some((item) => item.id === keptLoop.value?.id)))
function keepLoop(): void {
  const current = route.value
  if (!current) return
  const id = `loop:${String(Date.now())}`
  keptLoop.value = { id, route: current }
  void keepOnDevice(id, `Rondje ${km1(current.stats.distance)} km`, current)
}
const hasDoubled = computed(() => (route.value?.doubled.length ?? 0) > 0)
const notes = computed(() => {
  const st = route.value?.stats
  if (!st) return ''
  const parts = [`${pct(st.overlap)} dubbel gelopen`]
  if (st.unpaved > 0.01) parts.push(`${pct(st.unpaved)} onverhard`)
  if (st.busy > 0.01) parts.push(`${pct(st.busy)} drukke weg`)
  if (st.fresh !== undefined) return `${parts.join(', ')}. Welke paden open zijn komt uit OpenStreetMap; borden en slagbomen onderweg gaan altijd voor.`
  return `${parts.join(', ')}. Verlichting komt uit OpenStreetMap en ontbreekt soms; loop de eerste keer met daglicht of controleer de route.`
})

function readPrefs(): RoutePlan.RoutePrefs {
  const value = Number(String(km.value).replace(',', '.'))
  return { ...prefs.value, km: Math.min(30, Math.max(2, value || 8)) }
}

/** Reads which tiles are already loaded around the start (a bit wider than the biggest preload). */
async function loadCoverage(): Promise<void> {
  const center = warmCenter.value
  if (!center) return
  try {
    const answer = await fetchCoverage(center.lat, center.lon, 22000)
    if (warmCenter.value === center) coverage.value = answer
  } catch {
    /* the map still shows the circle */
  }
}

function setWarmCenter(place: RoutePlan.LatLon): void {
  if (warmCenter.value?.lat === place.lat && warmCenter.value.lon === place.lon) return
  warmCenter.value = { lat: place.lat, lon: place.lon }
  coverage.value = null
  void loadCoverage()
}

async function find(): Promise<RoutePlan.Place | null> {
  const name = startName.value.trim()
  if (!name) return null
  const saved = Store.settings().routeStart
  if (saved?.name === name) {
    setWarmCenter(saved)
    return saved
  }
  const place = await RoutePlan.geocode(name)
  if (!place) {
    showToast('Adres niet gevonden')
    return null
  }
  Store.saveSettings({ routeStart: { name: place.name ?? name, lat: place.lat, lon: place.lon } })
  startName.value = place.name ?? name
  setWarmCenter(place)
  return place
}

async function findClick(): Promise<void> {
  try {
    if (await find()) showToast('Startpunt ingesteld')
  } catch {
    showToast('Zoeken lukte niet (geen verbinding?)')
  }
}

function geoMessage(code: number): string {
  if (code === 1) return 'Locatie geweigerd: sta locatie toe voor deze site, of typ een adres en tik op de zoekknop'
  if (code === 3) return 'Locatie bepalen duurde te lang. Typ een adres en tik op de zoekknop'
  return 'Locatie niet beschikbaar op dit toestel. Typ een adres en tik op de zoekknop'
}

function here(): void {
  if (!('geolocation' in navigator)) {
    showToast('Locatie niet beschikbaar op dit toestel')
    return
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const place = { name: 'Mijn locatie', lat: pos.coords.latitude, lon: pos.coords.longitude }
      Store.saveSettings({ routeStart: place })
      startName.value = place.name
      setWarmCenter(place)
    },
    (err) => { showToast(geoMessage(err.code)) },
    { enableHighAccuracy: true, timeout: 15000 },
  )
}

let warmTimer: number | undefined
/** Result of the server check, shown under the status when the loading is stuck or failed. */
const diag = ref('')
let diagFor = ''

/** Asks the server what is wrong (internet, queue, cache), once per run, so a stuck loading shows its cause. */
async function showDiagnose(key: string): Promise<void> {
  if (diagFor === key) return
  diagFor = key
  try {
    diag.value = describeDiagnose(await diagnoseRoads())
  } catch {
    diag.value = 'De servercontrole zelf gaf geen antwoord: de server is waarschijnlijk niet bereikbaar.'
  }
}
/** After this many seconds without progress the queue worker is taken as not running and the page drives the loading itself. */
const QUEUE_SILENT_SECONDS = 45
/** True once this page runs the loading itself; stays on until the run ends. */
let driving = false

function showWarm(now: WarmStatus): void {
  const done = now.total - now.missing
  void loadCoverage()
  if (now.state === 'running') {
    warming.value = true
    const stuck = driving || (now.age ?? 0) > QUEUE_SILENT_SECONDS
    if (stuck) void showDiagnose(`stuck-${String(now.total)}`)
    status.value = stuck
      ? `De wachtrij van de server reageert niet (${String(now.age)} s zonder voortgang). Het gebied van ${String(Math.round(now.radius / 1000))} km wordt nu geladen zolang deze pagina openstaat: ${String(done)} van ${String(now.total)} stukjes kaart.`
      : `Gebied van ${String(Math.round(now.radius / 1000))} km wordt op de achtergrond geladen: ${String(done)} van ${String(now.total)} stukjes kaart. Je mag de app sluiten; de server laadt door.`
  } else if (now.state === 'done') {
    warming.value = false
    status.value = `Klaar: het gebied van ${String(Math.round(now.radius / 1000))} km staat in het geheugen van de server. Nieuwe routes daar zijn nu snel.`
  } else if (now.state === 'failed') {
    warming.value = false
    void showDiagnose(`failed-${String(now.total)}-${String(now.missing)}`)
    status.value = `Gebied laden stopte bij ${String(done)} van ${String(now.total)} stukjes (OpenStreetMap geeft geen antwoord). Wat binnen is blijft bewaard; tik later opnieuw op Laden.${now.error ? ` Melding: ${now.error}` : ''}`
  }
}

/** Polls the server while a preload runs; stops by itself when it is done or the page is left. */
async function pollWarm(): Promise<void> {
  window.clearTimeout(warmTimer)
  let delay = 5000
  try {
    let now = await warmStatus()
    if (now.state === 'running' && ((now.age ?? 0) > QUEUE_SILENT_SECONDS || driving) && now.lat != null && now.lon != null) {
      driving = true
      showWarm(now)
      // The queue does not pick the job up: do one round here (takes up to ~35 s), then look again right away.
      now = await warmStep(now.lat, now.lon, now.radius)
      delay = 500
    }
    showWarm(now)
    if (now.state !== 'running') driving = false
    if (now.state === 'running') warmTimer = window.setTimeout(() => { void pollWarm() }, delay)
  } catch {
    warmTimer = window.setTimeout(() => { void pollWarm() }, 15000)
  }
}

async function warm(): Promise<void> {
  if (warming.value) return
  const radiusKm = Math.min(20, Math.max(2, Number(String(warmKm.value).replace(',', '.')) || 20))
  warming.value = true
  try {
    status.value = 'Startpunt zoeken…'
    const start = await find()
    if (!start) {
      status.value = 'Vul een startadres in of tik op de locatieknop.'
      warming.value = false
      return
    }
    Store.saveSettings({ routeWarmKm: radiusKm })
    diag.value = ''
    diagFor = ''
    showWarm(await startWarm(start.lat, start.lon, radiusKm * 1000))
    void pollWarm()
  } catch {
    warming.value = false
    status.value = 'Laden starten lukte niet (er loopt misschien al een gebied te laden, of de server is niet bereikbaar). Probeer het zo opnieuw.'
  }
}

const MESSAGES: Record<RoutePlan.RouteError, string> = {
  netwerk: 'Geen aaneengesloten wegennet met deze voorkeuren. Zet verlichting op "Liever verlicht" of sta bospaden toe.',
  start: 'Het startpunt ligt te ver van een weg of pad.',
  geen: 'Geen passend rondje gevonden. Probeer ruimere voorkeuren, een ander startpunt of een andere afstand.',
}

const tell = (text: string): void => { status.value = text }

/** Builds the road network with what was walked before on it, and without roads that are not open to everybody. */
async function freshBuilder(start: RoutePlan.LatLon, radius: number): Promise<(ways: RoutePlan.Way[], prefs: RoutePlan.RoutePrefs) => RoutePlan.Graph> {
  status.value = 'Kijken waar je al was…'
  await loadTracks()
  // The roads come in whole tiles, so some lie outside the circle.
  const ground = walkedGround(onFoot.value.map(({ line }) => line), start, radius + 4000)
  return (ways, prefs) => RoutePlan.buildGraph(ways.filter((way) => isOpen(way.tags)), prefs, (way) => knownShares(ground, way))
}

async function make(again: boolean): Promise<void> {
  if (state.busy) return
  const now = readPrefs()
  const looking = fresh.value
  const goal = plan.value
  const km = goal ? goal.meters / 1000 : now.km
  Store.saveSettings(looking ? { routeNewPrefs: { ...now } } : { routePrefs: { ...now } })
  state.busy = true
  try {
    status.value = 'Startpunt zoeken…'
    const start = await find()
    if (!start) {
      status.value = 'Vul een startadres in of tik op de locatieknop.'
      return
    }
    status.value = 'Wegen ophalen uit OpenStreetMap…'
    const radius = Math.min(6000, Math.max(1500, km * 450))
    const build = looking ? await freshBuilder(start, radius) : RoutePlan.buildGraph
    const graphKey = JSON.stringify([start.lat, start.lon, Math.round(radius / 500), now.lit, now.forestPaths, now.pavedOnly, now.avoidBusy, looking ? onFoot.value.length : null])
    let ways: RoutePlan.Way[] | null = null
    if (state.graphKey !== graphKey) {
      state.graph = null
      ways = await loadWays(start, radius, tell)
      state.graph = build(ways, now)
      state.graphKey = graphKey
    }
    if (!state.graph) return
    state.seed = again ? state.seed + 1 : 1
    const progress = (done: number): void => { status.value = `Routes uitrekenen… ${String(Math.round(done * 100))}%` }
    const search = (graph: RoutePlan.Graph): Promise<{ routes: (RoutePlan.Route | SessionPlan.SessionRoute)[]; error: RoutePlan.RouteError | null }> =>
      goal ? SessionPlan.generateForSession(graph, start, goal.legs, { seed: state.seed, onProgress: progress }) : RoutePlan.generateLoops(graph, start, km, { seed: state.seed, onProgress: progress })
    /** Loops for the roads: with "only lit" and no result, once more with unlit roads allowed but costly. */
    const solve = async (graph: RoutePlan.Graph, roads: RoutePlan.Way[] | null): Promise<{ routes: (RoutePlan.Route | SessionPlan.SessionRoute)[]; error: RoutePlan.RouteError | null; relaxed: boolean }> => {
      const first = await search(graph)
      if (!first.error || now.lit !== 'strict') return { ...first, relaxed: false }
      // No lit loop of this length, no lit road near the start or no connected lit network.
      status.value = 'Geen verlicht rondje vanaf dit startpunt, ruimere zoekopdracht…'
      const relaxedWays = roads ?? await loadWays(start, radius, tell)
      const second = await search(build(relaxedWays, { ...now, lit: 'prefer' }))
      return { ...second, relaxed: second.routes.length > 0 }
    }
    let { routes, error, relaxed } = await solve(state.graph, ways)
    if ((error === 'netwerk' || error === 'start') && !relaxed) {
      // The server's road data gave no usable network: ask OpenStreetMap directly (own browser cache) before giving up.
      status.value = 'Wegenkaart van de server onbruikbaar, direct bij OpenStreetMap proberen…'
      ways = await RoutePlan.fetchAreaDirect(start, radius)
      state.graph = build(ways, now)
      ;({ routes, error, relaxed } = await solve(state.graph, ways))
    }
    if (relaxed) state.graphKey = ''
    state.routes = routes
    state.session = goal ? { ref: goal.ref, name: goal.name, key: goal.key } : null
    savedAt.value = 0
    state.index = 0
    state.view = null
    if (error === 'start') {
      ways ??= await loadWays(start, radius, tell)
      const near = RoutePlan.nearestWayDistance(ways, start)
      status.value = near === null
        ? 'Rond dit startpunt zijn geen wegen gevonden. Controleer het adres.'
        : `Het dichtstbijzijnde pad ligt ${km1(near)} km van je startpunt${start.name ? ` (${start.name})` : ''}. Controleer het adres of tik op de locatieknop.`
      return
    }
    status.value = relaxed
      ? `Geen rondje van ${km1(km * 1000)} km met alleen verlichte wegen (OpenStreetMap kent te weinig verlichte wegen rond je start). Dit zijn de beste routes met zo veel mogelijk verlichting; het rood is onverlicht.`
      : error ? MESSAGES[error] : ''
  } catch {
    status.value = 'Wegenkaart ophalen lukte niet: de server en OpenStreetMap gaven geen volledig antwoord. Wat al binnen is blijft bewaard, dus opnieuw proberen gaat sneller.'
  } finally {
    state.busy = false
    measure()
    // On a phone the result is below the form and the map to preload.
    if (state.routes.length && !desktop.value) void nextTick(() => box.value?.scrollIntoView({ block: 'start' }))
  }
}

function pick(index: number): void {
  state.index = index
  savedAt.value = 0
  state.view = null
}
/** Brings one step of the training into view. */
function showLeg(leg: SessionPlan.PlacedLeg): void {
  const { center, zoom } = RoutePlan.mapView(leg.points, mapWidth.value, mapHeight.value)
  state.view = { center, zoom: Math.min(17, zoom) }
  showLight.value = false
}
function toggleBig(): void {
  state.big = !state.big
  state.view = null
}

/** Offers the chosen route as a GPX file: download, or the share sheet. */
async function downloadGpx(share: boolean): Promise<void> {
  const current = route.value
  if (!current) return
  const label = km1(current.stats.distance)
  const name = state.session?.name ?? `Rondje ${label} km`
  const waypoints = session.value ? sessionPins(session.value.legs).map((pin) => ({ lat: pin.lat, lon: pin.lon, name: pin.name })) : []
  const file = new File([RoutePlan.toGpx(current, name, waypoints)], `rondje-${label.replace(',', '-')}km.gpx`, { type: 'application/gpx+xml' })
  if (share && canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name })
    } catch {
      /* cancelled */
    }
    return
  }
  saveFile(file)
}
</script>

<template>
  <section class="route">
    <PageHeader title="Route" />
    <div class="route-layout">
    <div
      ref="side"
      class="route-side"
    >
    <KeptRoutes />
    <form
      class="route-form"
      @submit.prevent="make(false)"
    >
      <label class="field">Start
        <span class="step-main">
          <input
            v-model="startName"
            name="start"
            type="text"
            maxlength="120"
            placeholder="Adres of plaats"
          >
          <AppButton
            size="small"
            aria-label="Zoek adres"
            @click="findClick"
          ><AppIcon name="search" /></AppButton>
          <AppButton
            size="small"
            aria-label="Gebruik mijn locatie"
            @click="here"
          ><AppIcon name="pin" /></AppButton>
        </span>
      </label>
      <SelectField
        v-model="chosen"
        label="Training"
        name="training"
        :groups="choices"
      >
        <template #before>
          <option value="">
            Geen, alleen een afstand
          </option>
        </template>
      </SelectField>
      <p
        v-if="plan"
        class="route-goal"
      >
        <b>{{ km1(plan.meters) }} km</b> in {{ formatDuration(plan.duration) }}, {{ currentVdot() ? 'met jouw tempo\'s' : 'gerekend met 35 minuten op de 5 km. Vul bij Coach je eigen tijd in voor een route op maat' }}.
      </p>
      <div
        v-else
        class="step-main"
      >
        <FormField
          v-model="km"
          label="Afstand (km)"
          name="km"
          type="number"
          inputmode="decimal"
          min="2"
          max="30"
          step="0.5"
        />
      </div>
      <ListRow
        v-model="fresh"
        type="checkbox"
        label="Langs nieuwe paden"
        hint="Zo veel mogelijk waar je nog nooit liep; heeft eigen voorkeuren"
      />
      <AppButton
        class="route-prefs-open"
        @click="sheet = true"
      >
        <AppIcon name="settings" /> Voorkeuren: {{ litOptions.find((o) => o.value === prefs.lit)?.label }}{{ prefs.forestPaths ? ', bospaden' : '' }}
      </AppButton>
      <AppButton
        variant="primary"
        type="submit"
        class="wide-btn"
      >
        Maak routes
      </AppButton>
    </form>
    <div class="step-main route-warm">
      <FormField
        v-model="warmKm"
        label="Kaart vooraf laden, straal (km)"
        name="warmKm"
        type="number"
        inputmode="decimal"
        min="2"
        max="20"
        step="1"
      />
      <AppButton
        size="small"
        :disabled="warming"
        @click="warm"
      >
        {{ warming ? 'Bezig…' : 'Laden' }}
      </AppButton>
    </div>
    <WarmMap
      v-if="warmCenter"
      :center="warmCenter"
      :radius-km="warmRadiusKm"
      :coverage="coverage"
      :width="Math.min(sideWidth, 600)"
      :height="240"
    />
    <SheetPanel
      :open="sheet"
      title="Voorkeuren"
      @close="sheet = false"
    >
      <SelectField
        v-model="prefs.lit"
        label="Verlichting"
        name="lit"
        :options="litOptions"
      />
      <ListRow
        v-model="prefs.avoidBusy"
      type="checkbox"
      label="Drukke wegen mijden"
      hint="Provinciale en doorgaande wegen"
      />
      <ListRow
        v-model="prefs.forestPaths"
      type="checkbox"
      label="Bospaden toestaan"
      hint="Onverharde paadjes door bos en heide; verlichting blijft apart gelden"
      />
      <ListRow
        v-model="prefs.pavedOnly"
      type="checkbox"
      label="Alleen verharde paden"
      />
      <AppButton
        variant="primary"
        class="wide-btn"
        @click="sheet = false"
      >
        Klaar
      </AppButton>
    </SheetPanel>
    <HintText id="route-status">
      {{ status }}
    </HintText>
    <HintText
      v-if="diag"
      style="white-space:pre-line"
    >
      {{ diag }}
    </HintText>
    </div>
    <div
      id="route-result"
      ref="box"
    >
      <template v-if="route">
        <div class="route-tabs">
          <template
            v-for="(item, i) in state.routes"
            :key="i"
          >
            <AppButton
              size="small"
              :variant="i === state.index ? 'primary' : undefined"
              @click="pick(i)"
            >
              {{ `Route ${String(i + 1)}, ${km1(item.stats.distance)} km` }}
            </AppButton>{{ ' ' }}
          </template>
        </div>
        <RouteMap
          v-model:view="state.view"
          :route="route"
          :width="mapWidth"
          :height="mapHeight"
          :big="state.big"
          :parts="showLight ? undefined : session ? sessionParts(session.legs) : newsParts"
          :pins="session && !showLight ? sessionPins(session.legs) : undefined"
          @toggle-big="toggleBig"
        />
        <button
          v-if="session || newsParts"
          type="button"
          class="quiet"
          @click="showLight = !showLight"
        >
          {{ showLight ? (session ? 'Training op de kaart' : 'Nieuwe paden op de kaart') : 'Verlichting op de kaart' }}
        </button>
        <SessionLegs
          v-if="session && !showLight"
          :route="session"
          @show="showLeg"
        />
        <ul
          v-else-if="newsParts && !showLight"
          class="route-legend"
        >
          <li><i :style="{ background: NEW_COLORS.fresh }" />Nieuw voor jou</li>
          <li><i :style="{ background: NEW_COLORS.known }" />Al eens geweest</li>
        </ul>
        <ul
          v-else
          class="route-legend"
        >
          <li><i style="background:#16a34a" />Verlicht</li>
          <li><i style="background:#f59e0b" />Woonstraat, waarschijnlijk verlicht</li>
          <li><i style="background:#ef4444" />Donker</li>
          <li v-if="hasDoubled">
            <i style="background:#4aa8ff" />Dubbel gelopen
          </li>
        </ul>
        <div class="route-stats">
          <StatTile
            :value="km1(route.stats.distance)"
            unit="km"
            label="afstand"
          />
          <StatTile
            v-if="newMeters !== undefined"
            :value="km1(newMeters)"
            unit="km"
            label="nieuw voor jou"
          />
          <StatTile
            :value="pct(route.stats.litYes + route.stats.litAssumed)"
            :label="`verlicht (${pct(route.stats.litYes)} bevestigd)`"
          />
          <StatTile
            v-if="newMeters === undefined"
            :value="pct(route.stats.litDark)"
            label="donker"
          />
        </div>
        <HintText>{{ notes }}</HintText>
        <AppButton
          v-if="session"
          variant="primary"
          class="wide-btn"
          :disabled="saved || keeping.id !== ''"
          @click="keep"
        >
          {{ saved ? 'Bewaard bij je training' : 'Bewaar bij je training' }}
        </AppButton>
        <AppButton
          v-else
          class="wide-btn"
          :disabled="loopKept || keeping.id !== ''"
          @click="keepLoop"
        >
          {{ loopKept ? 'Bewaard op dit toestel' : 'Bewaar op dit toestel' }}
        </AppButton>
        <HintText role="status">
          {{ keeping.id ? `Kaart bewaren, ${String(keeping.done)} van ${String(keeping.total)}` : 'Een bewaarde route opent ook zonder internet, met de kaart erbij.' }}
        </HintText>
        <SendToWatch
          v-if="route"
          class="wide-btn"
          :name="routeName"
          :points="route.points"
        />
        <div class="step-main">
          <AppButton @click="downloadGpx(false)">
            <AppIcon name="download" /> GPX
          </AppButton>
          <AppButton
            v-if="canShare"
            @click="downloadGpx(true)"
          >
            Delen
          </AppButton>
          <AppButton
            :variant="session ? undefined : 'primary'"
            @click="make(true)"
          >
            Andere routes
          </AppButton>
        </div>
      </template>
    </div>
    </div>
  </section>
</template>
