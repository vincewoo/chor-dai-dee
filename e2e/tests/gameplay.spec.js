const { test, expect } = require('../support/fixtures.js');
const deals = require('../support/deals.js');

test.describe('playing a round', () => {
    test('quick play deals a hand and holds the opener to the 3 of Diamonds', async ({ newPlayer, server }) => {
        await server.rigDeals([deals.mixed]);
        const me = await newPlayer();
        await me.quickPlay();
        await expect(me.page.getByText(/lead with 3/)).toBeVisible();
        await expect(me.passButton).toBeDisabled();

        await me.select('KH');
        await me.page.getByRole('button', { name: 'Play 1' }).click();
        await expect(me.page.getByText('Must play 3 of Diamonds on first turn')).toBeVisible();
        // The rejected card comes back.
        await expect(me.card('KH')).toBeVisible();
        await expect(me.hand).toHaveCount(13);

        await me.play('3D', '3C');
        await expect(me.hand).toHaveCount(11);
        await me.expectMyTurn();
    });

    test('an invalid combination is refused and returned to the hand', async ({ newPlayer, server }) => {
        await server.rigDeals([deals.mixed]);
        const me = await newPlayer();
        await me.quickPlay();
        await me.select('3D', 'KH');
        await me.page.getByRole('button', { name: 'Play 2' }).click();
        await expect(me.page.getByText('Invalid hand combination')).toBeVisible();
        await expect(me.hand).toHaveCount(13);
    });

    test('quick select picks a playable hand and cycles through the rest', async ({ newPlayer, server }) => {
        await server.rigDeals([deals.mixed]);
        const me = await newPlayer();
        await me.quickPlay();
        const pair = me.page.getByRole('button', { name: /^Pair can be played/ });
        await pair.click();
        await expect(me.card('3D')).toHaveAttribute('aria-pressed', 'true');
        await expect(me.card('3C')).toHaveAttribute('aria-pressed', 'true');
        await me.page.getByRole('button', { name: /Reset/ }).click();
        await expect(me.hand.and(me.page.locator('[aria-pressed="true"]'))).toHaveCount(0);

        await me.play('3D');
        await me.expectMyTurn();
        const straight = me.page.getByRole('button', { name: /^Straight can be played/ });
        await straight.click();
        const picked = me.hand.and(me.page.locator('[aria-pressed="true"]'));
        await expect(picked).toHaveCount(5);
        const first = await picked.evaluateAll(els => els.map(e => e.ariaLabel));
        await straight.click();
        await expect.poll(() => picked.evaluateAll(els => els.map(e => e.ariaLabel))).not.toEqual(first);
        await me.page.getByRole('button', { name: 'Play 5' }).click();
        await expect(me.hand).toHaveCount(7);
    });

    test('cards can be selected and played from the keyboard', async ({ newPlayer, server }) => {
        await server.rigDeals([deals.mixed]);
        const me = await newPlayer();
        await me.quickPlay();
        await me.card('3D').focus();
        await me.page.keyboard.press('Space');
        await expect(me.card('3D')).toHaveAttribute('aria-pressed', 'true');
        await me.page.keyboard.press('Enter');
        await expect(me.card('3D')).toHaveAttribute('aria-pressed', 'false');
    });

    test('dragging reorders the hand; sorting puts it back', async ({ newPlayer, server, isMobile }) => {
        test.skip(isMobile, 'driven with a mouse');
        await server.rigDeals([deals.mixed]);
        const me = await newPlayer();
        await me.quickPlay();
        const order = () => me.hand.evaluateAll(els => els.map(e => e.ariaLabel));
        const before = await order();
        const from = await me.card('3D').boundingBox();
        const to = await me.card('9H').boundingBox();
        await me.page.mouse.move(from.x + 10, from.y + 40);
        await me.page.mouse.down();
        await me.page.mouse.move(from.x + 40, from.y + 40, { steps: 4 });
        await me.page.mouse.move(to.x + 20, to.y + 40, { steps: 8 });
        await me.page.mouse.up();
        await expect.poll(order).not.toEqual(before);
        await expect(me.hand).toHaveCount(13);
        // dnd-kit swallows clicks for 50ms after a drop, so the first can be lost.
        const custom = me.page.getByRole('button', { name: /Custom/ });
        await expect(async () => {
            if (await custom.isVisible()) await custom.click();
            expect(await order()).toEqual(before);
        }).toPass({ timeout: 8_000 });
    });

    test('winning a round shows the scores and moves on to the next', async ({ newPlayer, server }) => {
        await server.rigDeals([deals.quickWin, deals.quickWin]);
        const me = await newPlayer();
        await me.quickPlay();
        await me.winRound();
        await expect(me.page.getByText(`${me.username} won the round!`)).toBeVisible();
        await expect(me.page.getByText('+39')).toHaveCount(3);
        await me.startRoundButton.click();
        await expect(me.hand).toHaveCount(13);
        await expect(me.page.getByText(/Round 2/).first()).toBeVisible();
        await expect(me.page.getByText('Your turn', { exact: true })).toBeVisible();
    });

    test('winning the game leads to the standings and home again', async ({ newPlayer, server }) => {
        await server.rigDeals([deals.quickWin, deals.quickWin]);
        const me = await newPlayer();
        await me.quickPlay();
        await me.winShortGame();
        await expect(me.page.getByText('You win the game!')).toBeVisible();
        await expect(me.page.getByText('#1 of 4')).toBeVisible();
        await me.page.getByRole('button', { name: 'Back to Lobby' }).click();
        await me.page.waitForURL('**/lobby');
        await expect(me.page.getByRole('button', { name: 'Create a room' })).toBeEnabled();
        // Still home once the reconnect check has had its say.
        await expect.poll(() => server.roomIds()).toEqual([]);
        await expect(me.page).toHaveURL(/\/lobby$/);
        await me.page.getByRole('button', { name: 'Recent' }).click();
        await expect(me.page.getByText(/Bot 2, Bot 3|beat Bot/).first()).toBeVisible();
    });

    test('a dragon ends the game on the deal', async ({ newPlayer, server }) => {
        await server.rigDeals([deals.dragon]);
        const me = await newPlayer();
        await me.page.getByRole('button', { name: /Quick play/ }).click();
        await expect(me.page.getByText('🐉 Dragon win!')).toBeVisible();
    });

    test('a game against the real bots runs to the end', async ({ newPlayer, server }) => {
        test.setTimeout(120_000);
        await server.setBots('real');
        const me = await newPlayer();
        const settings = async () => {
            const panel = await me.openSettings();
            await panel.getByRole('switch', { name: /Coach/ }).click();
            await panel.getByRole('button', { name: 'Close', exact: true }).click();
        };
        await me.quickPlay();
        await server.setScores(new URL(me.page.url()).pathname.split('/').pop(), 40);
        await settings();
        // Let the coach play: it takes every kind of turn there is.
        const coach = me.page.getByRole('button', { name: 'Ask the coach what to play' });
        const refused = me.page.getByText('Not right now.').first();
        // isEnabled() waits for a missing element, so look before asking.
        const ready = async (button) => await button.isVisible() && await button.isEnabled({ timeout: 500 }).catch(() => false);
        const playSelected = me.page.getByRole('button', { name: /^Play \d+$/ });
        while (!await me.gameOver.isVisible()) {
            if (await me.startRoundButton.isVisible()) {
                await me.startRoundButton.click({ timeout: 1000 }).catch(() => {});
            } else if (await ready(coach)) {
                await coach.click({ timeout: 1000 }).catch(() => {});
                await me.page.waitForTimeout(80);
                if (!await refused.isVisible()) {
                    if (await ready(playSelected)) await playSelected.click({ timeout: 1000 }).catch(() => {});
                    else if (await ready(me.passButton)) await me.passButton.click({ timeout: 1000 }).catch(() => {});
                }
            }
            await me.page.waitForTimeout(40);
        }
        await expect(me.page.getByText(/^#\d of 4$/)).toBeVisible();
    });
});
