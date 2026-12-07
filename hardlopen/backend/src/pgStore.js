const crypto = require('crypto');
const { Pool } = require('pg');
const { validateBatch, badRequest, collectionDef, prepareUpsert, prepareRemove, MAX_TRAININGS, MAX_HISTORY, STORE_COLLECTIONS, ID_RE } = require('./store');

// PostgreSQL-opslag voor de standalone-installatie (DATABASE_URL gezet).
// Zelfde interface en merge-regels als de JSON-opslag in store.js:
// "laatste updatedAt wint" per record, verwijderen = tombstone.
//
// Het volledige record staat in `record` (jsonb) en is wat de client terugkrijgt.
// De losse kolommen ernaast zijn er om met gewone SQL te kunnen kijken en
// rapporteren (bv. loopjes per week); de app leest ze niet.

const SCHEMA_VERSION = 5;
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
  // changed_at: servertijd van de laatste wijziging (zie store.js), voor
  // "alles sinds X" in de admin-API.
  2: `
    ALTER TABLE trainings ADD COLUMN IF NOT EXISTS changed_at bigint;
    ALTER TABLE history ADD COLUMN IF NOT EXISTS changed_at bigint;
    UPDATE trainings SET changed_at = updated_at, record = record || jsonb_build_object('changedAt', updated_at) WHERE changed_at IS NULL;
    UPDATE history SET changed_at = updated_at, record = record || jsonb_build_object('changedAt', updated_at) WHERE changed_at IS NULL;
    ALTER TABLE trainings ALTER COLUMN changed_at SET NOT NULL;
    ALTER TABLE history ALTER COLUMN changed_at SET NOT NULL;
    CREATE INDEX IF NOT EXISTS trainings_changed_idx ON trainings (changed_at, id);
    CREATE INDEX IF NOT EXISTS history_changed_idx ON history (changed_at, id);
  `,
  // Profiel van de loper (zones, doel), één record.
  3: `
    CREATE TABLE IF NOT EXISTS profile (
      id         text PRIMARY KEY,
      updated_at bigint  NOT NULL,
      changed_at bigint  NOT NULL,
      deleted    boolean NOT NULL DEFAULT false,
      record     jsonb   NOT NULL
    );
  `,
  // Strava-activiteiten (alleen door de server geschreven).
  4: `
    CREATE TABLE IF NOT EXISTS activities (
      id          text PRIMARY KEY,
      updated_at  bigint  NOT NULL,
      changed_at  bigint  NOT NULL,
      deleted     boolean NOT NULL DEFAULT false,
      started_at  timestamptz,
      distance_m  integer,
      moving_s    integer,
      record      jsonb   NOT NULL
    );
    CREATE INDEX IF NOT EXISTS activities_started_at_idx ON activities (started_at);
    CREATE INDEX IF NOT EXISTS activities_changed_idx ON activities (changed_at, id);
  `,
  // Per-seconde data (streams) per activiteit, alleen voor de analyse; niet
  // in de snapshot.
  5: `
    CREATE TABLE IF NOT EXISTS activity_streams (
      id         text PRIMARY KEY,
      updated_at bigint NOT NULL,
      data       jsonb  NOT NULL
    );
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
  INSERT INTO trainings (id, updated_at, changed_at, deleted, name, record)
  SELECT r->>'id', (r->>'updatedAt')::bigint, (r->>'changedAt')::bigint, COALESCE((r->>'deleted')::boolean, false), r->>'name', r
  FROM jsonb_array_elements($1::jsonb) AS r
  ON CONFLICT (id) DO UPDATE SET
    updated_at = EXCLUDED.updated_at, changed_at = EXCLUDED.changed_at, deleted = EXCLUDED.deleted,
    name = EXCLUDED.name, record = EXCLUDED.record
  WHERE trainings.updated_at < EXCLUDED.updated_at`;

const UPSERT_HISTORY = `
  INSERT INTO history (id, updated_at, changed_at, deleted, training_id, name, started_at, elapsed_s, planned_s, completed, record)
  SELECT r->>'id', (r->>'updatedAt')::bigint, (r->>'changedAt')::bigint, COALESCE((r->>'deleted')::boolean, false),
         r->>'trainingId', r->>'name',
         to_timestamp((r->>'startedAt')::double precision / 1000),
         (r->>'elapsed')::integer, (r->>'planned')::integer, (r->>'completed')::boolean, r
  FROM jsonb_array_elements($1::jsonb) AS r
  ON CONFLICT (id) DO UPDATE SET
    updated_at = EXCLUDED.updated_at, changed_at = EXCLUDED.changed_at, deleted = EXCLUDED.deleted, training_id = EXCLUDED.training_id,
    name = EXCLUDED.name, started_at = EXCLUDED.started_at, elapsed_s = EXCLUDED.elapsed_s,
    planned_s = EXCLUDED.planned_s, completed = EXCLUDED.completed, record = EXCLUDED.record
  WHERE history.updated_at < EXCLUDED.updated_at`;

const UPSERT_PROFILE = `
  INSERT INTO profile (id, updated_at, changed_at, deleted, record)
  SELECT r->>'id', (r->>'updatedAt')::bigint, (r->>'changedAt')::bigint, COALESCE((r->>'deleted')::boolean, false), r
  FROM jsonb_array_elements($1::jsonb) AS r
  ON CONFLICT (id) DO UPDATE SET
    updated_at = EXCLUDED.updated_at, changed_at = EXCLUDED.changed_at, deleted = EXCLUDED.deleted, record = EXCLUDED.record
  WHERE profile.updated_at < EXCLUDED.updated_at`;

const UPSERT_ACTIVITIES = `
  INSERT INTO activities (id, updated_at, changed_at, deleted, started_at, distance_m, moving_s, record)
  SELECT r->>'id', (r->>'updatedAt')::bigint, (r->>'changedAt')::bigint, COALESCE((r->>'deleted')::boolean, false),
         to_timestamp((r->>'startedAt')::double precision / 1000), (r->>'distance')::integer, (r->>'movingTime')::integer, r
  FROM jsonb_array_elements($1::jsonb) AS r
  ON CONFLICT (id) DO UPDATE SET
    updated_at = EXCLUDED.updated_at, changed_at = EXCLUDED.changed_at, deleted = EXCLUDED.deleted,
    started_at = EXCLUDED.started_at, distance_m = EXCLUDED.distance_m, moving_s = EXCLUDED.moving_s, record = EXCLUDED.record
  WHERE activities.updated_at < EXCLUDED.updated_at`;

const UPSERT = { trainings: UPSERT_TRAININGS, history: UPSERT_HISTORY, profile: UPSERT_PROFILE, activities: UPSERT_ACTIVITIES };

async function createPgStore(connectionString, { pool: givenPool, wait = true } = {}) {
  const pool = givenPool || new Pool({ connectionString, max: 5 });
  // Zonder handler laat een weggevallen idle-verbinding het proces crashen.
  pool.on('error', (err) => console.error(`Databaseverbinding verbroken: ${err.message}`));
  if (wait) await waitForDb(pool);
  await migrate(pool);

  async function snapshotWith(q) {
    const [t, h, p, a] = await Promise.all([
      q.query('SELECT record FROM trainings ORDER BY id'),
      q.query('SELECT record FROM history ORDER BY id'),
      q.query('SELECT record FROM profile ORDER BY id'),
      q.query('SELECT record FROM activities ORDER BY id'),
    ]);
    return {
      trainings: t.rows.map((r) => r.record),
      history: h.rows.map((r) => r.record),
      profile: p.rows.map((r) => r.record),
      activities: a.rows.map((r) => r.record),
      serverTime: Date.now(),
    };
  }

  async function sync(body) {
    const { trainings, history, profile } = validateBatch(body);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
      const stamp = await stamper(client);
      if (trainings.length) await client.query(UPSERT_TRAININGS, [JSON.stringify(trainings.map(stamp))]);
      if (history.length) await client.query(UPSERT_HISTORY, [JSON.stringify(history.map(stamp))]);
      if (profile.length) await client.query(UPSERT_PROFILE, [JSON.stringify(profile.map(stamp))]);
      const { rows } = await client.query(
        'SELECT (SELECT count(*) FROM trainings)::int AS t, (SELECT count(*) FROM history)::int AS h, (SELECT count(*) FROM profile)::int AS p',
      );
      if (rows[0].t > MAX_TRAININGS || rows[0].h > MAX_HISTORY || rows[0].p > STORE_COLLECTIONS.profile.limit) throw badRequest('Maximum aantal records bereikt');
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    return snapshotWith(pool);
  }

  // Binnen de schrijf-lock: geeft een functie die elk record een strikt
  // oplopende changedAt geeft (zie store.js).
  async function stamper(client) {
    const { rows } = await client.query(
      'SELECT GREATEST((SELECT max(changed_at) FROM trainings), (SELECT max(changed_at) FROM history), (SELECT max(changed_at) FROM profile), (SELECT max(changed_at) FROM activities), 0)::bigint AS last',
    );
    let last = Number(rows[0].last);
    return (record) => {
      last = Math.max(Date.now(), last + 1);
      return { ...record, changedAt: last };
    };
  }

  // Eén transactie met de schrijf-lock: lezen, versie controleren en
  // schrijven kunnen dan niet door een gelijktijdige sync heen lopen.
  async function writeOne(name, id, build) {
    const def = collectionDef(name);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
      const { rows } = await client.query(`SELECT record FROM ${name} WHERE id = $1`, [id]);
      const existing = rows.length ? rows[0].record : null;
      if (!existing) {
        const { rows: c } = await client.query(`SELECT count(*)::int AS n FROM ${name}`);
        if (c[0].n >= def.limit) throw badRequest('Maximum aantal records bereikt');
      }
      const record = (await stamper(client))(build(existing));
      await client.query(UPSERT[name], [JSON.stringify([record])]);
      await client.query('COMMIT');
      return record;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  // Records die alleen de server schrijft (Strava-activiteiten).
  async function putServer(name, records) {
    const def = collectionDef(name);
    const cleaned = records.map(def.clean);
    if (!cleaned.length) return;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
      const stamp = await stamper(client);
      const byId = new Map(cleaned.map((r) => [r.id, r]));
      await client.query(UPSERT[name], [JSON.stringify([...byId.values()].map(stamp))]);
      const { rows } = await client.query(`SELECT count(*)::int AS n FROM ${name}`);
      if (rows[0].n > def.limit) throw badRequest('Maximum aantal records bereikt');
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  // Per-seconde data per activiteit (sinds 0.9, migratie 5).
  async function getStream(id) {
    const { rows } = await pool.query('SELECT data FROM activity_streams WHERE id = $1', [String(id)]);
    return rows.length ? rows[0].data : null;
  }

  async function putStream(id, data) {
    if (!ID_RE.test(String(id))) throw badRequest('Ongeldig id');
    await pool.query(
      `INSERT INTO activity_streams (id, updated_at, data) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (id) DO UPDATE SET updated_at = EXCLUDED.updated_at, data = EXCLUDED.data`,
      [String(id), Date.now(), JSON.stringify(data)],
    );
  }

  // Geheime instellingen van koppelingen (al versleuteld door de aanroeper).
  async function getMeta(key) {
    const { rows } = await pool.query('SELECT value FROM app_meta WHERE key = $1', [`meta:${key}`]);
    return rows.length ? rows[0].value : null;
  }

  async function setMeta(key, value) {
    if (value === null || value === undefined) await pool.query('DELETE FROM app_meta WHERE key = $1', [`meta:${key}`]);
    else await pool.query('INSERT INTO app_meta (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [`meta:${key}`, String(value)]);
  }

  async function upsert(name, input, opts = {}) {
    return writeOne(name, String(input?.id), (existing) => prepareUpsert(name, input, existing, opts));
  }

  async function remove(name, id, opts = {}) {
    return writeOne(name, String(id), (existing) => prepareRemove(name, id, existing, opts));
  }

  async function get(name, id) {
    collectionDef(name);
    const { rows } = await pool.query(`SELECT record FROM ${name} WHERE id = $1`, [String(id)]);
    return rows.length ? rows[0].record : null;
  }

  // Gedeelde lock: wacht op een lopende schrijfactie, zodat er nooit een
  // record met een lagere changedAt later nog zichtbaar wordt dan serverTime.
  async function list(name, { since = 0, after = null, limit = 100 } = {}) {
    collectionDef(name);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock_shared($1)', [LOCK_KEY]);
      const serverTime = Date.now();
      const params = [since, limit + 1];
      let cond = 'changed_at >= $1';
      if (after) {
        params.push(after.changedAt, after.id);
        cond += ' AND (changed_at > $3 OR (changed_at = $3 AND id COLLATE "C" > $4))';
      }
      const { rows } = await client.query(
        `SELECT record FROM ${name} WHERE ${cond} ORDER BY changed_at, id COLLATE "C" LIMIT $2`,
        params,
      );
      await client.query('COMMIT');
      return { items: rows.slice(0, limit).map((r) => r.record), more: rows.length > limit, serverTime };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async function count(name) {
    collectionDef(name);
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM ${name} WHERE NOT deleted`);
    return rows[0].n;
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
    get,
    list,
    count,
    upsert,
    remove,
    putServer,
    getMeta,
    setMeta,
    getStream,
    putStream,
    health,
    loadOrCreateSecret,
    setSecret,
    close: () => pool.end(),
  };
}

module.exports = { createPgStore, SCHEMA_VERSION, MIGRATIONS_FOR_TEST: MIGRATIONS };
