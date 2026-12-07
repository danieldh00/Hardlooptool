const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const Health = require('../../frontend/js/health');

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<HealthData locale="nl_NL">
 <Record type="HKQuantityTypeIdentifierHeartRate" value="80" startDate="2026-11-01 07:00:00 +0100"/>
 <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="31.5" durationUnit="min" sourceName="Apple&#160;Watch van Daniël" startDate="2026-11-01 07:30:00 +0100" endDate="2026-11-01 08:02:00 +0100">
  <MetadataEntry key="HKIndoorWorkout" value="0"/>
  <WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" startDate="2026-11-01 07:30:00 +0100" endDate="2026-11-01 08:02:00 +0100" sum="5.12" unit="km"/>
  <WorkoutStatistics type="HKQuantityTypeIdentifierHeartRate" startDate="2026-11-01 07:30:00 +0100" endDate="2026-11-01 08:02:00 +0100" average="151.4" minimum="98" maximum="178" unit="count/min"/>
 </Workout>
 <Workout workoutActivityType="HKWorkoutActivityTypeCycling" duration="40" durationUnit="min" startDate="2026-11-02 07:30:00 +0100" endDate="2026-11-02 08:10:00 +0100"/>
 <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="20" durationUnit="min" totalDistance="2" totalDistanceUnit="mi" sourceName="iPhone" startDate="2020-06-01 18:00:00 +0200" endDate="2020-06-01 18:21:00 +0200">
  <MetadataEntry key="HKAverageHeartRate" value="140 count/min"/>
 </Workout>
</HealthData>`;

// Minimaal zipbestand (deflate) met de gegeven bestanden.
function makeZip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of files) {
    const data = Buffer.from(text, 'utf8');
    const comp = zlib.deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(comp.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, comp);
    central.push(cd, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, end]);
}

test('parseDate leest het datumformaat van Health', () => {
  assert.equal(Health.parseDate('2026-11-01 07:30:00 +0100'), Date.parse('2026-11-01T06:30:00Z'));
  assert.ok(Number.isNaN(Health.parseDate('gisteren')));
});

test('importExport haalt hardloopworkouts uit export.zip', async () => {
  const zip = makeZip([['apple_health_export/export_cda.xml', '<x/>'], ['apple_health_export/export.xml', XML]]);
  const file = new File([zip], 'export.zip', { type: 'application/zip' });
  let last = 0;
  const runs = await Health.importExport(file, { onProgress: (f) => { last = f; } });
  assert.equal(runs.length, 2);
  assert.ok(last > 0.9);
  const [old, recent] = runs;
  assert.equal(old.distance, 3219); // 2 mijl
  assert.equal(old.avgHr, 140);
  assert.equal(recent.startedAt, Date.parse('2026-11-01T06:30:00Z'));
  assert.equal(recent.distance, 5120);
  assert.equal(recent.avgHr, 151);
  assert.equal(recent.maxHr, 178);
  assert.equal(recent.movingTime, 1890);
  assert.equal(recent.elapsedTime, 1920);
  assert.equal(recent.name, 'Hardlopen (Apple Watch van Daniël)');
});

test('importExport leest ook een losse export.xml, in kleine stukken', async () => {
  const runs = [];
  const chunks = XML.match(/[\s\S]{1,37}/g);
  const stream = new ReadableStream({ start(c) { for (const ch of chunks) c.enqueue(ch); c.close(); } });
  await Health.scanWorkouts(stream, (block) => { const r = Health.parseWorkout(block); if (r) runs.push(r); });
  assert.equal(runs.length, 2);
});

test('importExport weigert een bestand zonder export.xml', async () => {
  const zip = makeZip([['iets.txt', 'hallo']]);
  await assert.rejects(Health.importExport(new File([zip], 'export.zip')), /Geen export.xml/);
});
