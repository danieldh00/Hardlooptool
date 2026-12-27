<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { messageOf } from '@/api/errors'
import { chooseWatchReceiver, describeWatchReceiver, fetchWatchFeed, shareWatchFeed, startWatchFeed, stopWatchFeed, type WatchFeed } from '@/api/people'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import HintText from '@/components/ui/HintText.vue'
import ListRow from '@/components/ui/ListRow.vue'
import SelectField from '@/components/ui/SelectField.vue'
import { showToast } from '@/composables/useAppState'
import { ask } from '@/composables/useAsk'
import { formatDate, formatTime } from '@/domain/app-data'
import { session } from '@/session'

import WatchPerson from './WatchPerson.vue'

/** Settings > "Apple Watch": receive trainings through Apple's Shortcuts app on the iPhone, for yourself or another account, and share your own or not. */
const feed = ref<WatchFeed | null>(null)
const failed = ref(false)
const busy = ref(false)
/** Shown once, right after switching on. */
const token = ref('')
const address = `${location.origin}/api/people/receive`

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
/** The key stays on screen: it is shown only once. */
async function adjust(action: () => Promise<WatchFeed>, done = ''): Promise<void> {
  const [secret, before] = [token.value, feed.value]
  await change(action, 'Wijzigen lukte niet')
  token.value = secret
  if (done && feed.value !== before) showToast(done)
}

const receivers = computed(() => (feed.value?.people ?? []).map(({ id, name }) => ({ value: id, label: id === session.user?.id ? `${name} (jij)` : name })))
/** Someone else set up the Watch for this account: then there is nothing to do here. */
const arranged = computed(() => Boolean(feed.value?.senders.length) && !feed.value?.active)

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
      <p v-if="arranged">
        {{ feed.senders.join(' en ') }} stuurt trainingen van de Apple Watch naar jouw account. Je hoeft hier niets voor te doen.
      </p>
      <template v-else>
        <p>Na een training met de Apple Watch stuurt de iPhone waar hij bij hoort de route, hartslag en afstand hierheen. Kies zelf van wie ze zijn. Ze tellen niet mee in de gedeelde cijfers en schema's.</p>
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
        <SelectField
          v-if="receivers.length > 1"
          :model-value="feed.receiver"
          label="De trainingen zijn van"
          name="receiver"
          :options="receivers"
          :disabled="busy"
          @update:model-value="(id) => adjust(() => chooseWatchReceiver(String(id)))"
        />
        <HintText v-if="receivers.length > 1">
          Geldt voor trainingen die hierna beginnen. De sleutel en de opdracht blijven hetzelfde.
          <template v-if="feed.other">
            {{ feed.other.shared ? `Jij ziet de trainingen van ${feed.other.name} bij Samen.` : `${feed.other.name} deelt nu niet, dus jij ziet de trainingen niet. Delen gaat aan in het account van ${feed.other.name}, op deze pagina.` }}
          </template>
        </HintText>
        <HintText v-else>
          Zijn de trainingen van iemand anders? Maak dan eerst een account voor diegene bij Meer, Accounts.
        </HintText>
      </template>
      <ListRow
        v-if="!feed.other || feed.shared"
        type="checkbox"
        :model-value="feed.shared"
        label="Mijn trainingen delen"
        hint="Het andere account ziet dan je trainingen, met route, hartslag, geschatte maximale hartslag en een getekende man of vrouw, naast die van zichzelf. Uitzetten kan altijd."
        @update:model-value="(value) => adjust(() => shareWatchFeed(Boolean(value)))"
      />
      <WatchPerson
        v-if="feed.other"
        :key="feed.receiver"
        :person="feed.other"
        :busy="busy"
        @save="(details) => adjust(() => describeWatchReceiver(details), 'Opgeslagen')"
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
      <AppButton
        v-if="arranged"
        to="/samen"
      >
        Trainingen bekijken
      </AppButton>
      <template v-else>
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
        <ol class="watch-steps">
          <li>
            Installeer de gratis app WorkoutGPX. Open hem één keer en geef toegang tot work-outs, routes en hartslag. Hij maakt van een training een bestand met de route.
            <AppButton
              size="small"
              href="https://apps.apple.com/nl/app/workoutgpx/id6743941036"
            >
              WorkoutGPX in de App Store
            </AppButton>
          </li>
          <li>Maak in de app Opdrachten een nieuwe opdracht met de naam Watch naar app. Voeg als eerste de taak van WorkoutGPX toe: <b>Exporteer laatste training van het type</b>. Laat het trainingstype leeg.</li>
          <li>
            Voeg <b>Haal inhoud van URL op</b> toe. Vul dit adres in, kies bij Toon meer de methode <b>POST</b> en zet <b>Vraag om hoofdtekst</b> van JSON op <b>Vorm</b> (soms Formulier). Pas daarna kun je een bestand als veld kiezen. Laat <b>Kopteksten</b> leeg: een regel daar geeft de fout dat de netwerkverbinding is verbroken.
            <code class="watch-address">{{ address }}</code>
            <AppButton
              size="small"
              @click="copy(address, 'Adres gekopieerd')"
            >
              Adres kopiëren
            </AppButton>
          </li>
          <li>Voeg een veld toe van het soort <b>Tekst</b>: naam <code>token</code>, waarde je sleutel.</li>
          <li>Voeg een veld toe van het soort <b>Bestand</b>: naam <code>gpx</code>, waarde de uitkomst van WorkoutGPX. Het veld kan leeg lijken, ook als het gevuld is.</li>
          <li>Voer de opdracht één keer uit en geef toestemming voor het adres. Hierboven staat daarna wat er is ontvangen. Een training van voor het aanzetten, of van voor je keuze bij wie ze horen, telt niet mee.</li>
          <li>Maak bij Automatisering een nieuwe: <b>Apple Watch-work-out</b>, willekeurige work-out, bij <b>Einde</b>, <b>Voer direct uit</b>, en laat die de opdracht uitvoeren.</li>
          <li>Maak er nog een: <b>App</b>, kies een app die je elke dag opent, bij <b>Wordt geopend</b>, <b>Voer direct uit</b>, met dezelfde opdracht. Een vergrendelde iPhone kan Gezondheid niet lezen; dit haalt de laatste training dan alsnog op. Dubbel sturen kan geen kwaad.</li>
        </ol>
        <HintText>Neem trainingen op met Apple's eigen app Work-out op de Watch, buiten. Zonder GPS is er geen route en komt de training niet binnen. De namen in Opdrachten kunnen per iOS-versie iets verschillen.</HintText>
      </template>
    </template>
  </div>
</template>

<style scoped>
.watch-info h2 { margin: 34px 0 8px; }
.watch-info code { overflow-wrap: anywhere; }
.watch-token code, .watch-address { display: block; margin: 8px 0; padding: 12px; background: var(--panel); }
.watch-steps { margin: 0; padding-left: 1.3em; }
.watch-steps .btn { margin-top: 8px; }
.watch-steps > li { margin: 0 0 16px; padding-left: 4px; }
</style>
