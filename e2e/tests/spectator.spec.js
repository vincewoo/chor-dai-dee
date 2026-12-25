const { test, expect } = require('../support/fixtures.js');
const deals = require('../support/deals.js');

test.describe('watching a game', () => {
    let player;
    let watcher;
    let code;
    test.beforeEach(async ({ newPlayer, server }) => {
        await server.rigDeals([deals.quickWin]);
        player = await newPlayer();
        await player.quickPlay();
        code = player.roomId;
        watcher = await newPlayer();
        await watcher.page.getByRole('button', { name: `Watch room ${code}` }).click();
        await watcher.page.waitForURL(`**/game/${code}`);
    });

    test('a spectator sees plays but gets no controls', async ({ server }) => {
        await expect(player.page.getByRole('button', { name: '1 watching' })).toBeVisible();
        await expect(watcher.playButton).toHaveCount(0);
        await expect(watcher.passButton).toHaveCount(0);
        await player.play('3D', '4D', '5D', '6D', '7D');
        await expect(watcher.page.getByText(new RegExp(`${player.username} · .*Straight Flush`, 'i'))).toBeVisible();
        expect((await server.describeRoom(code)).players.filter(p => !p.isBot)).toHaveLength(1);
    });

    test('a spectator is still a spectator after a reload', async ({ server }) => {
        await expect(player.page.getByRole('button', { name: '1 watching' })).toBeVisible();
        await watcher.page.reload();
        await expect(watcher.page.getByRole('button', { name: '1 watching' })).toBeVisible();
        await expect(watcher.playButton).toHaveCount(0);
        expect((await server.describeRoom(code)).players.filter(p => !p.isBot)).toHaveLength(1);
    });

    test('when the game closes, the spectator is sent home and told why', async () => {
        await expect(player.page.getByRole('button', { name: '1 watching' })).toBeVisible();
        await player.leaveGame();
        await watcher.page.waitForURL('**/lobby');
        await expect(watcher.page.getByText('All players left')).toBeVisible();
    });
});

test('joining a game in progress takes over a bot', async ({ newPlayer, server }) => {
    await server.rigDeals([deals.mixed]);
    const host = await newPlayer();
    await host.quickPlay();
    const late = await newPlayer();
    await late.page.getByRole('button', { name: `Join room ${host.roomId}` }).click();
    await late.page.waitForURL(`**/game/${host.roomId}`);
    await expect(late.hand).toHaveCount(13);
    await expect(host.page.getByText(/joined and replaced Bot 2/)).toBeVisible();
    await host.play('3D');
    await expect(late.page.getByText('Your turn — beat it or pass')).toBeVisible();
});
