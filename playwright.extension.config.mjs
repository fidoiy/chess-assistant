import { defineConfig } from '@playwright/test';

// Отдельно от тестов сайта: сбой расширения не должен останавливать публикацию сайта.
export default defineConfig({
  testDir: 'e2e-extension',
  outputDir: 'test-results/extension',
  workers: process.env.CI ? 1 : 3,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
});
