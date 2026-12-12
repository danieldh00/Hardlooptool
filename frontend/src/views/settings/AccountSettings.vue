<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import ActionRow from '@/components/ui/ActionRow.vue'
import AppButton from '@/components/ui/AppButton.vue'
import HintText from '@/components/ui/HintText.vue'
import SubHeading from '@/components/ui/SubHeading.vue'

/** Settings > "Wachtwoord en API-toegang": links to the two management screens. */
</script>

<template>
  <HintText>
    Stel je eigen wachtwoord in: daarmee log je in op elk toestel (naast de toegangscode) en beheer je de API-toegang.
  </HintText>
  <ActionRow>
    <AppButton to="/settings/api">
      <AppIcon name="lock" /> Wachtwoord instellen of wijzigen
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
