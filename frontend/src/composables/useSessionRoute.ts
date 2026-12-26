import type { SelectGroup } from '@/components/ui/SelectField.vue'
import { choicesFor } from '@/composables/useToday'
import { currentVdot, ownTrainings } from '@/domain/app-data'
import { canHaveRoute, type SessionRoute, stepsKey } from '@/domain/session-route'
import { Store, track } from '@/domain/storage'
import { findPreset, type Training } from '@/domain/workout'

/** A training by the reference used in links: a stored id or `preset:<id>`. */
export const trainingByRef = (ref: string): Training | null => (ref.startsWith('preset:') ? findPreset(ref.slice(7)) : Store.trainings.get(ref))

/** The route kept with a training, as long as its steps are unchanged. */
export function storedRoute(ref: string, training: Training): SessionRoute | null {
  const stored = Store.sessionRoutes()[ref]
  return stored?.key === stepsKey(training) ? stored.route : null
}

/** Trainings to make a route for: what is planned or next first. `current` is always in the list. */
export function routeChoices(current: string): SelectGroup[] {
  track()
  const vdot = currentVdot()
  const seen = new Set<string>()
  const group = (label: string, list: { ref: string; training: Training; note?: string }[]): SelectGroup => ({
    label,
    items: list
      .filter(({ ref, training }) => {
        const first = !seen.has(ref)
        seen.add(ref)
        return first && canHaveRoute(training, vdot)
      })
      .map(({ ref, training, note }) => ({ value: ref, label: note ? `${training.name} (${note})` : training.name })),
  })
  const today = [...choicesFor('run'), ...choicesFor('walk'), ...choicesFor('hike')].map(({ ref, training, label }) => ({ ref, training, note: label, example: ref.startsWith('preset:') && label !== 'Volgende in je schema' }))
  const chosen = trainingByRef(current)
  const groups = [
    group('Binnenkort', today.filter((item) => !item.example)),
    group('Mijn trainingen', ownTrainings().sort((a, b) => a.name.localeCompare(b.name, 'nl')).map((training) => ({ ref: training.id, training }))),
    group('Voorbeelden', today.filter((item) => item.example).map(({ ref, training }) => ({ ref, training }))),
    group('Gekozen', chosen ? [{ ref: current, training: chosen }] : []),
  ]
  return groups.filter((item) => item.items.length > 0)
}
