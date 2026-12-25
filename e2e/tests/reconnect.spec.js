const { test, expect } = require('../support/fixtures.js');
const deals = require('../support/deals.js');

test.describe('coming back to a game', () => {
    let me;
    let code;
    test.beforeEach(async ({ newPlayer, server }) => {
        await server.rigDeals([deals.quickWin, deals.quickWin]);
        me = await newPlayer();
        await me.quickPlay();
        code = me.roomId;
    });

    test('reloading the page keeps the seat and the hand', async () => {
        await me.play('3D', '4D', '5D', '6D', '7D');
        await me.expectMyTurn();
        await me.page.reload();
        await expect(me.hand).toHaveCount(8);
        await me.expectMyTurn();
        await me.play('8D', '9D', '10D', 'JD', 'QD');
    });

    test('a free lead after a reload is not mistaken for the opening lead', async () => {
        await me.play('3D', '4D', '5D', '6D', '7D');
        await me.expectMyTurn();
        await me.page.reload();
        await expect(me.hand).toHaveCount(8);
        await expect(me.page.getByText('Your turn', { exact: true })).toBeVisible();
        await expect(me.page.getByText(/lead with 3/)).toHaveCount(0);
        await expect(me.page.getByRole('button', { name: /^Triple can be played/ })).toBeVisible();
    });

    test('a dropped connection recovers by itself', async ({ server }) => {
        await me.play('3D', '4D', '5D', '6D', '7D');
        await me.expectMyTurn();
        await server.dropConnection(code, me.username);
        await expect.poll(async () => (await server.describeRoom(code)).players[0].isDisconnected).toBe(true);
        await expect.poll(async () => (await server.describeRoom(code)).players[0].isDisconnected).toBe(false);
        await expect(me.hand).toHaveCount(8);
        await me.play('8D', '9D', '10D', 'JD', 'QD');
    });

    test('a play made while the connection is down is not lost', async ({ server }) => {
        await me.play('3D', '4D', '5D', '6D', '7D');
        await me.expectMyTurn();
        await me.select('KD', 'KC', 'KH');
        await server.dropConnection(code, me.username);
        await expect.poll(async () => (await server.describeRoom(code)).players[0].isDisconnected).toBe(true);
        await me.page.getByRole('button', { name: 'Play 3' }).click();
        await expect.poll(async () => (await server.describeRoom(code)).players[0].isDisconnected).toBe(false);
        // Either outcome is fine - played, or handed back - but the hand on
        // screen must match the server and the player must be able to act.
        await expect.poll(async () => (await server.describeRoom(code)).players[0].cards === await me.hand.count()).toBe(true);
        await me.expectMyTurn();
        await me.select('8D');
        await expect(me.page.getByRole('button', { name: 'Play 1' })).toBeEnabled();
    });

    test('reopening the app from its front door returns to the game', async ({ newPlayer, server }) => {
        await me.play('3D', '4D', '5D', '6D', '7D');
        await me.page.close();
        await expect.poll(async () => (await server.describeRoom(code)).players[0].isDisconnected).toBe(true);
        const again = await newPlayer({ account: me.user });
        await again.page.waitForURL(`**/game/${code}`);
        await expect(again.hand).toHaveCount(8);
    });

    test('reloading on the round results keeps them', async () => {
        await me.winRound();
        await expect(me.startRoundButton).toBeVisible();
        await me.page.reload();
        await me.startRoundButton.click();
        await expect(me.hand).toHaveCount(13);
    });

    test('reloading on the final standings keeps them', async () => {
        await me.winShortGame();
        await me.page.reload();
        await expect(me.gameOver).toBeVisible();
    });

    test('a room that no longer exists sends you home', async () => {
        await me.leaveGame();
        await me.page.goto(`/game/${code}`);
        await me.page.waitForURL('**/lobby');
    });
});
