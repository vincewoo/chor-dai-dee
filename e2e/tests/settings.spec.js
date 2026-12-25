const { test, expect } = require('../support/fixtures.js');
const deals = require('../support/deals.js');

const toggle = (panel, name) => panel.getByRole('switch', { name });

test.describe('settings', () => {
    test('are saved to the account and follow it to another device', async ({ newPlayer, request }) => {
        const me = await newPlayer();
        await me.quickPlay();
        const panel = await me.openSettings();
        await toggle(panel, 'Auto-Pass').click();
        await toggle(panel, '4-Color Suits').click();
        await expect.poll(async () => {
            const p = await (await request.get(`/api/preferences/${me.user.id}`)).json();
            return p.autoPass && p.fourColorMode;
        }).toBe(true);

        const elsewhere = await newPlayer({ account: me.user });
        await expect.poll(() => elsewhere.page.evaluate(() => localStorage.getItem('autoPass'))).toBe('true');
        expect(await elsewhere.page.evaluate(() => localStorage.getItem('fourColorMode'))).toBe('true');
    });

    test("signing in never overwrites the account's settings with this device's", async ({ newPlayer, request }) => {
        const me = await newPlayer();
        await request.post(`/api/preferences/${me.user.id}`, { data: { autoPass: true, fourColorMode: true } });
        const elsewhere = await newPlayer({ signedIn: false });
        const saved = [];
        elsewhere.page.on('request', (r) => {
            if (r.method() === 'POST' && r.url().includes('/api/preferences/')) saved.push(r.postDataJSON().autoPass);
        });
        await elsewhere.page.locator('#username').fill(me.username);
        await elsewhere.page.locator('#password').fill('hunter22');
        await elsewhere.page.getByRole('button', { name: 'Log in', exact: true }).click();
        await elsewhere.page.waitForURL('**/lobby');
        await expect.poll(() => elsewhere.page.evaluate(() => localStorage.getItem('autoPass'))).toBe('true');
        expect(saved).not.toContain(false);
    });

    test('a failed settings load leaves both sides alone', async ({ newPlayer, request }) => {
        const me = await newPlayer();
        // Let the first, successful load finish before setting up the failed one.
        await me.page.waitForLoadState('networkidle');
        await request.post(`/api/preferences/${me.user.id}`, { data: { autoPass: true } });
        await me.page.evaluate(() => localStorage.setItem('autoPass', 'false'));
        await me.page.route('**/api/preferences/*', (route) => (route.request().method() === 'GET'
            ? route.fulfill({ status: 500, json: { error: 'Server error' } })
            : route.continue()));
        const failed = me.page.waitForResponse('**/api/preferences/*');
        await me.page.reload();
        await failed;
        await expect(me.page.getByRole('button', { name: 'Create a room' })).toBeEnabled();
        expect(await me.page.evaluate(() => localStorage.getItem('autoPass'))).toBe('false');
        expect((await (await request.get(`/api/preferences/${me.user.id}`)).json()).autoPass).toBe(true);
    });

    test("a new account keeps the device's reduced-motion setting", async ({ newPlayer }) => {
        // The suite runs with the OS setting on (playwright.config.js).
        const me = await newPlayer();
        await me.quickPlay();
        const panel = await me.openSettings();
        await expect(toggle(panel, 'Reduced Motion')).toHaveAttribute('aria-checked', 'true');
    });

    test('Pusoy Dos suits change what is drawn, not what is played', async ({ newPlayer, server }) => {
        await server.rigDeals([deals.mixed]);
        const me = await newPlayer();
        await me.quickPlay();
        const panel = await me.openSettings();
        await toggle(panel, 'Pusoy Dos Suits').click();
        await panel.getByRole('button', { name: 'Close', exact: true }).click();
        // The opening 3 of Diamonds is drawn as the 3 of Clubs.
        await expect(me.page.getByText(/lead with 3♣/)).toBeVisible();
        await me.play('3C');
        await expect(me.hand).toHaveCount(12);
        await me.expectMyTurn();
    });

    test('the coach picks a legal opening move', async ({ newPlayer, server }) => {
        await server.rigDeals([deals.mixed]);
        const me = await newPlayer();
        await me.quickPlay();
        const panel = await me.openSettings();
        await toggle(panel, /Coach/).click();
        await panel.getByRole('button', { name: 'Close', exact: true }).click();
        await me.page.getByRole('button', { name: 'Ask the coach what to play' }).click();
        await expect(me.card('3D')).toHaveAttribute('aria-pressed', 'true');
        await me.playButton.click();
        await expect(me.card('3D')).toHaveCount(0);
    });

    test('a guest who taps Save in a game reaches the sign-in screen', async ({ newPlayer }) => {
        const guest = await newPlayer({ guest: true });
        await guest.quickPlay();
        await guest.page.getByRole('button', { name: 'Save', exact: true }).click();
        await guest.page.getByRole('button', { name: 'Leave Room' }).click();
        await expect(guest.page.getByText('Welcome back')).toBeVisible();
    });
});
