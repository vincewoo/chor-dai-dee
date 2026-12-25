const { test, expect } = require('../support/fixtures.js');
const deals = require('../support/deals.js');

// The prompt arms a few frames after the table first draws. No person is that
// quick, but a test is.
const pressBackDuringGame = async (page) => {
    await page.waitForFunction(() => window.history.state?.backGuard);
    await page.goBack();
};

test.describe('the browser Back button', () => {
    test('during a game asks before giving up the seat', async ({ newPlayer, server }) => {
        await server.rigDeals([deals.quickWin]);
        const me = await newPlayer();
        await me.quickPlay();
        const code = me.roomId;
        const question = me.page.getByRole('heading', { name: 'Leave Room?' });

        // Twice, and once more after a reload: the question must not wear off.
        for (const reload of [false, false, true]) {
            if (reload) {
                await me.page.reload();
                await expect(me.hand).toHaveCount(13);
            }
            await pressBackDuringGame(me.page);
            await expect(question).toBeVisible();
            await me.page.getByRole('button', { name: 'Stay' }).click();
            await expect(question).toHaveCount(0);
            await expect(me.page).toHaveURL(new RegExp(`/game/${code}$`));
        }
        expect((await server.describeRoom(code)).players[0]).toMatchObject({ name: me.username, isBot: false });
        await me.play('3D', '4D', '5D', '6D', '7D');

        await pressBackDuringGame(me.page);
        await me.page.getByRole('button', { name: 'Leave Room', exact: true }).click();
        await me.page.waitForURL('**/lobby');
        await expect.poll(() => server.roomIds()).not.toContain(code);
    });

    test('in the waiting room and after the game goes straight home', async ({ newPlayer, server }) => {
        await server.rigDeals([deals.dragon]);
        const me = await newPlayer();
        await me.createRoom();
        await me.page.goBack();
        await expect(me.page).toHaveURL(/\/lobby$/);

        await me.page.getByRole('button', { name: /Quick play/ }).click();
        await expect(me.page.getByText('🐉 Dragon win!')).toBeVisible();
        await me.page.goBack();
        await expect(me.page).toHaveURL(/\/lobby$/);
    });

    test('from the final scoreboard of a played game takes one press', async ({ newPlayer, server }) => {
        await server.rigDeals([deals.quickWin, deals.quickWin]);
        const me = await newPlayer();
        await me.quickPlay();
        await me.winShortGame();
        await me.page.goBack();
        await expect(me.page).toHaveURL(/\/lobby$/);
        await expect(me.page.getByRole('heading', { name: 'Leave Room?' })).toHaveCount(0);
    });

    test('ends a practice game only after asking', async ({ newPlayer }) => {
        const me = await newPlayer();
        await me.page.evaluate(() => { window.history.pushState({}, '', '/practice'); });
        await me.page.reload();
        await expect(me.hand).toHaveCount(13);
        await pressBackDuringGame(me.page);
        await expect(me.page.getByText('This practice game will end')).toBeVisible();
    });
});
