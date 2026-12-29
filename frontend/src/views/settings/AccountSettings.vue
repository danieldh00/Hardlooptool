<script setup lang="ts">
import { RouterLink } from 'vue-router'

import AppIcon from '@/components/ui/AppIcon.vue'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import HintText from '@/components/ui/HintText.vue'
import SubHeading from '@/components/ui/SubHeading.vue'

/** Settings > "Beheer en API-toegang": the admin password and the API screens. The own password is under "Jouw account". */
</script>

<template>
  <HintText>
    Het beheerderswachtwoord beschermt de API-toegang en het bijwerken van de server. Inloggen doe je met het wachtwoord van je account; dat wijzig je bij <RouterLink to="/settings/inloggen">Jouw account</RouterLink>.
  </HintText>
  <ActionRow>
    <AppButton to="/settings/api">
      <AppIcon name="lock" /> Beheerderswachtwoord
    </AppButton>
  </ActionRow>
  <SubHeading>Koppelingen / API-toegang</SubHeading>
  <HintText>
    Tokens voor je dashboard (admin-API) aanmaken, intrekken en roteren, en de koppeling testen. Vraagt het beheerderswachtwoord.
  </HintText>
  <ActionRow>
    <AppButton to="/settings/api">
      <AppIcon name="key" /> API-toegang
    </AppButton>
    <AppButton to="/settings/koppeling">
      <AppIcon name="plug" /> Koppeling testen
    </AppButton>
  </ActionRow>
</template>
