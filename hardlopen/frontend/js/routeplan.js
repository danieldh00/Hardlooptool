// Routeplanner (0.13): rondje van gewenste afstand vanaf een startpunt, met
// verlichting als hoofdcriterium. Wegen komen uit OpenStreetMap (Overpass,
// gratis, geen sleutel); de browser haalt ze zelf op en rekent de route zelf
// uit, zodat er niets op de server of in een externe routing-dienst hoeft te
// draaien. Ook te require()'en voor tests (geen DOM nodig).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RoutePlan = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const OVERPASS_URLS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
  ];
  const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
  const CACHE_DAYS = 7;

  const HIGHWAYS = ['footway', 'path', 'pedestrian', 'cycleway', 'track', 'residential', 'living_street', 'service', 'unclassified', 'tertiary', 'secondary', 'primary', 'tertiary_link', 'secondary_link', 'primary_link', 'road'];
  // Straten zonder lit-tag waarvan we aannemen dat ze in Nederland verlicht zijn.
  const ASSUMED_LIT_ROADS = new Set(['residential', 'living_street', 'tertiary', 'secondary', 'primary', 'tertiary_link', 'secondary_link', 'primary_link']);
  const BUSY_ROADS = new Set(['primary', 'secondary', 'primary_link', 'secondary_link']);
  const LIT_YES = new Set(['yes', 'automatic', '24/7', 'sunset-sunrise']);
  const PAVED = new Set(['asphalt', 'paved', 'concrete', 'paving_stones', 'sett', 'concrete:plates', 'concrete:lanes', 'metal', 'cobblestone', 'bricks', 'brick']);
  const UNPAVED = new Set(['unpaved', 'gravel', 'fine_gravel', 'dirt', 'ground', 'sand', 'grass', 'mud', 'earth', 'compacted', 'woodchips', 'pebblestone', 'gravel;dirt']);

  // verlichting: 'strict' = alleen verlicht of woonstraat, 'prefer' = onverlicht
  // mag maar kost veel, 'off' = maakt niet uit.
  // forestPaths: bospaden (highway=track/path) toestaan, los van verlichting.
  const DEFAULT_PREFS = { km: 8, lit: 'strict', forestPaths: false, pavedOnly: false, avoidBusy: true };

  const LIT_COST = { yes: 1, assumed: 1.1, dark: 1 };

  // ---------- OSM-data ----------

  /** Overpass-query voor alle bruikbare wegen binnen `radius` meter van het midden. */
  function overpassQuery(center, radius) {
    const filter = `^(${HIGHWAYS.join('|')})$`;
    return `[out:json][timeout:40];way(around:${Math.round(radius)},${center.lat},${center.lon})["highway"~"${filter}"];out tags geom;`;
  }

  /** Zet het Overpass-antwoord om naar een lijst `{ tags, geometry }`. */
  function parseOverpass(json) {
    return ((json && json.elements) || [])
      .filter((el) => el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length >= 2)
      .map((el) => ({ tags: el.tags || {}, geometry: el.geometry.map((p) => ({ lat: p.lat, lon: p.lon })) }));
  }

  /**
   * Beoordeelt een OSM-weg voor lopen. Geeft null als je er niet mag of kunt
   * lopen, anders { lit: 'yes'|'assumed'|'dark', paved, busy, highway }.
   */
  function classifyWay(tags) {
    const highway = tags.highway;
    if (!HIGHWAYS.includes(highway) || tags.area === 'yes' || tags.foot === 'no') return null;
    if ((tags.access === 'no' || tags.access === 'private') && !['yes', 'permissive', 'designated'].includes(tags.foot)) return null;

    let lit;
    if (LIT_YES.has(tags.lit)) lit = 'yes';
    else if (tags.lit === 'no' || tags.lit === 'disused') lit = 'dark';
    else if (tags.lit) lit = 'assumed'; // limited, interval, ...
    else if (ASSUMED_LIT_ROADS.has(highway) || ['sidewalk', 'crossing'].includes(tags.footway)) lit = 'assumed';
    else lit = 'dark';

    let paved;
    if (PAVED.has(tags.surface)) paved = true;
    else if (UNPAVED.has(tags.surface)) paved = false;
    else if (highway === 'track') paved = tags.tracktype === 'grade1';
    else paved = highway !== 'path';

    return { lit, paved, busy: BUSY_ROADS.has(highway), highway };
  }

  // ---------- graaf ----------

  const EARTH = 6371000;
  const rad = (deg) => (deg * Math.PI) / 180;

  /** Afstand in meter tussen twee punten (equirectangular, ruim genoeg op deze schaal). */
  function distance(lat1, lon1, lat2, lon2) {
    const x = rad(lon2 - lon1) * Math.cos(rad((lat1 + lat2) / 2));
    const y = rad(lat2 - lat1);
    return Math.sqrt(x * x + y * y) * EARTH;
  }

  /** Vermenigvuldiger op de lengte: hoe liever we er lopen, hoe lager. Infinity = verboden. */
  function edgeFactor(info, prefs) {
    if (!prefs.forestPaths && (info.highway === 'track' || info.highway === 'path')) return Infinity;
    let f = 1;
    if (info.lit === 'dark') {
      if (prefs.lit === 'strict') return Infinity;
      if (prefs.lit === 'prefer') f *= 6;
    } else if (info.lit === 'assumed' && prefs.lit !== 'off') {
      f *= 1.1;
    }
    if (!info.paved) {
      if (prefs.pavedOnly) return Infinity;
      f *= 1.15;
    }
    if (info.busy && prefs.avoidBusy) f *= 3;
    if (['footway', 'path', 'pedestrian', 'cycleway'].includes(info.highway)) f *= 0.9;
    return f;
  }

  /** Bouwt een graaf met één knoop per OSM-punt; wegen delen knopen via gelijke coördinaten. */
  function buildGraph(ways, prefsIn) {
    const prefs = { ...DEFAULT_PREFS, ...prefsIn };
    const ids = new Map();
    const lat = [];
    const lon = [];
    const adj = [];
    const nodeOf = (p) => {
      const key = `${Math.round(p.lat * 1e7)},${Math.round(p.lon * 1e7)}`;
      let id = ids.get(key);
      if (id === undefined) {
        id = lat.length;
        ids.set(key, id);
        lat.push(p.lat);
        lon.push(p.lon);
        adj.push([]);
      }
      return id;
    };
    let usable = 0;
    for (const way of ways) {
      const info = classifyWay(way.tags);
      if (!info) continue;
      const factor = edgeFactor(info, prefs);
      if (!Number.isFinite(factor)) continue;
      usable++;
      let prev = nodeOf(way.geometry[0]);
      for (let i = 1; i < way.geometry.length; i++) {
        const next = nodeOf(way.geometry[i]);
        if (next === prev) continue;
        const len = distance(lat[prev], lon[prev], lat[next], lon[next]);
        const key = prev < next ? prev * 4194304 + next : next * 4194304 + prev;
        const edge = { len, cost: len * factor, lit: info.lit, paved: info.paved, busy: info.busy, key };
        adj[prev].push({ ...edge, to: next });
        adj[next].push({ ...edge, to: prev });
        prev = next;
      }
    }
    // Samenhangende delen: een start midden in een afgesloten stukje levert geen route.
    const comp = new Int32Array(lat.length).fill(-1);
    const compLen = [];
    for (let s = 0; s < lat.length; s++) {
      if (comp[s] >= 0) continue;
      const id = compLen.length;
      let total = 0;
      const stack = [s];
      comp[s] = id;
      while (stack.length) {
        const n = stack.pop();
        for (const e of adj[n]) {
          total += e.len;
          if (comp[e.to] < 0) {
            comp[e.to] = id;
            stack.push(e.to);
          }
        }
      }
      compLen.push(total / 2);
    }
    return { count: lat.length, lat, lon, adj, comp, compLen, usableWays: usable, prefs };
  }

  // ---------- kortste pad ----------

  /** Kleine binaire min-heap op prioriteit. */
  function makeHeap() {
    const pri = [];
    const val = [];
    return {
      size: () => pri.length,
      push(p, v) {
        let i = pri.length;
        pri.push(p);
        val.push(v);
        while (i > 0) {
          const parent = (i - 1) >> 1;
          if (pri[parent] <= p) break;
          pri[i] = pri[parent];
          val[i] = val[parent];
          i = parent;
        }
        pri[i] = p;
        val[i] = v;
      },
      pop() {
        const top = val[0];
        const lastP = pri.pop();
        const lastV = val.pop();
        const n = pri.length;
        if (n > 0) {
          let i = 0;
          for (;;) {
            let c = 2 * i + 1;
            if (c >= n) break;
            if (c + 1 < n && pri[c + 1] < pri[c]) c++;
            if (pri[c] >= lastP) break;
            pri[i] = pri[c];
            val[i] = val[c];
            i = c;
          }
          pri[i] = lastP;
          val[i] = lastV;
        }
        return top;
      },
    };
  }

  /** Kortste pad (op kosten) van `from` naar `to`; wegdelen in `used` kosten 25x zodat we niet heen en terug lopen. */
  function shortestPath(graph, from, to, used) {
    const dist = new Float64Array(graph.count).fill(Infinity);
    const prevNode = new Int32Array(graph.count).fill(-1);
    const prevEdge = new Array(graph.count);
    const heap = makeHeap();
    dist[from] = 0;
    heap.push(0, from);
    const done = new Uint8Array(graph.count);
    while (heap.size() > 0) {
      const n = heap.pop();
      if (done[n]) continue;
      done[n] = 1;
      if (n === to) break;
      for (const e of graph.adj[n]) {
        if (done[e.to]) continue;
        const d = dist[n] + (used && used.has(e.key) ? e.cost * 25 : e.cost);
        if (d < dist[e.to]) {
          dist[e.to] = d;
          prevNode[e.to] = n;
          prevEdge[e.to] = e;
          heap.push(d, e.to);
        }
      }
    }
    if (dist[to] === Infinity) return null;
    const nodes = [to];
    const edges = [];
    for (let n = to; n !== from; n = prevNode[n]) {
      edges.push(prevEdge[n]);
      nodes.push(prevNode[n]);
    }
    return { nodes: nodes.reverse(), edges: edges.reverse() };
  }

  // ---------- routes maken ----------

  /** Deterministische toevalsgenerator, zodat "andere routes" een nieuw zaad is. */
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Dichtstbijzijnde knoop (in een deel dat groot genoeg is) bij een punt. */
  function nearestNode(graph, point, minComponentLength) {
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < graph.count; i++) {
      if (graph.compLen[graph.comp[i]] < minComponentLength) continue;
      const d = distance(point.lat, point.lon, graph.lat[i], graph.lon[i]);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return { node: best, distance: bestDist };
  }

  /** Punt op `meters` afstand van `from` in richting `bearing` (radialen, 0 = noord). */
  function pointAt(from, bearing, meters) {
    return {
      lat: from.lat + ((meters * Math.cos(bearing)) / EARTH) * (180 / Math.PI),
      lon: from.lon + ((meters * Math.sin(bearing)) / (EARTH * Math.cos(rad(from.lat)))) * (180 / Math.PI),
    };
  }

  /** Cijfers over een route: afstand en aandeel per verlichtingsklasse. */
  function routeStats(edges) {
    let total = 0;
    const lit = { yes: 0, assumed: 0, dark: 0 };
    let unpaved = 0;
    let busy = 0;
    let overlap = 0;
    const seen = new Set();
    for (const e of edges) {
      total += e.len;
      lit[e.lit] += e.len;
      if (!e.paved) unpaved += e.len;
      if (e.busy) busy += e.len;
      if (seen.has(e.key)) overlap += e.len;
      seen.add(e.key);
    }
    const share = (v) => (total ? v / total : 0);
    return { distance: total, litYes: share(lit.yes), litAssumed: share(lit.assumed), litDark: share(lit.dark), unpaved: share(unpaved), busy: share(busy), overlap: share(overlap) };
  }

  /** Hoogste aandeel dat een route een wegdeel twee keer mag lopen (heen en terug, uitstapjes). */
  const MAX_OVERLAP = 0.02;

  /** Eén kandidaat: start → punt 1 → punt 2 → start, met bijstellen van de straal tot de afstand klopt. */
  function tryLoop(graph, startNode, start, targetM, theta, shapes, minComponent) {
    let radius = targetM / 4;
    let best = null;
    for (let iter = 0; iter < 4; iter++) {
      const p1 = nearestNode(graph, pointAt(start, theta, radius * shapes.f1), minComponent).node;
      const p2 = nearestNode(graph, pointAt(start, theta + shapes.turn, radius * shapes.f2), minComponent).node;
      if (p1 < 0 || p2 < 0 || p1 === startNode || p2 === startNode || p1 === p2) return best;
      const used = new Set();
      const edges = [];
      const nodes = [];
      let ok = true;
      for (const [a, b] of [[startNode, p1], [p1, p2], [p2, startNode]]) {
        const leg = shortestPath(graph, a, b, used);
        if (!leg) {
          ok = false;
          break;
        }
        for (const e of leg.edges) used.add(e.key);
        edges.push(...leg.edges);
        nodes.push(...(nodes.length ? leg.nodes.slice(1) : leg.nodes));
      }
      if (!ok) return best;
      const length = edges.reduce((sum, e) => sum + e.len, 0);
      const off = Math.abs(length - targetM) / targetM;
      const doubled = routeStats(edges).overlap;
      const rank = off + doubled * 2;
      if (!best || rank < best.rank) best = { nodes, edges, off, rank };
      if (off < 0.05 && doubled <= MAX_OVERLAP) break;
      radius *= Math.min(1.6, Math.max(0.6, targetM / length));
    }
    return best;
  }

  /** Wegdelen als reeks { lit, points } voor de kleuren op de kaart. */
  function segmentsOf(graph, nodes, edges) {
    const segments = [];
    let current = null;
    edges.forEach((e, i) => {
      const from = { lat: graph.lat[nodes[i]], lon: graph.lon[nodes[i]] };
      const to = { lat: graph.lat[nodes[i + 1]], lon: graph.lon[nodes[i + 1]] };
      if (!current || current.lit !== e.lit) {
        current = { lit: e.lit, points: [from] };
        segments.push(current);
      }
      current.points.push(to);
    });
    return segments;
  }

  /** Wegdelen die de route een tweede keer loopt, als reeks [van, naar]-punten. */
  function doubledOf(graph, nodes, edges) {
    const seen = new Set();
    const doubled = [];
    edges.forEach((e, i) => {
      if (seen.has(e.key)) {
        doubled.push([
          { lat: graph.lat[nodes[i]], lon: graph.lon[nodes[i]] },
          { lat: graph.lat[nodes[i + 1]], lon: graph.lon[nodes[i + 1]] },
        ]);
      }
      seen.add(e.key);
    });
    return doubled;
  }

  /**
   * Maakt routes. Geeft { routes, error }; `routes` is gesorteerd van best naar
   * minder goed. Async zodat de pagina tussendoor kan tekenen.
   */
  async function generateLoops(graph, start, km, options = {}) {
    const targetM = km * 1000;
    const count = options.count || 12;
    const keep = options.keep || 3;
    const rng = mulberry32(options.seed || 1);
    const minComponent = Math.min(targetM * 0.8, 3000);
    const startHit = nearestNode(graph, start, minComponent);
    if (startHit.node < 0) return { routes: [], error: 'netwerk' };
    if (startHit.distance > 600) return { routes: [], error: 'start' };
    const startNode = startHit.node;
    const startPoint = { lat: graph.lat[startNode], lon: graph.lon[startNode] };

    const candidates = [];
    for (let k = 0; k < count; k++) {
      const theta = (k / count) * 2 * Math.PI + rng() * 0.4;
      const turn = (rng() < 0.5 ? -1 : 1) * (1 + rng() * 0.5);
      const shapes = { f1: 0.9 + rng() * 0.3, f2: 0.9 + rng() * 0.3, turn };
      const loop = tryLoop(graph, startNode, startPoint, targetM, theta, shapes, minComponent);
      if (loop && loop.off < 0.2) {
        const stats = routeStats(loop.edges);
        const score = loop.off * 4 + stats.overlap * 3 + stats.litDark * 4 + stats.litAssumed * 0.3 + stats.busy + stats.unpaved * 0.3;
        if (stats.overlap <= MAX_OVERLAP) candidates.push({ loop, stats, score, keys: new Set(loop.edges.map((e) => e.key)) });
      }
      if (options.onProgress) options.onProgress((k + 1) / count);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    candidates.sort((a, b) => a.score - b.score);
    const picked = [];
    for (const c of candidates) {
      const similar = picked.some((p) => {
        let shared = 0;
        for (const key of c.keys) if (p.keys.has(key)) shared++;
        return shared / Math.min(c.keys.size, p.keys.size) > 0.6;
      });
      if (!similar) picked.push(c);
      if (picked.length >= keep) break;
    }
    const routes = picked.map((c) => ({
      stats: c.stats,
      score: c.score,
      points: c.loop.nodes.map((n) => ({ lat: graph.lat[n], lon: graph.lon[n] })),
      segments: segmentsOf(graph, c.loop.nodes, c.loop.edges),
      doubled: doubledOf(graph, c.loop.nodes, c.loop.edges),
    }));
    return { routes, error: routes.length ? null : 'geen' };
  }

  // ---------- export en kaart ----------

  const xml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

  /** GPX 1.1 met één track; laadt in Garmin Connect, Strava, Komoot en de meeste horloge-apps. */
  function toGpx(route, name) {
    const pts = route.points.map((p) => `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"></trkpt>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Hardlooptool" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${xml(name)}</name></metadata>
  <trk>
    <name>${xml(name)}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
  }

  /** Tegels en projectie om een route op een OSM-achtergrond te tekenen. */
  function mapView(points, width, height, view) {
    const pad = 16;
    const px = (lat, lon, z) => worldPx(lat, lon, z);
    const lats = points.map((p) => p.lat);
    const lons = points.map((p) => p.lon);
    const box = { n: Math.max(...lats), s: Math.min(...lats), w: Math.min(...lons), e: Math.max(...lons) };
    let zoom = 17;
    for (; zoom > 3; zoom--) {
      const a = px(box.n, box.w, zoom);
      const b = px(box.s, box.e, zoom);
      if (b.x - a.x <= width - 2 * pad && b.y - a.y <= height - 2 * pad) break;
    }
    const fitZoom = zoom;
    let center = { lat: (box.n + box.s) / 2, lon: (box.w + box.e) / 2 };
    if (view && view.zoom) {
      zoom = Math.min(19, Math.max(3, view.zoom));
      center = view.center || center;
    }
    const a = px(box.n, box.w, zoom);
    const b = px(box.s, box.e, zoom);
    const mid = view && view.zoom && view.center ? px(center.lat, center.lon, zoom) : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const originX = mid.x - width / 2;
    const originY = mid.y - height / 2;
    const tiles = [];
    const max = 2 ** zoom;
    for (let tx = Math.floor(originX / 256); tx <= Math.floor((originX + width) / 256); tx++) {
      for (let ty = Math.floor(originY / 256); ty <= Math.floor((originY + height) / 256); ty++) {
        if (ty < 0 || ty >= max) continue;
        tiles.push({ url: `https://tile.openstreetmap.org/${zoom}/${((tx % max) + max) % max}/${ty}.png`, left: tx * 256 - originX, top: ty * 256 - originY });
      }
    }
    const project = (p) => {
      const q = px(p.lat, p.lon, zoom);
      return { x: q.x - originX, y: q.y - originY };
    };
    return { zoom, fitZoom, center: unWorldPx(mid.x, mid.y, zoom), tiles, project };
  }

  /** Wereldpixel (Web Mercator, 256px-tegels) bij een coördinaat en zoomniveau. */
  function worldPx(lat, lon, z) {
    const size = 256 * 2 ** z;
    return { x: ((lon + 180) / 360) * size, y: ((1 - Math.log(Math.tan(rad(lat)) + 1 / Math.cos(rad(lat))) / Math.PI) / 2) * size };
  }

  /** Omgekeerde van worldPx: coördinaat bij een wereldpixel. */
  function unWorldPx(x, y, z) {
    const size = 256 * 2 ** z;
    const n = Math.PI - (2 * Math.PI * y) / size;
    return { lat: (Math.atan(Math.sinh(n)) * 180) / Math.PI, lon: (x / size) * 360 - 180 };
  }

  /** Verschuift het kaartmidden `dx`/`dy` schermpixels (slepen). */
  function panCenter(center, zoom, dx, dy) {
    const c = worldPx(center.lat, center.lon, zoom);
    return unWorldPx(c.x - dx, c.y - dy, zoom);
  }

  /** Kaartmidden na zoomen rond schermpunt (fx, fy) in een kader van width x height; houdt dat punt vast. */
  function zoomCenter(center, zoom, newZoom, fx, fy, width, height) {
    const c = worldPx(center.lat, center.lon, zoom);
    const gx = c.x + (fx - width / 2);
    const gy = c.y + (fy - height / 2);
    const k = 2 ** (newZoom - zoom);
    return unWorldPx(gx * k - (fx - width / 2), gy * k - (fy - height / 2), newZoom);
  }

  // ---------- netwerk ----------

  /** Haalt de wegen rond het startpunt op; probeert meerdere Overpass-servers en bewaart het antwoord een week. */
  async function fetchArea(center, radius, fetchImpl = fetch) {
    const key = `route-${center.lat.toFixed(3)}-${center.lon.toFixed(3)}-${Math.round(radius / 500)}`;
    const cacheUrl = `https://hardlopen.invalid/${key}`;
    const cache = typeof caches !== 'undefined' ? await caches.open('hardlopen-route').catch(() => null) : null;
    if (cache) {
      const hit = await cache.match(cacheUrl).catch(() => null);
      if (hit && Date.now() - Number(hit.headers.get('x-saved') || 0) < CACHE_DAYS * 86400000) return parseOverpass(await hit.json());
    }
    // Alle servers tegelijk: de snelste die antwoordt wint, een trage of
    // overbelaste server (429/504) houdt de rest niet op.
    const controllers = OVERPASS_URLS.map(() => new AbortController());
    const attempt = async (url, controller) => {
      const timer = setTimeout(() => controller.abort(), 40000);
      try {
        const res = await fetchImpl(url, {
          method: 'POST',
          credentials: 'omit',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(overpassQuery(center, radius))}`,
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        const json = JSON.parse(text);
        if (!Array.isArray(json.elements) || (json.elements.length === 0 && /error|timed out/i.test(json.remark || ''))) throw new Error(json.remark || 'leeg antwoord');
        return { text, json };
      } catch (err) {
        throw new Error(`${new URL(url).hostname}: ${err.name === 'AbortError' ? 'te traag' : err.message}`);
      } finally {
        clearTimeout(timer);
      }
    };
    let won;
    try {
      won = await Promise.any(OVERPASS_URLS.map((url, i) => attempt(url, controllers[i])));
    } catch (err) {
      throw new Error((err.errors || [err]).map((e) => e.message).join('; '));
    } finally {
      controllers.forEach((c) => c.abort());
    }
    if (cache) await cache.put(cacheUrl, new Response(won.text, { headers: { 'x-saved': String(Date.now()), 'Content-Type': 'application/json' } })).catch(() => {});
    return parseOverpass(won.json);
  }

  /** Adres of plaats zoeken (OpenStreetMap Nominatim). */
  async function geocode(query, fetchImpl = fetch) {
    const q = new URLSearchParams({ q: query, format: 'json', limit: '1', countrycodes: 'nl,be,de', 'accept-language': 'nl' });
    const res = await fetchImpl(`${NOMINATIM_URL}?${q}`, { credentials: 'omit', referrerPolicy: 'origin' });
    if (!res.ok) throw new Error('Zoeken mislukt');
    const hit = (await res.json())[0];
    if (!hit) return null;
    return { name: String(hit.display_name).split(',').slice(0, 3).join(',').trim(), lat: Number(hit.lat), lon: Number(hit.lon) };
  }

  return { DEFAULT_PREFS, classifyWay, overpassQuery, parseOverpass, buildGraph, generateLoops, shortestPath, routeStats, toGpx, mapView, panCenter, zoomCenter, fetchArea, geocode, distance, pointAt };
});
