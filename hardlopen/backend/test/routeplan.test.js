// Routeplanner (0.13): wegclassificatie, voorkeuren, lussen, GPX en kaart.
const test = require('node:test');
const assert = require('node:assert/strict');
const RoutePlan = require('../../frontend/js/routeplan');

const LAT = 52.37;
const LON = 5.78;
const DLAT = 0.0009; // ~100 m
const DLON = 0.00147;
const pt = (i, j) => ({ lat: LAT + j * DLAT, lon: LON + i * DLON });

// Raster van 16x16 woonstraten (100 m blokken) met daaromheen een onverlicht bospad.
function city(extra = []) {
  const ways = [];
  for (let k = 0; k <= 15; k++) {
    ways.push({ tags: { highway: 'residential' }, geometry: Array.from({ length: 16 }, (_, i) => pt(i, k)) });
    ways.push({ tags: { highway: 'residential' }, geometry: Array.from({ length: 16 }, (_, j) => pt(k, j)) });
  }
  return ways.concat(extra);
}

test('classifyWay: verlichting, ondergrond, drukte en verboden wegen', () => {
  assert.equal(RoutePlan.classifyWay({ highway: 'path' }).lit, 'dark');
  assert.equal(RoutePlan.classifyWay({ highway: 'path', lit: 'yes' }).lit, 'yes');
  assert.equal(RoutePlan.classifyWay({ highway: 'residential' }).lit, 'assumed');
  assert.equal(RoutePlan.classifyWay({ highway: 'residential', lit: 'no' }).lit, 'dark');
  assert.equal(RoutePlan.classifyWay({ highway: 'footway', footway: 'sidewalk' }).lit, 'assumed');
  assert.equal(RoutePlan.classifyWay({ highway: 'track' }).paved, false);
  assert.equal(RoutePlan.classifyWay({ highway: 'cycleway', surface: 'asphalt' }).paved, true);
  assert.equal(RoutePlan.classifyWay({ highway: 'primary' }).busy, true);
  assert.equal(RoutePlan.classifyWay({ highway: 'motorway' }), null);
  assert.equal(RoutePlan.classifyWay({ highway: 'residential', access: 'private' }), null);
  assert.equal(RoutePlan.classifyWay({ highway: 'cycleway', foot: 'no' }), null);
});

test('buildGraph: bospaden alleen met forestPaths, onverlicht alleen buiten strikte modus', () => {
  const ways = [
    { tags: { highway: 'path' }, geometry: [pt(0, 0), pt(1, 0)] },
    { tags: { highway: 'path', lit: 'yes' }, geometry: [pt(1, 0), pt(2, 0)] },
    { tags: { highway: 'residential' }, geometry: [pt(2, 0), pt(3, 0)] },
  ];
  const edges = (prefs) => RoutePlan.buildGraph(ways, prefs).adj.reduce((n, a) => n + a.length, 0) / 2;
  assert.equal(edges({ lit: 'strict', forestPaths: false }), 1, 'geen bospaden');
  assert.equal(edges({ lit: 'strict', forestPaths: true }), 2, 'verlicht bospad mag, onverlicht niet');
  assert.equal(edges({ lit: 'off', forestPaths: true }), 3);
  assert.equal(edges({ lit: 'off', forestPaths: false }), 1);
});

test('generateLoops: rondje bij de gewenste afstand zonder onverlichte stukken', async () => {
  // Onverlicht bospad als snelle route door het midden: mag niet in strikte modus.
  const dark = { tags: { highway: 'path' }, geometry: [pt(0, 7), pt(15, 8)] };
  const graph = RoutePlan.buildGraph(city([dark]), { lit: 'strict', forestPaths: true });
  const { routes, error } = await RoutePlan.generateLoops(graph, pt(7, 7), 3, { seed: 3 });
  assert.equal(error, null);
  assert.ok(routes.length >= 1);
  for (const r of routes) {
    assert.ok(Math.abs(r.stats.distance - 3000) / 3000 < 0.2, `afstand ${r.stats.distance}`);
    assert.equal(r.stats.litDark, 0);
    assert.deepEqual(r.points[0], r.points[r.points.length - 1], 'rondje eindigt bij de start');
    assert.ok(r.segments.length >= 1);
    assert.ok(r.stats.overlap <= 0.02, `dubbel gelopen ${r.stats.overlap}`);
  }
  const again = await RoutePlan.generateLoops(graph, pt(7, 7), 3, { seed: 3 });
  assert.deepEqual(again.routes[0].points, routes[0].points, 'zelfde zaad, zelfde route');
});

test('generateLoops: start ver van alle wegen geeft een fout', async () => {
  const graph = RoutePlan.buildGraph(city(), {});
  const far = { lat: LAT + 0.5, lon: LON };
  assert.equal((await RoutePlan.generateLoops(graph, far, 3)).error, 'start');
});

test('toGpx en mapView', () => {
  const route = { points: [pt(0, 0), pt(1, 0), pt(1, 1)] };
  const gpx = RoutePlan.toGpx(route, 'Rondje <8> & meer');
  assert.match(gpx, /<trkpt lat="52\.370000" lon="5\.780000">/);
  assert.match(gpx, /Rondje &lt;8&gt; &amp; meer/);
  assert.equal((gpx.match(/<trkpt /g) || []).length, 3);
  const view = RoutePlan.mapView(route.points, 360, 300);
  assert.ok(view.tiles.length >= 1 && view.tiles.every((t) => /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(t.url)));
  const p = view.project(route.points[1]);
  assert.ok(p.x > 0 && p.x < 360 && p.y > 0 && p.y < 300);
});

test('fetchArea: snelste server wint, een falende server houdt niet op', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (calls.length === 1) return { ok: false, status: 504 };
    return { ok: true, text: async () => JSON.stringify({ elements: [{ type: 'way', tags: { highway: 'residential' }, geometry: [pt(0, 0), pt(1, 0)] }] }) };
  };
  const ways = await RoutePlan.fetchArea({ lat: LAT, lon: LON }, 2000, fetchImpl);
  assert.equal(ways.length, 1);
});

test('fetchArea: alle servers falen geeft een leesbare reden per server', async () => {
  const fetchImpl = async () => ({ ok: false, status: 429 });
  await assert.rejects(RoutePlan.fetchArea({ lat: LAT, lon: LON }, 2000, fetchImpl), /overpass-api\.de: HTTP 429; .*kumi\.systems: HTTP 429; .*private\.coffee: HTTP 429/);
});
