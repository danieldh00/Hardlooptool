// Lokale tijd in een tijdzone (de container draait in UTC).

const pad = (n) => String(n).padStart(2, '0');

// { day: 'JJJJ-MM-DD', time: 'UU:MM', weekday: 0 (zo) - 6 (za) }
function localParts(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  const get = (t) => parts.find((p) => p.type === t).value;
  const day = `${get('year')}-${get('month')}-${get('day')}`;
  return { day, time: `${get('hour')}:${get('minute')}`, weekday: new Date(`${day}T00:00:00Z`).getUTCDay() };
}

// Verschil lokale tijd - UTC (ms) op moment `ms`.
function offsetAt(ms, timeZone) {
  const p = localParts(ms, timeZone);
  const [y, m, d] = p.day.split('-').map(Number);
  const [h, mi] = p.time.split(':').map(Number);
  return Date.UTC(y, m - 1, d, h, mi) - Math.floor(ms / 60000) * 60000;
}

// Lokale dag + tijd ('UU:MM') -> UTC-ms. Bij de zomertijdwissel kiest dit
// het eerste geldige moment.
function zonedToUtc(day, time, timeZone) {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = (time || '00:00').split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, h, mi);
  let ms = wall - offsetAt(wall, timeZone);
  ms = wall - offsetAt(ms, timeZone);
  return ms;
}

const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

module.exports = { localParts, zonedToUtc, isTime, pad };
