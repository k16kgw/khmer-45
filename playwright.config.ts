import { defineConfig } from '@playwright/test';

const executablePath = process.env.CHROME_PATH;
const launchOptions = executablePath ? { executablePath } : {};
export default defineConfig({
  testDir: 'tests/e2e', timeout: 240_000, workers: 2, retries: process.env.CI ? 1 : 0, reporter: [['list'], ['json', { outputFile: 'test-results/e2e.json' }]],
  use: { launchOptions, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', trace: 'retain-on-failure' },
  projects: [
    { name: 'スマホ幅・ルート', use: { baseURL: 'http://localhost:4173/', viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } },
    { name: 'PC幅・サブパス', use: { baseURL: 'http://localhost:4174/khmer-45/', viewport: { width: 1280, height: 800 } } },
  ],
  webServer: [
    { command: 'npx tsx scripts/serve.ts --base / --port 4173', url: 'http://localhost:4173/', reuseExistingServer: !process.env.CI },
    { command: 'npx tsx scripts/serve.ts --base /khmer-45/ --port 4174', url: 'http://localhost:4174/khmer-45/', reuseExistingServer: !process.env.CI },
  ],
});
