import { defineConfig, devices } from '@playwright/test';

// Отдельный порт: тесты не мешают сайту, запущенному на этом компьютере.
const port = 5199;
const phone = { ...devices['iPhone 14'] };
const desktop = (name, width, height) => ({ ...devices[name], viewport: { width, height } });

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : 4, // Stockfish нагружает процессор
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: `http://localhost:${port}`, colorScheme: 'light', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: { command: 'node server.mjs', url: `http://localhost:${port}`, env: { PORT: String(port) } },
  projects: [
    { name: 'iphone', use: phone },
    { name: 'iphone-landscape', use: devices['iPhone 14 landscape'] },
    { name: 'small-phone', use: { ...phone, viewport: { width: 320, height: 568 } } },
    { name: 'android', use: devices['Pixel 7'] },
    { name: 'desktop-chrome', use: desktop('Desktop Chrome', 1280, 720) },
    { name: 'desktop-safari', use: desktop('Desktop Safari', 1440, 900) },
  ],
});
