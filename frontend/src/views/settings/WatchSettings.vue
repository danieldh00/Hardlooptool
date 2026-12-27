<script setup lang="ts">
import { onMounted, ref } from 'vue'

import { messageOf } from '@/api/errors'
import { fetchWatchFeed, shareWatchFeed, startWatchFeed, stopWatchFeed, type WatchFeed } from '@/api/people'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import HintText from '@/components/ui/HintText.vue'
import ListRow from '@/components/ui/ListRow.vue'
import { showToast } from '@/composables/useAppState'
import { ask } from '@/composables/useAsk'
import { formatDate, formatTime } from '@/domain/app-data'
import { session } from '@/session'

/** Settings > "Apple Watch": receive the own trainings through Apple's Shortcuts app on the iPhone, and share them or not. */
const feed = ref<WatchFeed | null>(null)
const failed = ref(false)
const busy = ref(false)
/** Shown once, right after switching on. */
const token = ref('')
const address = `${location.origin}/api/people/receive`
const FIELDS = [
  ['hr', 'hartslag', 'Waarde'],
  ['hr_time', 'hartslag', 'Begindatum'],
  ['hr_source', 'hartslag', 'Bron'],
  ['km', 'afstand', 'Waarde'],
  ['km_time', 'afstand', 'Begindatum'],
  ['km_source', 'afstand', 'Bron'],
] as const

async function load(): Promise<void> {
  if (!session.user) return
  try {
    feed.value = await fetchWatchFeed()
    failed.value = false
  } catch {
    failed.value = true
  }
}
onMounted(() => void load())

async function change(action: () => Promise<WatchFeed>, failure: string): Promise<void> {
  busy.value = true
  try {
    feed.value = await action()
    token.value = feed.value.token ?? ''
  } catch (error) {
    showToast(messageOf(error, failure))
  } finally {
    busy.value = false
  }
}
async function start(): Promise<void> {
  if (feed.value?.active && !(await ask({ title: 'Nieuwe sleutel maken?', text: 'De oude werkt dan niet meer. Zet de nieuwe in de opdracht op de iPhone.', yes: 'Nieuwe sleutel' }))) return
  await change(startWatchFeed, 'Aanzetten lukte niet')
}
async function stop(): Promise<void> {
  if (!(await ask({ title: 'Ontvangen uitzetten?', text: 'Trainingen die al binnen zijn blijven staan.', yes: 'Uitzetten', danger: true }))) return
  await change(stopWatchFeed, 'Uitzetten lukte niet')
}
async function share(shared: boolean): Promise<void> {
  const secret = token.value
  await change(() => shareWatchFeed(shared), 'Wijzigen lukte niet')
  token.value = secret
}

async function copy(text: string, done: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    showToast(done)
  } catch {
    showToast('Kopiëren lukte niet')
  }
}
</script>

<template>
  <div class="watch-info">
    <HintText v-if="!session.user">
      Log in om een Apple Watch te koppelen.
    </HintText>
    <HintText v-else-if="failed">
      Status niet beschikbaar (offline?).
    </HintText>
    <HintText v-else-if="!feed">
      Status ophalen…
    </HintText>
    <template v-else>
      <p>Voor wie de Apple Watch draagt. Na een training stuurt de iPhone waar de Watch bij hoort de hartslag en afstand naar dit account. Ze tellen niet mee in de gedeelde cijfers en schema's.</p>
      <p
        v-if="feed.lastReceivedAt"
        class="watch-last"
      >
        Laatst ontvangen: {{ formatDate(Date.parse(feed.lastReceivedAt)) }} om {{ formatTime(Date.parse(feed.lastReceivedAt)) }}. {{ feed.lastResult }}
      </p>
      <p
        v-else-if="feed.active"
        class="watch-last"
      >
        Staat aan. Er is nog niets ontvangen.
      </p>
      <ListRow
        type="checkbox"
        :model-value="feed.shared"
        label="Mijn trainingen delen"
        hint="Het andere account ziet dan je trainingen, met hartslag, geschatte maximale hartslag en een getekende man of vrouw, naast die van zichzelf. Uitzetten kan altijd."
        @update:model-value="(value) => share(Boolean(value))"
      />
      <div
        v-if="token"
        class="watch-token"
      >
        <h2>Jouw sleutel</h2>
        <code>{{ token }}</code>
        <HintText>Je ziet hem alleen nu. Hij moet in de opdracht op de iPhone; geef hem verder aan niemand.</HintText>
        <ActionRow>
          <AppButton
            variant="primary"
            @click="copy(token, 'Sleutel gekopieerd')"
          >
            Sleutel kopiëren
          </AppButton>
        </ActionRow>
      </div>
      <ActionRow>
        <AppButton
          :variant="feed.active ? undefined : 'primary'"
          :disabled="busy"
          @click="start"
        >
          {{ feed.active ? 'Nieuwe sleutel' : 'Aanzetten' }}
        </AppButton>
        <AppButton
          v-if="feed.active"
          :disabled="busy"
          @click="stop"
        >
          Uitzetten
        </AppButton>
        <AppButton to="/samen">
          Trainingen bekijken
        </AppButton>
      </ActionRow>

      <h2>Eén keer instellen op de iPhone</h2>
      <p>Open de app Opdrachten en maak een nieuwe opdracht met de naam Watch naar app. De namen kunnen per iOS-versie iets verschillen.</p>
      <ol class="watch-steps">
        <li>Zoek de taak voor gezondheidsmetingen (<em>Find Health Samples</em>). Kies als type <b>Hartslag</b>, als filter <b>Begindatum is in de laatste 3 dagen</b>, sorteer op <b>Begindatum</b>, zonder limiet.</li>
        <li>Voeg dezelfde taak nog een keer toe, nu met het type <b>Loop- en hardloopafstand</b>, eenheid km.</li>
        <li>
          Voeg <b>Haal inhoud van URL op</b> toe. Vul dit adres in, kies bij Toon meer de methode <b>POST</b> en als aanvraagtekst <b>JSON</b>.
          <code>{{ address }}</code>
          <AppButton
            size="small"
            @click="copy(address, 'Adres gekopieerd')"
          >
            Adres kopiëren
          </AppButton>
        </li>
        <li>
          Voeg deze velden toe, allemaal van het soort Tekst. Kies per veld de metingen uit stap 1 of 2, tik erop en kies het onderdeel.
          <table>
            <thead>
              <tr>
                <th scope="col">
                  Veld
                </th><th scope="col">
                  Metingen
                </th><th scope="col">
                  Onderdeel
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><code>token</code></td><td colspan="2">
                  je sleutel
                </td>
              </tr>
              <tr
                v-for="[field, samples, part] in FIELDS"
                :key="field"
              >
                <td><code>{{ field }}</code></td><td>{{ samples }}</td><td>{{ part }}</td>
              </tr>
            </tbody>
          </table>
        </li>
        <li>Zet bij de twee velden met Begindatum de datumnotatie op <b>ISO 8601</b>, met tijd.</li>
        <li>Voer de opdracht één keer uit en geef toestemming voor Gezondheid en het adres. Hierboven staat daarna wat er is ontvangen.</li>
        <li>Maak bij Automatisering een nieuwe: <b>Apple Watch-work-out</b>, willekeurige work-out, bij <b>Einde</b>, <b>Voer direct uit</b>, en laat die de opdracht uitvoeren.</li>
        <li>Maak er nog een: <b>App</b>, kies een app die je elke dag opent, bij <b>Wordt geopend</b>, <b>Voer direct uit</b>, met dezelfde opdracht. Een vergrendelde iPhone kan Gezondheid niet lezen; dit haalt de training dan alsnog op. Dubbel sturen kan geen kwaad.</li>
      </ol>
      <HintText>Neem trainingen op met Apple's eigen app Work-out op de Watch. Trainingen die Garmin of Strava in Gezondheid zetten worden overgeslagen, net als alles van voor het aanzetten.</HintText>
    </template>
  </div>
</template>

<style scoped>
.watch-info h2 { margin: 34px 0 8px; }
.watch-info code { overflow-wrap: anywhere; }
.watch-token code, .watch-steps > li > code { display: block; margin: 8px 0; padding: 12px; background: var(--panel); }
.watch-steps { margin: 0; padding-left: 1.3em; }
.watch-steps > li { margin: 0 0 16px; padding-left: 4px; }
.watch-steps table { width: 100%; margin-top: 10px; }
.watch-steps th { text-align: left; }
</style>
