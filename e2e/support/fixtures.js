const base = require('@playwright/test');
const { startServer } = require('./server.js');
const { Player } = require('./player.js');

const PASSWORD = 'hunter22';
let nameCounter = 0;

const test = base.test.extend({
    // One server per worker. A worker runs one test at a time, so the rigged
    // deals and bot mode a test sets can never reach another test.
    server: [async ({}, use) => {
        const server = await startServer();
        await use(server);
        await server.stop();
    }, { scope: 'worker' }],

    baseURL: async ({ server }, use) => { await use(server.url); },

    /** A username no other test uses: accounts outlive a test, rooms do not. */
    uniqueName: async ({}, use, testInfo) => {
        await use((prefix = 'p') => `${prefix}_${testInfo.workerIndex}_${(++nameCounter).toString(36)}`);
    },

    /**
     * Opens a separate browser session per call, already signed in and standing
     * on the home screen. `guest: true` for a guest, `name` to pick the name.
     * An uncaught exception in any session, or in the server, fails the test.
     */
    newPlayer: async ({ browser, server, uniqueName, request }, use, testInfo) => {
        await server.reset();
        const logStart = server.log().length;
        const contexts = [];
        const problems = [];

        await use(async ({ guest = false, name, signedIn = true, account } = {}) => {
            const context = await browser.newContext();
            contexts.push(context);
            const page = await context.newPage();
            const username = account?.username ?? name ?? (guest ? `Guest_${uniqueName('g')}` : uniqueName());
            page.on('pageerror', error => problems.push(`${username}: ${error.stack || error}`));

            let user = account;
            if (!user && signedIn) {
                if (guest) {
                    user = { id: null, username, isGuest: true, sessionId: username };
                } else {
                    const response = await request.post('/api/register', { data: { username, password: PASSWORD } });
                    base.expect(response.ok(), await response.text()).toBe(true);
                    ({ user } = await response.json());
                }
            }
            if (user) {
                // Written once, not through addInitScript: signing out has to stick.
                await page.goto('/favicon.ico');
                await page.evaluate(([key, value]) => localStorage.setItem(key, value),
                    [guest ? 'guestUser' : 'user', JSON.stringify(user)]);
            }
            await page.goto('/');
            return new Player(page, { username, user, server });
        });

        await Promise.all(contexts.map(c => c.close()));
        const log = server.log().slice(logStart);
        // The server logs these and carries on, so nothing else would notice.
        const crashes = log.match(/^(Uncaught Exception|Unhandled Rejection).*$/gm) || [];
        if (testInfo.status !== testInfo.expectedStatus || crashes.length) {
            await testInfo.attach('server.log', { body: log.slice(-60_000), contentType: 'text/plain' });
        }
        base.expect(crashes, 'uncaught exceptions in the server').toEqual([]);
        base.expect(problems, 'uncaught exceptions in the browser').toEqual([]);
    },
});

module.exports = { test, expect: base.expect, PASSWORD };
