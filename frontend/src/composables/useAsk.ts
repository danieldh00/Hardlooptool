import { ref, shallowRef } from 'vue'

export interface Question {
  title: string
  text?: string
  /** What the button does, in words: "Verwijderen", never "OK". */
  yes: string
  no?: string
  /** Red button, for something that cannot be undone. */
  danger?: boolean
}

export const question = shallowRef<Question | null>(null)
/** True while the app shows its own question sheet; otherwise the browser asks. */
export const askHost = ref(false)
let resolve: ((yes: boolean) => void) | null = null

/** Asks a yes/no question in a sheet of the app itself. */
export function ask(next: Question): Promise<boolean> {
  if (!askHost.value) return Promise.resolve(confirm([next.title, next.text].filter(Boolean).join(' ')))
  answer(false)
  question.value = next
  return new Promise((done) => {
    resolve = done
  })
}

export function answer(yes: boolean): void {
  question.value = null
  resolve?.(yes)
  resolve = null
}
