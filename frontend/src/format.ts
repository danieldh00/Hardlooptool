/** Display formatting. The API sends UTC; the owner reads Europe/Amsterdam (CLAUDE.md). */
const dateTime = new Intl.DateTimeFormat('nl-NL', {
  timeZone: 'Europe/Amsterdam',
  dateStyle: 'medium',
  timeStyle: 'short',
})

/** `2026-12-06T11:40:00Z` → `6 dec 2026, 12:40` (exact punctuation follows the browser's ICU data). */
export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso))
}

const longDate = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'long', day: 'numeric', month: 'long' })
const hourInAmsterdam = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: 'numeric', hourCycle: 'h23' })

/** `zondag 6 december`, with a capital first letter for use at the start of a line. */
export function formatLongDate(date: Date): string {
  const text = longDate.format(date)
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Greeting for the time of day in Europe/Amsterdam: morning from 6, afternoon from 12, evening from 18. */
export function greeting(date: Date): string {
  const hour = Number(hourInAmsterdam.format(date))
  if (hour >= 6 && hour < 12) return 'Goedemorgen'
  if (hour >= 12 && hour < 18) return 'Goedemiddag'
  return 'Goedenavond'
}
