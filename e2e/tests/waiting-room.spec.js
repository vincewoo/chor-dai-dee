const { test, expect } = require('../support/fixtures.js');

test.describe('waiting room', () => {
    test('a friend joins by code and both see each other', async ({ newPlayer }) => {
        const host = await newPlayer();
        const friend = await newPlayer();
        const code = await host.createRoom();
        await friend.joinRoom(code.toLowerCase().toUpperCase());
        await expect(host.page.getByText(friend.username)).toBeVisible();
        await expect(friend.page.getByText(host.username).first()).toBeVisible();
        await expect(friend.page.getByText(`Waiting for host (${host.username}) to start…`)).toBeVisible();
        await expect(friend.page.getByRole('button', { name: 'Start game' })).toHaveCount(0);
    });

    test('an unknown code says so', async ({ newPlayer }) => {
        const { page } = await newPlayer();
        await page.getByRole('textbox', { name: 'Room code' }).fill('zzzzz');
        await page.getByRole('button', { name: 'Join', exact: true }).click();
        await expect(page.getByRole('alert')).toHaveText('Room not found');
    });

    test("the host's settings reach the server and the other player", async ({ newPlayer, server }) => {
        const host = await newPlayer();
        const friend = await newPlayer();
        const code = await host.createRoom();
        await friend.joinRoom(code);

        await host.page.getByRole('button', { name: /^Long/ }).click();
        await expect.poll(async () => (await server.describeRoom(code)).gameMode).toBe('standard');
        await host.page.getByRole('button', { name: /^Short/ }).click();
        await expect.poll(async () => (await server.describeRoom(code)).gameMode).toBe('short');
        await host.page.getByRole('button', { name: 'Private' }).click();
        await expect(host.page.getByText('Only people with the code')).toBeVisible();
        expect((await server.describeRoom(code)).isPrivate).toBe(true);

        await host.page.getByRole('switch', { name: 'Max difficulty bots' }).click();
        const theirs = friend.page.getByRole('switch', { name: 'Max difficulty bots' });
        await expect(theirs).toHaveAttribute('aria-checked', 'true');
        await expect(theirs).toBeDisabled();
    });

    test('when the host leaves, the next player can start the game', async ({ newPlayer }) => {
        const host = await newPlayer();
        const friend = await newPlayer();
        const code = await host.createRoom();
        await friend.joinRoom(code);
        await host.page.getByRole('button', { name: 'Leave room' }).click();
        await host.page.getByRole('button', { name: 'Leave Room', exact: true }).click();
        await host.page.waitForURL('**/lobby');
        await expect(friend.page.getByText(host.username)).toHaveCount(0);
        await friend.startGame();
    });

    test('leaving before the start does not warn about being replaced by a bot', async ({ newPlayer }) => {
        const host = await newPlayer();
        await host.createRoom();
        await host.page.getByRole('button', { name: 'Leave room' }).click();
        await expect(host.page.getByRole('heading', { name: 'Leave Room?' })).toBeVisible();
        await expect(host.page.getByText('replaced with a bot')).toHaveCount(0);
        await host.page.getByRole('button', { name: 'Stay' }).click();
        await expect(host.page.getByRole('button', { name: 'Start game' })).toBeVisible();
    });

    test('the invite link opens the room', async ({ newPlayer }) => {
        const host = await newPlayer();
        await host.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
        const code = await host.createRoom();
        await host.page.getByRole('button', { name: /Share invite link/ }).click();
        const link = await host.page.evaluate(() => navigator.clipboard.readText());
        expect(new URL(link).pathname).toBe(`/game/${code}`);
    });

    test('a full table refuses a fifth player and offers to watch', async ({ newPlayer }) => {
        const players = [];
        for (let i = 0; i < 5; i++) players.push(await newPlayer({ guest: true }));
        const [host, ...others] = players;
        const code = await host.createRoom();
        for (const p of others.slice(0, 3)) await p.joinRoom(code);
        await expect(host.page.getByText('Room is full — ready when you are!')).toBeVisible();
        const { page } = others[3];
        await page.getByRole('textbox', { name: 'Room code' }).fill(code);
        await page.getByRole('button', { name: 'Join', exact: true }).click();
        await expect(page.getByRole('alert')).toHaveText('Room full');
        await page.getByRole('button', { name: `Watch ${code} instead` }).click();
        await page.waitForURL(`**/game/${code}`);
    });

    test('voice chat connects with a microphone, and reports being refused one', async ({ newPlayer }) => {
        const host = await newPlayer();
        const friend = await newPlayer();
        const code = await host.createRoom();
        await friend.joinRoom(code);
        await host.page.getByRole('button', { name: /Join voice/ }).click();
        await expect(host.page.getByText('Connected', { exact: true })).toBeVisible();
        await expect(friend.page.getByText('1 already talking')).toBeVisible();

        await friend.page.evaluate(() => {
            navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
        });
        await friend.page.getByRole('button', { name: /Join voice/ }).click();
        await expect(friend.page.getByText(/microphone/i)).toBeVisible();
    });
});
