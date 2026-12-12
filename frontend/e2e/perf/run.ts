/**
 * Performance check: old app against the new SPA per screen, on desktop and on mobile 4G.
 *
 *   node --experimental-strip-types e2e/perf/run.ts [--runs 5] [--base-dist <dir>] [--out e2e/perf/out]
 *
 * - "old"   = the static legacy app (hardlopen/frontend), "after" = the SPA build in dist/,
 *   "before" = optional build of the base branch (--base-dist), so a PR shows old / before / after.
 * - Profiles: desktop (no throttling) and mobile (375 px, 4G 150 ms RTT / 1.6 Mbit/s, CPU 4x).
 * - Metrics per screen, median of N runs: first load (cold cache), F5 (warm cache), menu click (tab bar).
 * - Budget (exit code 1 on failure): main bundle <= 50 KB gzip; first load <= 1.2 x old (+ 50 ms noise floor).
 * The API is mocked with the baseline fixtures; every mocked answer takes one RTT.
 */
import {
  appendFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";

import { detailFor, FIXED_NOW, snapshot } from "../baseline/fixtures.ts";
import { createStaticServer } from "./serve.ts";

const args = process.argv.slice(2);
const arg = (name: string, fallback: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined
    ? (args[i + 1] as string)
    : fallback;
};
const RUNS = Number(arg("runs", "5"));
const OUT = arg("out", "e2e/perf/out");
const BASE_DIST = args.includes("--base-dist") ? arg("base-dist", "") : null;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OLD_ROOT = fileURLToPath(
  new URL("../../../hardlopen/frontend/", import.meta.url),
);
const NEW_ROOT = `${ROOT}dist/`;

const MAIN_BUNDLE_BUDGET_KB = 50;
const FIRST_LOAD_FACTOR = 1.2;
const NOISE_FLOOR_MS = 50;

interface Profile {
  name: "desktop" | "mobile";
  viewport: { width: number; height: number };
  mobile: boolean;
  rttMs: number;
  /** bytes per second, or -1 for unlimited */
  down: number;
  up: number;
  cpu: number;
}
const profiles: Profile[] = [
  {
    name: "desktop",
    viewport: { width: 1440, height: 900 },
    mobile: false,
    rttMs: 20,
    down: -1,
    up: -1,
    cpu: 1,
  },
  {
    name: "mobile",
    viewport: { width: 375, height: 812 },
    mobile: true,
    rttMs: 150,
    down: (1.6 * 1024 * 1024) / 8,
    up: (750 * 1024) / 8,
    cpu: 4,
  },
];

const screens = [
  { name: "home", hash: "#/" },
  { name: "plan", hash: "#/plan" },
  { name: "coach", hash: "#/coach" },
  { name: "history", hash: "#/history" },
  { name: "settings", hash: "#/settings" },
];
/** Screens reachable from the tab bar; these get a menu-click measurement. */
const menuScreens = [
  { name: "plan", heading: "Planning" },
  { name: "coach", heading: "Coach" },
  { name: "settings", heading: "Instellingen" },
];

type Metric = "first" | "reload" | "menu";
interface Sample {
  ms: number;
  requests: number;
  kb: number;
}
type Results = Record<string, Record<string, Partial<Record<Metric, Sample>>>>; // profile -> screen -> metric

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

async function mockApi(context: BrowserContext, rttMs: number): Promise<void> {
  await context.route(/\/(api|sanctum)\//, async (route) => {
    const path = new URL(route.request().url()).pathname;
    await new Promise((resolve) => setTimeout(resolve, rttMs));
    if (path === "/sanctum/csrf-cookie")
      return route.fulfill({
        status: 204,
        headers: { "Set-Cookie": "XSRF-TOKEN=perf; Path=/" },
      });
    if (path.endsWith("/api/auth/status"))
      return route.fulfill({
        json: { authenticated: true, configured: true, version: "0.0.0-perf" },
      });
    if (path.endsWith("/api/me"))
      return route.fulfill({
        json: {
          id: "3f2b6c1e-8a4d-4c55-9a77-2b1d0c9e7f10",
          name: "Perf",
          email: "perf@example.test",
        },
      });
    if (path.endsWith("/api/sync")) return route.fulfill({ json: snapshot });
    const detail = /\/api\/activities\/([^/]+)\/detail$/.exec(path);
    if (detail?.[1])
      return route.fulfill({ json: detailFor(decodeURIComponent(detail[1])) });
    return route.fulfill({ status: 404, json: { error: "not_found" } });
  });
}

async function newPage(
  browser: Browser,
  profile: Profile,
): Promise<{
  page: Page;
  context: BrowserContext;
  counters: { requests: number; bytes: number };
}> {
  const context = await browser.newContext({
    viewport: profile.viewport,
    isMobile: profile.mobile,
    hasTouch: profile.mobile,
    locale: "nl-NL",
    timezoneId: "Europe/Amsterdam",
    serviceWorkers: "block",
    deviceScaleFactor: 1,
  });
  await mockApi(context, profile.rttMs);
  const page = await context.newPage();
  await page.clock.setFixedTime(FIXED_NOW);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: profile.rttMs,
    downloadThroughput: profile.down,
    uploadThroughput: profile.up,
  });
  if (profile.cpu > 1)
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: profile.cpu });
  const counters = { requests: 0, bytes: 0 };
  cdp.on("Network.loadingFinished", (event: { encodedDataLength: number }) => {
    counters.requests += 1;
    counters.bytes += event.encodedDataLength;
  });
  return { page, context, counters };
}

/** The screen shows its heading (both apps render a heading in `#app`). `expected` is the heading of the target screen; without it `previous` must differ. */
async function waitForScreen(
  page: Page,
  previous: string | null,
  expected: string | null = null,
): Promise<string> {
  const handle = await page.waitForFunction(
    ({ prev, want }) => {
      const heading = document.querySelector<HTMLElement>("#app h1, #app h2");
      const text = (heading?.textContent ?? "").trim();
      if (want !== null) return text === want ? text : false;
      return text !== "" && text !== prev ? text : false;
    },
    { prev: previous, want: expected },
    { timeout: 60_000, polling: "raf" },
  );
  return (await handle.jsonValue()) as string;
}

async function measure(
  browser: Browser,
  baseUrl: string,
  profile: Profile,
  results: Results,
): Promise<void> {
  const samples: Record<string, Record<Metric, Sample[]>> = {};
  const push = (screen: string, metric: Metric, sample: Sample): void => {
    (samples[screen] ??= { first: [], reload: [], menu: [] })[metric].push(
      sample,
    );
  };
  for (const screen of screens) {
    for (let run = 0; run < RUNS; run++) {
      const { page, context, counters } = await newPage(browser, profile);
      let t0 = performance.now();
      await page.goto(`${baseUrl}/${screen.hash}`, { waitUntil: "commit" });
      await waitForScreen(page, null);
      push(screen.name, "first", {
        ms: performance.now() - t0,
        requests: counters.requests,
        kb: counters.bytes / 1024,
      });
      await page.waitForLoadState("networkidle");
      counters.requests = 0;
      counters.bytes = 0;
      t0 = performance.now();
      await page.reload({ waitUntil: "commit" });
      await waitForScreen(page, null);
      push(screen.name, "reload", {
        ms: performance.now() - t0,
        requests: counters.requests,
        kb: counters.bytes / 1024,
      });
      await context.close();
    }
  }
  for (let run = 0; run < RUNS; run++) {
    const { page, context, counters } = await newPage(browser, profile);
    await page.goto(`${baseUrl}/#/`, { waitUntil: "commit" });
    let heading = await waitForScreen(page, null);
    await page.waitForLoadState("networkidle");
    for (const { name, heading: expected } of menuScreens) {
      counters.requests = 0;
      counters.bytes = 0;
      const t0 = performance.now();
      await page.locator(`a[href="#/${name}"]:visible`).first().click();
      const next = await waitForScreen(page, heading, expected);
      push(name, "menu", {
        ms: performance.now() - t0,
        requests: counters.requests,
        kb: counters.bytes / 1024,
      });
      await page.waitForLoadState("networkidle");
      heading = next;
      // Back home for the next click (not measured).
      await page.locator('a[href="#/"]:visible').first().click();
      await page.waitForFunction(
        () => location.hash === "#/" || location.hash === "",
        undefined,
        { polling: "raf" },
      );
      heading = await waitForScreen(page, heading);
      await page.waitForLoadState("networkidle");
    }
    await context.close();
  }
  const profileResults: Results[string] = {};
  for (const [screen, byMetric] of Object.entries(samples)) {
    profileResults[screen] = {};
    for (const metric of ["first", "reload", "menu"] as const) {
      const list = byMetric[metric];
      if (list.length === 0) continue;
      profileResults[screen][metric] = {
        ms: Math.round(median(list.map((s) => s.ms))),
        requests: Math.round(median(list.map((s) => s.requests))),
        kb: Math.round(median(list.map((s) => s.kb))),
      };
    }
  }
  results[profile.name] = profileResults;
}

/** Largest entry chunk of a Vite build (`index-*.js`), gzipped like Caddy does. */
function mainBundleKb(dist: string): number {
  const dir = `${dist}assets/`;
  const file = readdirSync(dir).find((name) => /^index-.*\.js$/.test(name));
  if (!file) throw new Error(`No index-*.js in ${dir}`);
  return gzipSync(readFileSync(`${dir}${file}`)).length / 1024;
}

async function run(): Promise<void> {
  const executablePath = process.env.PW_CHROMIUM_PATH;
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {},
  );
  const targets: Record<string, string> = {
    old: OLD_ROOT,
    after: NEW_ROOT,
    ...(BASE_DIST
      ? { before: BASE_DIST.endsWith("/") ? BASE_DIST : `${BASE_DIST}/` }
      : {}),
  };
  const all: Record<string, Results> = {};
  const only = arg("only", "");
  for (const [name, root] of Object.entries(targets)) {
    if (only && only !== name) continue;
    const server = createStaticServer(root);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    all[name] = {};
    for (const profile of profiles) {
      console.log(`measuring ${name} / ${profile.name} ...`);
      await measure(browser, baseUrl, profile, all[name]);
    }
    server.close();
  }
  await browser.close();

  const bundle = {
    after: mainBundleKb(NEW_ROOT),
    ...(BASE_DIST ? { before: mainBundleKb(targets.before as string) } : {}),
  };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    `${OUT}/perf.json`,
    JSON.stringify({ runs: RUNS, bundle, results: all }, null, 2),
  );

  const failures: string[] = [];
  const lines: string[] = [];
  lines.push(`### Prestatiemeting (mediaan van ${String(RUNS)} runs)`, "");
  lines.push(
    `Hoofdbundel: **${bundle.after.toFixed(1)} KB gzip** (budget ${String(MAIN_BUNDLE_BUDGET_KB)} KB)${bundle.before === undefined ? "" : `, vóór deze PR ${bundle.before.toFixed(1)} KB`}`,
    "",
  );
  if (bundle.after > MAIN_BUNDLE_BUDGET_KB)
    failures.push(
      `Hoofdbundel ${bundle.after.toFixed(1)} KB gzip is groter dan ${String(MAIN_BUNDLE_BUDGET_KB)} KB`,
    );
  const hasBefore = BASE_DIST !== null;
  lines.push(
    `| Profiel | Scherm | Meting | Oud (ms) | ${hasBefore ? "Nieuw vóór (ms) | " : ""}Nieuw na (ms) | Na / oud | Verzoeken (na) | KB (na) |`,
  );
  lines.push(
    `|---|---|---|---:|${hasBefore ? "---:|" : ""}---:|---:|---:|---:|`,
  );
  for (const profile of profiles) {
    for (const screen of screens) {
      for (const metric of ["first", "reload", "menu"] as const) {
        const oldS = all.old?.[profile.name]?.[screen.name]?.[metric];
        const afterS = all.after?.[profile.name]?.[screen.name]?.[metric];
        if (!oldS || !afterS) continue;
        const beforeS = all.before?.[profile.name]?.[screen.name]?.[metric];
        const ratio = afterS.ms / oldS.ms;
        const label = {
          first: "eerste lading",
          reload: "F5",
          menu: "menuklik",
        }[metric];
        lines.push(
          `| ${profile.name} | ${screen.name} | ${label} | ${String(oldS.ms)} | ${hasBefore ? `${String(beforeS?.ms ?? "-")} | ` : ""}${String(afterS.ms)} | ${ratio.toFixed(2)}x | ${String(afterS.requests)} | ${String(afterS.kb)} |`,
        );
        if (
          metric === "first" &&
          afterS.ms > oldS.ms * FIRST_LOAD_FACTOR &&
          afterS.ms - oldS.ms > NOISE_FLOOR_MS
        ) {
          failures.push(
            `${profile.name}/${screen.name}: eerste lading ${String(afterS.ms)} ms is ${ratio.toFixed(2)}x oud (${String(oldS.ms)} ms), budget ${String(FIRST_LOAD_FACTOR)}x`,
          );
        }
      }
    }
  }
  lines.push(
    "",
    failures.length === 0
      ? "Budget gehaald."
      : `**Budget niet gehaald:**\n${failures.map((f) => `- ${f}`).join("\n")}`,
  );
  const markdown = lines.join("\n");
  writeFileSync(`${OUT}/perf.md`, markdown);
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  if (failures.length > 0) process.exitCode = 1;
}

await run();
