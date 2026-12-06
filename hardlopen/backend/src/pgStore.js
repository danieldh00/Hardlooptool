const crypto = require('crypto');
const { Pool } = require('pg');
const { validateBatch, badRequest, MAX_TRAININGS, MAX_HISTORY } = require('./store');

// PostgreSQL-opslag voor de standalone-installatie (DATABASE_URL gezet).
// Zelfde interface en merge-regels als de JSON-opslag in store.js:
// "laatste updatedAt wint" per record, verwijderen = tombstone.
//
// Het volledige record staat in `record` (jsonb) en is wat de client terugkrijgt.
// De losse kolommen ernaast zijn er om met gewone SQL te kunnen kijken en
// rapporteren (bv. loopjes per week); de app leest ze niet.

const SCHEMA_VERSION = 1;
// Willekeurig, vast getal voor pg_advisory_lock: serialiseert migraties en
// syncs, zodat twee toestellen die tegelijk syncen elkaar niet in de weg zitten.
const LOCK_KEY = 4_826_731;

const MIGRATIONS = {
  1: `
    CREATE TABLE IF NOT EXISTS app_meta (
      key   text PRIMARY KEY,
      value text NOT NULL
    );
    CREATE TABLE IF NOT EXISTS trainings (
      id         text PRIMARY KEY,
      updated_at bigint  NOT NULL,
      deleted    boolean NOT NULL DEFAULT false,
      name       text,
      record     jsonb   NOT NULL
    );
    CREATE TABLE IF NOT EXISTS history (
      id          text PRIMARY KEY,
      updated_at  bigint  NOT NULL,
      deleted     boolean NOT NULL DEFAULT false,
      training_id text,
      name        text,
      started_at  timestamptz,
      elapsed_s   integer,
      planned_s   integer,
      completed   boolean,
      record      jsonb   NOT NULL
    );
    CREATE INDEX IF NOT EXISTS history_started_at_idx ON history (started_at);
  `,
};

async function migrate(pool) {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query('CREATE TABLE IF NOT EXISTS app_meta (key text PRIMARY KEY, value text NOT NULL)');
    const { rows } = await client.query("SELECT value FROM app_meta WHERE key = 'schema_version'");
    let version = rows.length ? Number(rows[0].value) : 0;
    if (version > SCHEMA_VERSION) {
      throw new Error(`Database heeft schemaversie ${version}, deze versie van de app kent t/m ${SCHEMA_VERSION}. Update de app.`);
    }
    while (version < SCHEMA_VERSION) {
      version += 1;
      await client.query('BEGIN');
      try {
        await client.query(MIGRATIONS[version]);
        await client.query(
          "INSERT INTO app_meta (key, value) VALUES ('schema_version', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
          [String(version)],
        );
        await client.query('COMMIT');
        console.log(`Databaseschema bijgewerkt naar versie ${version}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
    client.release();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Bij `docker compose up` kan de app eerder klaar zijn dan Postgres: even
// blijven proberen in plaats van meteen te crashen.
async function waitForDb(pool, { attempts = 30, delayMs = 2000 } = {}) {
  for (let i = 1; ; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (i >= attempts) throw err;
      console.warn(`Database nog niet bereikbaar (${err.message}), poging ${i}/${attempts}...`);
      await sleep(delayMs);
    }
  }
}

const UPSERT_TRAININGS = `
  INSERT INTO trainings (id, updated_at, deleted, name, record)
  SELECT r->>'id', (r->>'updatedAt')::bigint, COALESCE((r->>'deleted')::boolean, false), r->>'name', r
  FROM jsonb_array_elements($1::jsonb) AS r
  ON CONFLICT (id) DO UPDATE SET
    updated_at = EXCLUDED.updated_at, deleted = EXCLUDED.deleted, name = EXCLUDED.name, record = EXCLUDED.record
  WHERE trainings.updated_at < EXCLUDED.updated_at`;

const UPSERT_HISTORY = `
  INSERT INTO history (id, updated_at, deleted, training_id, name, started_at, elapsed_s, planned_s, completed, record)
  SELECT r->>'id', (r->>'updatedAt')::bigint, COALESCE((r->>'deleted')::boolean, false),
         r->>'trainingId', r->>'name',
         to_timestamp((r->>'startedAt')::double precision / 1000),
         (r->>'elapsed')::integer, (r->>'planned')::integer, (r->>'completed')::boolean, r
  FROM jsonb_array_elements($1::jsonb) AS r
  ON CONFLICT (id) DO UPDATE SET
    updated_at = EXCLUDED.updated_at, deleted = EXCLUDED.deleted, training_id = EXCLUDED.training_id,
    name = EXCLUDED.name, started_at = EXCLUDED.started_at, elapsed_s = EXCLUDED.elapsed_s,
    planned_s = EXCLUDED.planned_s, completed = EXCLUDED.completed, record = EXCLUDED.record
  WHERE history.updated_at < EXCLUDED.updated_at`;

async function createPgStore(connectionString, { pool: givenPool, wait = true } = {}) {
  const pool = givenPool || new Pool({ connectionString, max: 5 });
  // Zonder handler laat een weggevallen idle-verbinding het proces crashen.
  pool.on('error', (err) => console.error(`Databaseverbinding verbroken: ${err.message}`));
  if (wait) await waitForDb(pool);
  await migrate(pool);

  async function snapshotWith(q) {
    const [t, h] = await Promise.all([
      q.query('SELECT record FROM trainings ORDER BY id'),
      q.query('SELECT record FROM history ORDER BY id'),
    ]);
    return { trainings: t.rows.map((r) => r.record), history: h.rows.map((r) => r.record), serverTime: Date.now() };
  }

  async function sync(body) {
    const { trainings, history } = validateBatch(body);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
      if (trainings.length) await client.query(UPSERT_TRAININGS, [JSON.stringify(trainings)]);
      if (history.length) await client.query(UPSERT_HISTORY, [JSON.stringify(history)]);
      const { rows } = await client.query(
        'SELECT (SELECT count(*) FROM trainings)::int AS t, (SELECT count(*) FROM history)::int AS h',
      );
      if (rows[0].t > MAX_TRAININGS || rows[0].h > MAX_HISTORY) throw badRequest('Maximum aantal records bereikt');
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    return snapshotWith(pool);
  }

  async function health() {
    try {
      await pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  // Sessiesleutel in de database: dan is de app-container zelf stateless
  // (geen volume nodig) en overleven gekoppelde toestellen een herbouw.
  async function loadOrCreateSecret() {
    await pool.query(
      "INSERT INTO app_meta (key, value) VALUES ('session_secret', $1) ON CONFLICT (key) DO NOTHING",
      [crypto.randomBytes(32).toString('hex')],
    );
    const { rows } = await pool.query("SELECT value FROM app_meta WHERE key = 'session_secret'");
    return rows[0].value;
  }

  async function setSecret(secret) {
    await pool.query(
      "INSERT INTO app_meta (key, value) VALUES ('session_secret', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
      [secret],
    );
  }

  return {
    kind: 'postgres',
    sync,
    snapshot: () => snapshotWith(pool),
    health,
    loadOrCreateSecret,
    setSecret,
    close: () => pool.end(),
  };
}

module.exports = { createPgStore, SCHEMA_VERSION };
