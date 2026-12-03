import { defineConfig, devices } from '@playwright/test';

// The adaptive-player browser test exercises the opt-in encoding path.
process.env.OPENBACKY_ADAPTIVE_VIDEO = '1';

export default defineConfig({
  testDir: './tests/browser',
  timeout: 45_000,
  workers: 1,
  reporter: 'list',
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'mobile-webkit', use: { ...devices['iPhone 13'] } },
    { name: 'reduced-motion', use: { ...devices['Desktop Chrome'], reducedMotion: 'reduce' } },
  ],
});
