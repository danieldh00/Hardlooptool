#!/usr/bin/env node
// Zet bestaande Hardlopen-data over naar PostgreSQL (DATABASE_URL).
//
// Bron is één van:
//   --bestand <pad>   hardlopen.json uit de add-on (/data/hardlopen.json)
//   --url <basis-url> een draaiende instantie (bv. de add-on via de tunnel);
//                     de toegangscode komt uit de omgevingsvariabele BRON_CODE
//                     (niet als argument, dan staat hij niet in je shell-history)
// Optioneel:
//   --sessiesleutel <pad>  session-secret uit de add-on: gekoppelde toestellen
//                          blijven dan ingelogd (mits dezelfde ACCESS_CODE).
//   --droog                alleen tellen en valideren, niets schrijven.
//
// Veilig om opnieuw te draaien: dezelfde merge-regel als de app
// ("laatste updatedAt wint"), dus nieuwere data in de database blijft staan.

const fs = require('fs');
const { cleanTraining, cleanHistory } = require('../src/store');
const { createPgStore } = require('../src/pgStore');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--droog') args.droog = true;
    else if (a.startsWith('--')) args[a.slice(2)] = argv[++i];
  }
  return args;
}

// Bestandsformaat is { trainings: {id: rec}, history: {id: rec} }, de API geeft
// arrays; beide accepteren.
const asList = (v) => (Array.isArray(v) ? v : Object.values(v || {}));

async function loadFromUrl(base) {
  const code = process.env.BRON_CODE;
  if (!code) throw new Error('Zet BRON_CODE (de toegangscode van de bron).');
  const url = (p) => new URL(p, base.endsWith('/') ? base : `${base}/`).toString();
  const login = await fetch(url('api/auth/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!login.ok) throw new Error(`Inloggen bij bron mislukt (HTTP ${login.status}).`);
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  const res = await fetch(url('api/sync'), { headers: { Cookie: cookie } });
  if (!res.ok) throw new Error(`Ophalen bij bron mislukt (HTTP ${res.status}).`);
  return res.json();
}

function validate(records, clean, label) {
  const ok = [];
  for (const r of records) {
    try {
      ok.push(clean(r));
    } catch (err) {
      console.warn(`  overgeslagen ${label} ${r?.id ?? '?'}: ${err.message}`);
    }
  }
  return ok;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.bestand && !args.url) {
    console.error('Gebruik: node scripts/import-naar-postgres.js --bestand hardlopen.json | --url https://... [--sessiesleutel pad] [--droog]');
    process.exit(2);
  }
  if (!process.env.DATABASE_URL && !args.droog) throw new Error('DATABASE_URL is niet gezet.');

  const source = args.bestand ? JSON.parse(fs.readFileSync(args.bestand, 'utf8')) : await loadFromUrl(args.url);
  const trainings = validate(asList(source.trainings), cleanTraining, 'training');
  const history = validate(asList(source.history), cleanHistory, 'loopje');
  const live = (list) => list.filter((r) => !r.deleted).length;
  console.log(`Bron: ${trainings.length} trainingen (${live(trainings)} actief), ${history.length} loopjes (${live(history)} actief).`);

  let secret = null;
  if (args.sessiesleutel) {
    secret = fs.readFileSync(args.sessiesleutel, 'utf8').trim();
    if (secret.length < 32) throw new Error('Sessiesleutel is te kort; klopt het bestand?');
  }

  if (args.droog) {
    console.log('Droge run: niets geschreven.');
    return;
  }

  const store = await createPgStore(process.env.DATABASE_URL);
  try {
    const snap = await store.sync({ trainings, history });
    if (secret) await store.setSecret(secret);
    console.log(`Database: ${snap.trainings.length} trainingen, ${snap.history.length} loopjes.${secret ? ' Sessiesleutel overgenomen.' : ''}`);
  } finally {
    await store.close();
  }
}

main().catch((err) => {
  console.error(`Import mislukt: ${err.message}`);
  process.exit(1);
});
