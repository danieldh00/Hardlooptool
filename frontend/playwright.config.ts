import { defineConfig, devices } from '@playwright/test'

/**
 * Playwright runs e2e, layout and accessibility (axe) checks against the production build
 * (`vite preview`). The API is mocked per test with `page.route`, so no backend is needed.
 * Layout is checked at the two widths from the standard: 1440 px (desktop) and 375 px (phone).
 *
 * The `iphone-webkit` project needs `npx playwright install --with-deps webkit`; run the others with
 * `--project desktop-1440 --project mobile-375` when WebKit is not installed.
 * PW_CHROMIUM_PATH lets a machine with a preinstalled Chromium skip `playwright install`.
 */
const port = 4173
const executablePath = process.env.PW_CHROMIUM_PATH

export default defineConfig({
  testDir: './e2e',
  testIgnore: 'baseline/**',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${String(port)}`,
    locale: 'nl-NL',
    timezoneId: 'Europe/Amsterdam',
    trace: 'off',
    // A service worker answers before the mocks do; offline.spec.ts switches it on.
    serviceWorkers: 'block',
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    { name: 'desktop-1440', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    {
      name: 'mobile-375',
      use: { ...devices['Desktop Chrome'], viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true },
    },
    {
      // Safari engine on an iPhone: the layout bugs that only show on iOS (tab bar, safe areas, 100vh).
      name: 'iphone-webkit',
      testMatch: ['**/screens-smoke.spec.ts', '**/auth.spec.ts'],
      use: { ...devices['iPhone 15'], launchOptions: {} },
    },
  ],
  webServer: {
    command: `npm run build-only && npx vite preview --port ${String(port)} --strictPort`,
    port,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
