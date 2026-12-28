<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, type Component } from 'vue'
import { useRoute } from 'vue-router'

import AppButton from '@/components/ui/AppButton.vue'
import HintText from '@/components/ui/HintText.vue'
import BackLink from '@/components/ui/BackLink.vue'
import ActionRow from '@/components/ui/ActionRow.vue'
import ListRow from '@/components/ui/ListRow.vue'
import { online } from '@/composables/useAppState'
import { useSetting } from '@/composables/useSetting'
import { whenIdle } from '@/router/preload'
import { session } from '@/session'


/** "Instellingen": a hub with groups of links and one sub page per topic (`#/settings/<page>`). */
const route = useRoute()

/** Each sub page loads on its own, so the list itself does not wait for twelve forms. */
const loaders = {
  AccountSettings: () => import('./settings/AccountSettings.vue'),
  AccountsSettings: () => import('./settings/AccountsSettings.vue'),
  AgendaSettings: () => import('./settings/AgendaSettings.vue'),
  AthleteSettings: () => import('./settings/AthleteSettings.vue'),
  DisplaySettings: () => import('./settings/DisplaySettings.vue'),
  ExportSettings: () => import('./settings/ExportSettings.vue'),
  HealthSettings: () => import('./settings/HealthSettings.vue'),
  PushSettings: () => import('./settings/PushSettings.vue'),
  SignInSettings: () => import('./settings/SignInSettings.vue'),
  SignalsSettings: () => import('./settings/SignalsSettings.vue'),
  StravaSettings: () => import('./settings/StravaSettings.vue'),
  GarminSettings: () => import('./settings/GarminSettings.vue'),
  WatchSettings: () => import('./settings/WatchSettings.vue'),
  TogetherSettings: () => import('./settings/TogetherSettings.vue'),
  VersionSettings: () => import('./settings/VersionSettings.vue'),
  WeatherSettings: () => import('./settings/WeatherSettings.vue'),
}
const AccountSettings = defineAsyncComponent(loaders.AccountSettings)
const AccountsSettings = defineAsyncComponent(loaders.AccountsSettings)
const AgendaSettings = defineAsyncComponent(loaders.AgendaSettings)
const AthleteSettings = defineAsyncComponent(loaders.AthleteSettings)
const DisplaySettings = defineAsyncComponent(loaders.DisplaySettings)
const ExportSettings = defineAsyncComponent(loaders.ExportSettings)
const HealthSettings = defineAsyncComponent(loaders.HealthSettings)
const PushSettings = defineAsyncComponent(loaders.PushSettings)
const SignInSettings = defineAsyncComponent(loaders.SignInSettings)
const SignalsSettings = defineAsyncComponent(loaders.SignalsSettings)
const StravaSettings = defineAsyncComponent(loaders.StravaSettings)
const GarminSettings = defineAsyncComponent(loaders.GarminSettings)
const WatchSettings = defineAsyncComponent(loaders.WatchSettings)
const TogetherSettings = defineAsyncComponent(loaders.TogetherSettings)
const VersionSettings = defineAsyncComponent(loaders.VersionSettings)
const WeatherSettings = defineAsyncComponent(loaders.WeatherSettings)
/** Fetch them once the list is on screen, so a tap does not wait for the network. */
onMounted(() => {
  whenIdle(() => {
    for (const load of Object.values(loaders)) load().catch(() => undefined)
  })
})

const weatherPlace = useSetting('weatherPlace')

interface Page {
  title: string
  group: string
  hint: string
  component: Component
  note?: boolean
}
const pages = computed<Record<string, Page>>(() => ({
  atleet: { title: 'Jouw atleet', group: 'Instellingen', hint: 'lengte, gewicht, leeftijd', component: AthleteSettings },
  samen: { title: 'Samen lopen', group: 'Instellingen', hint: 'wie loopt mee, welk tempo', component: TogetherSettings },
  weergave: { title: 'Weergave', group: 'Instellingen', hint: 'kleuren, verbergen', component: DisplaySettings },
  signalen: { title: 'Signalen en geluid', group: 'Instellingen', hint: 'piepjes, spraak, trillen', component: SignalsSettings },
  weer: { title: 'Weer', group: 'Instellingen', hint: weatherPlace.value ? weatherPlace.value.name : 'kies een plaats', component: WeatherSettings },
  strava: { title: 'Strava', group: 'Koppelingen', hint: 'trainingen ophalen', component: StravaSettings },
  garmin: { title: 'Garmin-sleutel', group: 'Koppelingen', hint: 'horloge koppelen', component: GarminSettings },
  watch: { title: 'Apple Watch', group: 'Koppelingen', hint: 'trainingen ontvangen, delen', component: WatchSettings },
  health: { title: 'Apple Health', group: 'Koppelingen', hint: 'oude trainingen inlezen', component: HealthSettings },
  meldingen: { title: 'Meldingen', group: 'Planning', hint: 'op dit toestel', component: PushSettings },
  agenda: { title: 'Agenda', group: 'Planning', hint: 'Microsoft 365, iCal', component: AgendaSettings },
  inloggen: { title: 'Jouw account', group: 'Account', hint: 'wachtwoord, uitloggen', component: SignInSettings },
  accounts: { title: 'Accounts', group: 'Account', hint: 'iemand toevoegen', component: AccountsSettings },
  account: { title: 'Beheer en API-toegang', group: 'Account', hint: '', component: AccountSettings, note: true },
  versie: { title: 'Versie en updates', group: 'Account', hint: '', component: VersionSettings, note: true },
  export: { title: 'Excel-export', group: 'Account', hint: '', component: ExportSettings, note: true },
}))

/** The screens without a tab of their own. */
const screens: { to: string; title: string; hint: string }[] = [
  { to: '/pas', title: 'Pas', hint: 'stappen per minuut' },
  { to: '/samen', title: 'Samen', hint: 'trainingen naast elkaar' },
  { to: '/inzicht', title: 'Inzicht', hint: 'log, vorm, doelen' },
  { to: '/progress', title: 'Progressie', hint: 'records, tempo' },
  { to: '/coach', title: 'Coach', hint: 'tempo\'s, zones, schema' },
  { to: '/route', title: 'Route', hint: 'rondje maken' },
  { to: '/week', title: 'Week', hint: 'trainingsdagen kiezen' },
  { to: '/garmin', title: 'Garmin', hint: 'trainingen, slaap, HRV' },
]

const key = computed(() => (typeof route.params.page === 'string' && route.params.page in pages.value ? route.params.page : null))
const page = computed(() => (key.value ? pages.value[key.value] : undefined))
const hub = computed(() => {
  const rows: ({ group: string } | { key: string; page: Page })[] = []
  let last = ''
  for (const [id, info] of Object.entries(pages.value)) {
    if (info.group !== last) {
      rows.push({ group: info.group })
      last = info.group
    }
    rows.push({ key: id, page: info })
  }
  return rows
})
</script>

<template>
  <section class="settings">
    <template v-if="page">
      <BackLink to="/settings">
        Meer
      </BackLink>
      <h1 class="page-title">
        {{ page.title }}
      </h1>
      <component :is="page.component" />
    </template>
    <template v-else>
      <h1 class="page-title">
        Meer
      </h1>
      <nav
        class="screens"
        aria-label="Meer schermen"
      >
        <ListRow
          v-for="screen in screens"
          :key="screen.to"
          v-bind="screen"
        />
      </nav>
      <template
        v-for="row in hub"
        :key="'group' in row ? row.group : row.key"
      >
        <div
          v-if="'group' in row"
          class="settings-group"
        >
          {{ row.group }}
        </div>
        <ListRow
          v-else
          :to="`/settings/${row.key}`"
          :title="row.page.title"
          :hint="row.page.hint"
        />
      </template>
    </template>
    <template v-if="!page || page.note">
      <template v-if="!session.user && session.loaded">
        <h3>Account</h3>
        <HintText>Niet ingelogd: je trainingen worden niet tussen je toestellen gedeeld.</HintText>
        <ActionRow>
          <AppButton
            variant="primary"
            to="/login"
          >
            Inloggen
          </AppButton>
        </ActionRow>
      </template>
      <template v-else-if="!online || !session.user">
        <h3>Account</h3>
        <HintText>Offline: wijzigingen worden automatisch gesynchroniseerd zodra er weer verbinding is.</HintText>
      </template>
    </template>
  </section>
</template>
