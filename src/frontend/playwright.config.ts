import { defineConfig, devices } from '@playwright/test';

const urlBase = process.env.BASE_URL ?? 'http://127.0.0.1:3010';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: urlBase,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: 'node ../../node_modules/next/dist/bin/next start -p 3010 -H 127.0.0.1',
        url: 'http://127.0.0.1:3010/login',
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
});
