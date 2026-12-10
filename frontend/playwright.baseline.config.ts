import { defineConfig, devices } from '@playwright/test'

/**
 * Visual baseline (see e2e/baseline/capture.spec.ts). BASELINE_TARGET=old serves the old static app,
 * BASELINE_TARGET=new serves the SPA build. Screenshots are only compared locally, not in CI.
 */
const target = process.env.BASELINE_TARGET ?? 'old'
const port = target === 'old' ? 4180 : 4173
const executablePath = process.env.PW_CHROMIUM_PATH

export default defineConfig({
  testDir: './e2e/baseline',
  testMatch: 'capture.spec.ts',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${String(port)}`,
    locale: 'nl-NL',
    timezoneId: 'Europe/Amsterdam',
    serviceWorkers: 'block',
    colorScheme: 'light',
    deviceScaleFactor: 1,
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    { name: 'desktop-1440', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile-375', use: { ...devices['Desktop Chrome'], viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
  ],
  webServer:
    target === 'old'
      ? { command: 'node e2e/baseline/serve-old.mjs', port, reuseExistingServer: true }
      : { command: `npm run build-only && npx vite preview --port ${String(port)} --strictPort`, port, reuseExistingServer: true, timeout: 120_000 },
})
