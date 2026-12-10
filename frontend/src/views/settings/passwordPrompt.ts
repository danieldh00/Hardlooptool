import { ref } from 'vue'

/** State of the password dialog: asking resolves with the typed password, or null when cancelled. */
export const prompt = ref<{ title: string; resolve: (value: string | null) => void } | null>(null)

export function askPassword(title: string): Promise<string | null> {
  return new Promise((resolve) => {
    prompt.value = {
      title,
      resolve: (value) => {
        prompt.value = null
        resolve(value)
      },
    }
  })
}
