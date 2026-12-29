/**
 * Reads a time somebody typed on a phone. The digit keyboard has no colon, so `2730` and `27,30` mean 27:30 as well.
 * One or two digits can be minutes or seconds: that is not guessed. NaN when it is not a time.
 */
export function readTypedTime(text: string): number {
  const typed = text.trim()
  const parts = /^\d{3,6}$/.test(typed) ? typed.replace(/\B(?=(\d{2})+$)/g, ':').split(':') : typed.split(/[:.,]/)
  const [first = '', ...rest] = parts
  if (rest.length < 1 || rest.length > 2 || !/^\d{1,4}$/.test(first) || !rest.every((part) => /^[0-5]\d$/.test(part))) return NaN
  return parts.reduce((total, part) => total * 60 + Number(part), 0)
}
