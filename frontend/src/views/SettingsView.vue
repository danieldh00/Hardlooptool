<script setup lang="ts">
import { computed, type Component } from 'vue'
import { useRoute } from 'vue-router'

import AppButton from '@/components/ui/AppButton.vue'
import BackLink from '@/components/ui/BackLink.vue'
import HintText from '@/components/ui/HintText.vue'
import ActionRow from '@/components/ui/ActionRow.vue'
import ListRow from '@/components/ui/ListRow.vue'
import { online } from '@/composables/useAppState'
import { useSetting } from '@/composables/useSetting'
import { session } from '@/session'

import AccountSettings from './settings/AccountSettings.vue'
import AgendaSettings from './settings/AgendaSettings.vue'
import AthleteSettings from './settings/AthleteSettings.vue'
import DisplaySettings from './settings/DisplaySettings.vue'
import ExportSettings from './settings/ExportSettings.vue'
import HealthSettings from './settings/HealthSettings.vue'
import PushSettings from './settings/PushSettings.vue'
import SignalsSettings from './settings/SignalsSettings.vue'
import StravaSettings from './settings/StravaSettings.vue'
import GarminSettings from './settings/GarminSettings.vue'
import VersionSettings from './settings/VersionSettings.vue'
import WeatherSettings from './settings/WeatherSettings.vue'

/** "Instellingen": a hub with groups of links and one sub page per topic (`#/settings/<page>`). */
const route = useRoute()
const weatherPlace = useSetting('weatherPlace')

interface Page {
  icon: string
  title: string
  group: string
  hint: string
  component: Component
  note?: boolean
}
const pages = computed<Record<string, Page>>(() => ({
  atleet: { icon: 'body', title: 'Jouw atleet', group: 'Training', hint: 'Man of vrouw, lengte, beenlengte, geboortejaar', component: AthleteSettings },
  weergave: { icon: 'palette', title: 'Weergave', group: 'Training', hint: 'Kleurthema van de app', component: DisplaySettings },
  signalen: { icon: 'volume', title: 'Signalen en geluid', group: 'Training', hint: 'Piepjes, spraak, trillen, scherm uit', component: SignalsSettings },
  weer: { icon: 'cloud', title: 'Weer', group: 'Training', hint: weatherPlace.value ? weatherPlace.value.name : 'Nog geen plaats', component: WeatherSettings },
  strava: { icon: 'activity', title: 'Strava', group: 'Koppelingen', hint: 'Loopjes automatisch ophalen', component: StravaSettings },
  garmin: { icon: 'activity', title: 'Garmin', group: 'Koppelingen', hint: 'Persoonlijke API-sleutel', component: GarminSettings },
  health: { icon: 'heart', title: 'Apple Health import', group: 'Koppelingen', hint: 'Oude loopjes importeren', component: HealthSettings },
  meldingen: { icon: 'bell', title: 'Meldingen', group: 'Planning en meldingen', hint: 'Pushmeldingen op dit toestel', component: PushSettings },
  agenda: { icon: 'calendar', title: 'Agenda', group: 'Planning en meldingen', hint: 'Abonneerlink en Microsoft 365', component: AgendaSettings },
  account: { icon: 'lock', title: 'Wachtwoord en API-toegang', group: 'Account en data', hint: 'Inloggen, tokens, koppeling testen', component: AccountSettings, note: true },
  versie: { icon: 'download', title: 'Versie en updates', group: 'Account en data', hint: 'Welke versie draait, nu bijwerken', component: VersionSettings, note: true },
  export: { icon: 'download', title: 'Exporteren naar Excel', group: 'Account en data', hint: 'Geschiedenis en planning', component: ExportSettings, note: true },
}))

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
        ‹ Instellingen
      </BackLink>
      <h2>{{ page.title }}</h2>
      <component :is="page.component" />
    </template>
    <template v-else>
      <h2>Instellingen</h2>
      <HintText>Piepjes, weer en dit toestel gelden alleen hier; koppelingen en meldingen horen bij je account.</HintText>
      <div class="settings-group">
        Overzicht
      </div>
      <ListRow
        to="/history"
        icon="history"
        title="Geschiedenis"
        hint="Alle loopjes en je dagboek"
      />
      <ListRow
        to="/coach"
        icon="coach"
        title="Coach"
        hint="Zones, doel en schema op maat"
      />
      <ListRow
        to="/route"
        icon="route"
        title="Routes maken"
        hint="Rondje van huis, met verlichting en GPX"
      />
      <ListRow
        to="/progress"
        icon="chart"
        title="Progressie"
        hint="Records en tempo bij gelijke hartslag"
      />
      <ListRow
        to="/week"
        icon="plan"
        title="Weekplanning"
        hint="Dagen en tijden voor deze week"
      />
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
          :icon="row.page.icon"
          :title="row.page.title"
          :hint="row.page.hint"
        />
      </template>
    </template>
    <template v-if="!page || page.note">
      <template v-if="!session.user">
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
      <template v-else-if="!online">
        <h3>Account</h3>
        <HintText>Offline: wijzigingen worden automatisch gesynchroniseerd zodra er weer verbinding is.</HintText>
      </template>
    </template>
  </section>
</template>
