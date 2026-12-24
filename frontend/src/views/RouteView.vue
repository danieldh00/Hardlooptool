<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'

import { type Coverage, describeDiagnose, diagnoseRoads, fetchCoverage, fetchRoadsComplete, startWarm, warmStatus, warmStep, type WarmStatus } from '@/api/roads'
import AppButton from '@/components/ui/AppButton.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import FormField from '@/components/ui/FormField.vue'
import HintText from '@/components/ui/HintText.vue'
import SelectField from '@/components/ui/SelectField.vue'
import SheetPanel from '@/components/ui/SheetPanel.vue'
import StatTile from '@/components/ui/StatTile.vue'
import ScreenScene from '@/components/ScreenScene.vue'
import ListRow from '@/components/ui/ListRow.vue'
import { showToast } from '@/composables/useAppState'
import * as RoutePlan from '@/domain/routeplan'
import { Store } from '@/domain/storage'
import RouteMap from '@/views/route/RouteMap.vue'
import WarmMap from '@/views/route/WarmMap.vue'
import { routeState } from '@/views/route/state'

/** "Route": loops from a start point with street lighting as the main criterion. */
const state = routeState

const stored = Store.settings()
const prefs = reactive<RoutePlan.RoutePrefs>({ ...RoutePlan.DEFAULT_PREFS, ...(stored.routePrefs as Partial<RoutePlan.RoutePrefs> | null) })
const startName = ref(stored.routeStart?.name ?? '')
const km = ref<string | number>(prefs.km)
const status = ref('')
/** Preload of a large area around the start into the server cache. */
const warmKm = ref<string | number>(stored.routeWarmKm ?? 20)
const warming = ref(false)
/** Centre of the preload circle and what the server cache already holds around it. */
const warmCenter = ref<RoutePlan.LatLon | null>(stored.routeStart ? { lat: stored.routeStart.lat, lon: stored.routeStart.lon } : null)
const coverage = ref<Coverage | null>(null)
const warmRadiusKm = computed(() => Math.min(20, Math.max(2, Number(String(warmKm.value).replace(',', '.')) || 20)))
const sheet = ref(false)
const box = ref<HTMLElement | null>(null)
const boxWidth = ref(340)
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
  desktop.value = window.innerWidth >= 900
}
onMounted(() => {
  void loadCoverage()
  void warmStatus().then((now) => {
    if (now.state === 'running') { showWarm(now); void pollWarm() } else if (now.state === 'failed') showWarm(now)
  }).catch(() => undefined)
  measure()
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
const hasDoubled = computed(() => (route.value?.doubled.length ?? 0) > 0)
const notes = computed(() => {
  const st = route.value?.stats
  if (!st) return ''
  const parts = [`${pct(st.overlap)} dubbel gelopen`]
  if (st.unpaved > 0.01) parts.push(`${pct(st.unpaved)} onverhard`)
  if (st.busy > 0.01) parts.push(`${pct(st.busy)} drukke weg`)
  return `${parts.join(' · ')}. Verlichting komt uit OpenStreetMap en ontbreekt soms; loop de eerste keer met daglicht of controleer de route.`
})

function readPrefs(): RoutePlan.RoutePrefs {
  const value = Number(String(km.value).replace(',', '.'))
  return { ...prefs, km: Math.min(30, Math.max(2, value || 8)) }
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

/** How long the server may take before the browser also asks OpenStreetMap directly (a warm cache answers well within this). */
const DIRECT_AFTER_MS = 4000

/**
 * Roads from the shared server cache. When the cache is cold (the server answers "still filling"), slow or failing, the browser
 * asks Overpass directly at the same time and the first answer wins; the server keeps filling its cache in the background.
 */
async function loadWays(start: RoutePlan.LatLon, radius: number): Promise<RoutePlan.Way[]> {
  let direct: Promise<RoutePlan.Way[]> | null = null
  let release: () => void = () => undefined
  const gate = new Promise<RoutePlan.Way[]>((resolve, reject) => {
    release = () => {
      direct ??= RoutePlan.fetchAreaDirect(start, radius)
      direct.then(resolve, reject)
    }
  })
  const timer = window.setTimeout(release, DIRECT_AFTER_MS)
  const server = fetchRoadsComplete(start.lat, start.lon, radius, (pending) => {
    status.value = `Wegen ophalen, nog ${String(pending)} gebied${pending === 1 ? '' : 'en'}…`
    release()
  }).then((answer) => answer.ways)
  server.catch(() => {
    status.value = 'Wegen ophalen via de server lukte niet, direct proberen…'
    release()
  })
  try {
    return await Promise.any([server, gate])
  } catch (error) {
    throw error instanceof AggregateError ? error.errors[error.errors.length - 1] : error
  } finally {
    window.clearTimeout(timer)
  }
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
  geen: 'Geen passend rondje gevonden. Probeer een andere afstand of ruimere voorkeuren.',
}

async function make(again: boolean): Promise<void> {
  if (state.busy) return
  const now = readPrefs()
  Store.saveSettings({ routePrefs: { ...now } })
  state.busy = true
  try {
    status.value = 'Startpunt zoeken…'
    const start = await find()
    if (!start) {
      status.value = 'Vul een startadres in of tik op de locatieknop.'
      return
    }
    status.value = 'Wegen ophalen uit OpenStreetMap…'
    const radius = Math.min(6000, Math.max(1500, now.km * 450))
    const graphKey = JSON.stringify([start.lat, start.lon, Math.round(radius / 500), now.lit, now.forestPaths, now.pavedOnly, now.avoidBusy])
    let ways: RoutePlan.Way[] | null = null
    if (state.graphKey !== graphKey) {
      state.graph = null
      ways = await loadWays(start, radius)
      state.graph = RoutePlan.buildGraph(ways, now)
      state.graphKey = graphKey
    }
    if (!state.graph) return
    state.seed = again ? state.seed + 1 : 1
    const progress = (done: number): void => { status.value = `Routes uitrekenen… ${String(Math.round(done * 100))}%` }
    /** Loops for the roads: with "only lit" and no result, once more with unlit roads allowed but costly. */
    const solve = async (graph: RoutePlan.Graph, roads: RoutePlan.Way[] | null): Promise<{ routes: RoutePlan.Route[]; error: RoutePlan.RouteError | null; relaxed: boolean }> => {
      const first = await RoutePlan.generateLoops(graph, start, now.km, { seed: state.seed, onProgress: progress })
      if (!first.error || now.lit !== 'strict') return { ...first, relaxed: false }
      // No lit loop of this length, no lit road near the start or no connected lit network.
      status.value = 'Geen verlicht rondje vanaf dit startpunt, ruimere zoekopdracht…'
      const relaxedWays = roads ?? await loadWays(start, radius)
      const second = await RoutePlan.generateLoops(RoutePlan.buildGraph(relaxedWays, { ...now, lit: 'prefer' }), start, now.km, { seed: state.seed, onProgress: progress })
      return { ...second, relaxed: second.routes.length > 0 }
    }
    let { routes, error, relaxed } = await solve(state.graph, ways)
    if ((error === 'netwerk' || error === 'start') && !relaxed) {
      // The server's road data gave no usable network: ask OpenStreetMap directly (own browser cache) before giving up.
      status.value = 'Wegenkaart van de server onbruikbaar, direct bij OpenStreetMap proberen…'
      ways = await RoutePlan.fetchAreaDirect(start, radius)
      state.graph = RoutePlan.buildGraph(ways, now)
      ;({ routes, error, relaxed } = await solve(state.graph, ways))
    }
    if (relaxed) state.graphKey = ''
    state.routes = routes
    state.index = 0
    state.view = null
    if (error === 'start') {
      ways ??= await loadWays(start, radius)
      const near = RoutePlan.nearestWayDistance(ways, start)
      status.value = near === null
        ? 'Rond dit startpunt zijn geen wegen gevonden. Controleer het adres.'
        : `Het dichtstbijzijnde pad ligt ${km1(near)} km van je startpunt${start.name ? ` (${start.name})` : ''}. Controleer het adres of tik op de locatieknop.`
      return
    }
    status.value = relaxed
      ? `Geen rondje van ${String(now.km)} km met alleen verlichte wegen (OpenStreetMap kent te weinig verlichte wegen rond je start). Dit zijn de beste routes met zo veel mogelijk verlichting; het rood is onverlicht.`
      : error ? MESSAGES[error] : ''
  } catch {
    status.value = 'Wegenkaart ophalen lukte niet: de server en OpenStreetMap gaven geen volledig antwoord. Wat al binnen is blijft bewaard, dus opnieuw proberen gaat sneller.'
  } finally {
    state.busy = false
    measure()
  }
}

function pick(index: number): void {
  state.index = index
  state.view = null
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
  const name = `Rondje ${label} km`
  const file = new File([RoutePlan.toGpx(current, name)], `rondje-${label.replace(',', '-')}km.gpx`, { type: 'application/gpx+xml' })
  if (share && canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name })
    } catch {
      /* cancelled */
    }
    return
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => { URL.revokeObjectURL(url) }, 10000)
}
</script>

<template>
  <section class="route">
    <ScreenScene
      sport="run"
      title="Route"
    >
      Rondje vanaf je startpunt
      <strong>{{ String(km).replace('.', ',') }} km {{ prefs.lit === 'strict' ? 'over verlichte wegen' : 'om te lopen' }}</strong>
    </ScreenScene>
    <div class="route-layout">
    <div class="route-side">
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
      <div class="step-main">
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
      :width="Math.min(boxWidth, 600)"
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
          @toggle-big="toggleBig"
        />
        <ul class="route-legend">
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
            :value="pct(route.stats.litYes + route.stats.litAssumed)"
            :label="`verlicht (${pct(route.stats.litYes)} bevestigd)`"
          />
          <StatTile
            :value="pct(route.stats.litDark)"
            label="donker"
          />
        </div>
        <HintText>{{ notes }}</HintText>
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
            variant="primary"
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
