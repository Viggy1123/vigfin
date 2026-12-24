import { defineConfig } from '@playwright/test';

// Browser tests against the built app (run `npm run build` first) and a stand-in server.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  use: {
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block',
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] /* the pretend microphone beeps once a second */ },
    trace: 'retain-on-failure',
  },
});
