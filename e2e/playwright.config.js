const { defineConfig, devices } = require('@playwright/test');

// Every worker boots its own server on its own port with its own scratch
// database (support/fixtures.js), so there is no `webServer` here.
module.exports = defineConfig({
    testDir: './tests',
    globalSetup: require.resolve('./support/global-setup.js'),
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    workers: process.env.CI ? 2 : undefined,
    timeout: 45_000,
    expect: { timeout: 8_000 },
    reporter: process.env.CI
        ? [['github'], ['list'], ['html', { open: 'never' }]]
        : [['list'], ['html', { open: 'never' }]],
    use: {
        // The service worker would answer navigations from its own cache and
        // hide what the server actually sent.
        serviceWorkers: 'block',
        // Applied through the app's own OS-setting default, so tests are not
        // racing card fly-ins.
        contextOptions: { reducedMotion: 'reduce' },
        actionTimeout: 8_000,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        launchOptions: {
            // Voice tests get a synthetic microphone.
            args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
        },
    },
    projects: [
        { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
        // A phone-sized Chromium: picks the mobile table (see useIsDesktop).
        { name: 'mobile', use: { ...devices['Pixel 7'] } },
    ],
});
