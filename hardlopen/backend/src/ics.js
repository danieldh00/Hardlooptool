const crypto = require('crypto');
const Workout = require('../../frontend/js/workout');
const Stats = require('../../frontend/js/stats');

// Agenda-feed (iCalendar, RFC 5545) van de planning: elke geplande dag is
// een hele-dag-afspraak. Te abonneren in de agenda van iPhone/Outlook/
// Google of als kalender in Home Assistant. Alleen-lezen.

// Het token in de URL is afgeleid van de sessiesleutel: geen extra
// instelling nodig, en een nieuwe sessiesleutel maakt de oude link
// ongeldig. Apart doel-label, zodat het token niets zegt over cookies.
function calendarToken(secret) {
  return crypto.createHmac('sha256', String(secret)).update('hardlopen-calendar-v1').digest('base64url').slice(0, 32);
}

function tokenMatches(secret, candidate) {
  const expected = Buffer.from(calendarToken(secret));
  const given = Buffer.from(String(candidate || ''));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

// Tekst escapen volgens RFC 5545 (backslash, puntkomma, komma, regeleinde).
function escapeText(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n?|\n/g, '\\n');
}

// Regels langer dan 75 octets vouwen (vervolgregel begint met een spatie),
// zonder een UTF-8-teken middendoor te knippen.
function fold(line) {
  const out = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const len = Buffer.byteLength(ch);
    if (bytes + len > (out.length ? 74 : 75)) {
      out.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += len;
  }
  out.push(current);
  return out.join('\r\n ');
}

const compactDay = (iso) => iso.replace(/-/g, '');

function utcStamp(ms) {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function buildCalendar(snapshot, { timeZone = 'Europe/Amsterdam' } = {}) {
  const history = snapshot.history.filter((h) => !h.deleted);
  const done = new Set(history.map((h) => `${h.trainingId}|${Stats.dayOf(h.startedAt, timeZone)}`));
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hardlopen//Planning//NL',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Hardlopen',
    `X-WR-TIMEZONE:${timeZone}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];
  const trainings = snapshot.trainings.filter((t) => !t.deleted).sort((a, b) => a.id.localeCompare(b.id));
  for (const t of trainings) {
    for (const day of t.plannedDates || []) {
      const isDone = done.has(`${t.id}|${day}`);
      const description = [`Duur: ${Workout.formatDuration(Workout.totalDuration(t))}`, `Opbouw: ${Workout.outline(t)}`, t.notes || ''].filter(Boolean).join('\n');
      lines.push(
        'BEGIN:VEVENT',
        `UID:${t.id}-${compactDay(day)}@hardlopen`,
        `DTSTAMP:${utcStamp(t.updatedAt)}`,
        `DTSTART;VALUE=DATE:${compactDay(day)}`,
        `DTEND;VALUE=DATE:${compactDay(Stats.addDays(day, 1))}`,
        `SUMMARY:${escapeText(`${isDone ? '✅' : '🏃'} ${t.name}`)}`,
        `DESCRIPTION:${escapeText(description)}`,
        'TRANSP:TRANSPARENT',
        'END:VEVENT'
      );
    }
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

module.exports = { buildCalendar, calendarToken, tokenMatches, escapeText, fold };
