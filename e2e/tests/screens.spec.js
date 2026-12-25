const { test, expect, PASSWORD } = require('../support/fixtures.js');
const deals = require('../support/deals.js');

const tab = (page, name) => page.getByRole('navigation').getByRole('button', { name, exact: true });

test.describe('the screens around the game', () => {
    test('a finished game shows up in stats, leaders, activity and its review', async ({ newPlayer, server }) => {
        await server.rigDeals([deals.quickWin, deals.quickWin]);
        const me = await newPlayer();
        await me.quickPlay();
        await me.winShortGame();
        const { page } = me;

        await page.getByRole('button', { name: /Review my moves/ }).click();
        await page.waitForURL('**/review/*');
        await expect(page.getByText(/Something went wrong|Failed to load/)).toHaveCount(0);
        await page.goto('/lobby');

        await tab(page, 'Stats').click();
        await page.waitForURL('**/stats');
        await expect(page.getByText(me.username).first()).toBeVisible();
        await expect(page.getByText('100.0%').first()).toBeVisible();

        await tab(page, 'Activity').click();
        const card = page.getByRole('button', { name: new RegExp(me.username) }).first();
        await card.click();
        await expect(page.getByText('Bot 2').first()).toBeVisible();

        await tab(page, 'Leaders').click();
        await page.getByRole('button', { name: new RegExp(me.username) }).first().click();
        await page.waitForURL(`**/stats/${me.username}**`);
        await page.getByRole('button', { name: 'Back' }).click();
        await page.waitForURL('**/leaderboard');
    });

    test('a slow answer to an old filter never replaces the current one', async ({ newPlayer }) => {
        const { page } = await newPlayer();
        const row = (name) => [{ username: name, rank: 1, games_played: 9, wins: 5, publicRank: 'Gold', public_rank: 'Gold' }];
        let releaseShort;
        const shortHeld = new Promise(resolve => { releaseShort = resolve; });
        await page.route('**/api/leaderboard?*', async (route) => {
            const short = route.request().url().includes('mode=short');
            if (short) await shortHeld;
            await route.fulfill({ json: row(short ? 'short_player' : 'standard_player') });
        });
        await tab(page, 'Leaders').click();
        await page.getByRole('button', { name: /^(Long|Standard)/ }).first().click();
        await expect(page.getByText('standard_player').first()).toBeVisible();
        const late = page.waitForResponse(r => r.url().includes('mode=short'));
        releaseShort();
        await (await late).finished();
        await page.waitForTimeout(200);
        await expect(page.getByText('standard_player').first()).toBeVisible();
        await expect(page.getByText('short_player')).toHaveCount(0);
    });

    test('renaming and changing the password both take effect', async ({ newPlayer, uniqueName, request }) => {
        const me = await newPlayer();
        const { page } = me;
        const renamed = uniqueName('new');
        await page.getByRole('button', { name: 'Account settings' }).click();
        await page.locator('#profile-username').fill(renamed);
        await page.locator('#profile-name-password').fill('wrong-password');
        await page.getByRole('button', { name: 'Save username' }).click();
        await expect(page.getByText(/incorrect|password/i).first()).toBeVisible();
        await page.locator('#profile-name-password').fill(PASSWORD);
        await page.getByRole('button', { name: 'Save username' }).click();
        await expect(page.getByText(/Username updated/)).toBeVisible();

        await page.locator('#profile-current-password').fill(PASSWORD);
        await page.locator('#profile-new-password').fill('correct horse');
        await page.locator('#profile-confirm-password').fill('correct house');
        await page.getByRole('button', { name: 'Change password' }).click();
        await expect(page.getByText('The two passwords do not match')).toBeVisible();
        await page.locator('#profile-confirm-password').fill('correct horse');
        await page.getByRole('button', { name: 'Change password' }).click();
        await expect(page.getByText('Password saved.')).toBeVisible();

        const login = await request.post('/api/login', { data: { username: renamed, password: 'correct horse' } });
        expect(login.ok()).toBe(true);
    });

    test('a chosen avatar is what other players see', async ({ newPlayer }) => {
        const me = await newPlayer();
        await me.page.getByRole('button', { name: 'Change your avatar' }).click();
        await me.page.getByRole('button', { name: 'Ribbit Royale' }).click();
        await me.page.getByRole('button', { name: "That's me!" }).click();
        await me.page.waitForURL('**/lobby');
        const code = await me.createRoom();
        const friend = await newPlayer();
        await friend.joinRoom(code);
        await expect(friend.page.getByText('🐸')).toBeVisible();
    });

    test('no screen scrolls sideways', async ({ newPlayer }) => {
        const { page, username } = await newPlayer();
        for (const path of ['/lobby', '/leaderboard', '/activity', '/stats', `/stats/${username}`, '/profile', '/avatar', '/training']) {
            await page.goto(path);
            await page.waitForLoadState('networkidle');
            const overflow = await page.evaluate(() => [document.scrollingElement, ...document.querySelectorAll('*')]
                .filter(el => ['auto', 'scroll'].includes(getComputedStyle(el).overflowY) && el.clientHeight > 300)
                .map(el => el.scrollWidth - el.clientWidth));
            expect(Math.max(0, ...overflow), `${path} is wider than the screen`).toBeLessThanOrEqual(1);
        }
    });

    test('practice mode plays with no server at all', async ({ newPlayer }) => {
        const me = await newPlayer({ guest: true });
        await me.page.goto('/practice');
        await expect(me.page.getByText('Practice Mode')).toBeVisible();
        await expect(me.hand).toHaveCount(13);
    });
});
