/**
 * Local calendar day as 'YYYY-MM-DD' (not UTC: late in the evening it would already be "tomorrow").
 * In its own file because the app shell needs it: importing `app-data` there would pull the whole domain
 * into the main bundle.
 */
export function isoDay(date: Date = new Date()): string {
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
