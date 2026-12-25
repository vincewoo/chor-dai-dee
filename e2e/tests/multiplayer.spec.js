const { test, expect } = require('../support/fixtures.js');
const deals = require('../support/deals.js');
const { cards } = deals;

async function startTwoPlayerGame(newPlayer, server, rounds, options = [{}, {}]) {
    await server.rigDeals(rounds);
    const host = await newPlayer(options[0]);
    const friend = await newPlayer(options[1]);
    const code = await host.createRoom();
    await friend.joinRoom(code);
    await host.startGame();
    await expect(friend.hand).toHaveCount(13);
    return { host, friend, code };
}

test.describe('two people at a table', () => {
    test('a play reaches the other player, who can answer it', async ({ newPlayer, server }) => {
        const { host, friend } = await startTwoPlayerGame(newPlayer, server, [deals.mixed]);
        await expect(friend.page.getByText(`${host.username} is thinking…`)).toBeVisible();
        await host.play('3D');
        await expect(friend.page.getByText('Your turn — beat it or pass')).toBeVisible();
        await friend.play('4D');
        await expect(host.page.getByText('Your turn — beat it or pass')).toBeVisible();
        await host.pass();
        await friend.expectMyTurn();
        await friend.play('5S');
    });

    test('auto-pass passes for you when nothing beats the pile', async ({ newPlayer, server }) => {
        const { host, friend } = await startTwoPlayerGame(newPlayer, server, [deals.unbeatableLead]);
        const settings = await friend.openSettings();
        await settings.getByRole('switch', { name: 'Auto-Pass' }).click();
        await settings.getByRole('button', { name: 'Close', exact: true }).click();
        await host.play('3D', '4D', '5D', '6D', '7D');
        await host.expectMyTurn();
    });

    test('auto-pass still fires if the table changes while it is waiting', async ({ newPlayer, server }) => {
        const { host, friend, code } = await startTwoPlayerGame(newPlayer, server, [deals.unbeatableLead]);
        const watcher = await newPlayer();
        const settings = await friend.openSettings();
        await settings.getByRole('switch', { name: 'Auto-Pass' }).click();
        await settings.getByRole('button', { name: 'Close', exact: true }).click();
        // The longest delay the client can pick, so the interruption lands inside it.
        await friend.page.evaluate(() => { Math.random = () => 0.99; });

        await host.play('3D', '4D', '5D', '6D', '7D');
        await friend.expectMyTurn();
        await watcher.page.getByRole('button', { name: `Watch room ${code}` }).click();
        await expect(friend.page.getByRole('button', { name: '1 watching' })).toBeVisible();
        await host.expectMyTurn();
    });

    test('the next player on one card forces your highest single', async ({ newPlayer, server }) => {
        const { host, friend } = await startTwoPlayerGame(newPlayer, server, [[
            cards('3D 4D 5D 6D 7D 8C 9C 9H JC QC KC AC 2H'),
            cards('3C 4C 5C 6C 7C 8H 9S 10H JH QH KH KS 2S'),
        ]]);
        // The friend beats the opening straight flush, leads another, and pairs down to one card.
        await host.play('3D', '4D', '5D', '6D', '7D');
        await friend.expectMyTurn();
        await friend.play('3C', '4C', '5C', '6C', '7C');
        await expect(host.page.getByText('Your turn — beat it or pass')).toBeVisible();
        await host.pass();
        await friend.expectMyTurn();
        await friend.play('9S', '10H', 'JH', 'QH', 'KH');
        await host.expectMyTurn();
        await host.pass();
        await friend.expectMyTurn();
        await friend.play('8H');
        await host.expectMyTurn();
        await host.play('9C');
        await friend.expectMyTurn();
        await friend.play('KS');
        await expect(host.page.getByText('Play your highest card')).toBeVisible();
        await expect(host.passButton).toBeDisabled();
        await host.select('AC');
        await expect(host.playButton).toBeDisabled();
        await host.card('AC').click({ position: { x: 8, y: 40 } });
        await host.play('2H');
        await expect(friend.page.getByText('Your turn — beat it or pass')).toBeVisible();
        await friend.play('2S');
        await expect(host.page.getByText(`${friend.username} won the round!`)).toBeVisible();
    });

    test('leaving mid-game hands the seat to a bot and the game goes on', async ({ newPlayer, server }) => {
        const { host, friend, code } = await startTwoPlayerGame(newPlayer, server, [deals.mixed]);
        await host.play('3D');
        await friend.expectMyTurn();
        await friend.leaveGame();
        await expect(host.page.getByText(`${friend.username} left and was replaced by Bot (${friend.username})`)).toBeVisible();
        await host.expectMyTurn();
        expect((await server.describeRoom(code)).players[1].isBot).toBe(true);
    });

    test('kicking a player on their turn does not stall the table', async ({ newPlayer, server }) => {
        const { host, friend } = await startTwoPlayerGame(newPlayer, server, [deals.mixed]);
        await host.play('3D');
        await friend.expectMyTurn();
        await host.page.getByRole('button', { name: `Kick ${friend.username}` }).click();
        await host.page.getByRole('button', { name: 'Kick Player' }).click();
        await expect(friend.page.getByText('You have been kicked from the room by the host')).toBeVisible();
        await friend.page.waitForURL('**/lobby');
        await host.expectMyTurn();
    });

    test('rematch: the host waits for ready, then both are dealt in', async ({ newPlayer, server }) => {
        const two = [deals.quickWin, deals.quickWin];
        const { host, friend } = await startTwoPlayerGame(newPlayer, server, two);
        for (let round = 0; round < 2; round++) {
            for (const play of [['3D', '4D', '5D', '6D', '7D'], ['8D', '9D', '10D', 'JD', 'QD'], ['KD', 'KC', 'KH']]) {
                await host.expectMyTurn();
                await host.play(...play);
                if (play.length === 5) {
                    await friend.expectMyTurn();
                    await friend.pass();
                }
            }
            if (round === 0) {
                await host.startRoundButton.click();
                await expect(host.hand).toHaveCount(13);
            }
        }
        await expect(host.gameOver).toBeVisible();
        await expect(friend.gameOver).toBeVisible();
        await host.page.getByRole('button', { name: 'Rematch' }).click();
        await expect(host.page.getByText(/Waiting for players to be ready/)).toBeVisible();
        await friend.page.getByRole('button', { name: 'Ready', exact: true }).click();
        await expect(host.page.getByText('All players ready!')).toBeVisible();
        await host.page.getByRole('button', { name: 'Rematch' }).click();
        for (const p of [host, friend]) {
            await expect(p.gameOver).toHaveCount(0);
            await expect(p.hand).toHaveCount(13);
        }
    });
});

test('after a game the host can take everyone back to the room, and invite from there', async ({ newPlayer, server }) => {
    await server.rigDeals([deals.dragon]);
    const host = await newPlayer();
    const friend = await newPlayer();
    await host.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const code = await host.createRoom();
    await friend.joinRoom(code);
    await host.page.getByRole('button', { name: 'Start game' }).click();
    await expect(friend.page.getByText('🐉 Dragon win!')).toBeVisible();
    await host.page.getByRole('button', { name: 'Back to Lobby' }).click();

    for (const p of [host, friend]) {
        await p.page.waitForURL('**/lobby');
        await expect(p.page.getByText('Waiting for players')).toBeVisible();
    }
    await host.page.getByRole('button', { name: /Share invite link/ }).click();
    const link = await host.page.evaluate(() => navigator.clipboard.readText());
    expect(new URL(link).pathname).toBe(`/game/${code}`);

    await host.page.getByRole('button', { name: 'Start game' }).click();
    for (const p of [host, friend]) {
        await p.page.waitForURL(`**/game/${code}`);
        await expect(p.hand).toHaveCount(13);
    }
});
