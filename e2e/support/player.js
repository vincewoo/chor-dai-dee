const { expect } = require('@playwright/test');

const SUIT_NAMES = { D: 'Diamonds', C: 'Clubs', H: 'Hearts', S: 'Spades' };
const cardLabel = (card) => `${card.slice(0, -1)} of ${SUIT_NAMES[card.slice(-1)]}`;

/** One signed-in browser session, and the things a person does with it. */
class Player {
    constructor(page, { username, user, server }) {
        this.page = page;
        this.username = username;
        this.user = user;
        this.server = server;

        this.playButton = page.getByRole('button', { name: /^Play( \d+)?$/ });
        this.passButton = page.getByRole('button', { name: 'Pass', exact: true });
        this.hand = page.getByRole('button', { name: /^(\d+|[JQKA]) of (Diamonds|Clubs|Hearts|Spades)$/ });
        this.startRoundButton = page.getByRole('button', { name: /^Start Round \d+$/ });
        this.gameOver = page.getByText(/^GAME OVER/);
    }

    get roomId() {
        return new URL(this.page.url()).pathname.match(/^\/game\/(\w+)/)?.[1];
    }

    // ---- Home and waiting room ----
    async createRoom() {
        await this.page.getByRole('button', { name: 'Create a room' }).click();
        await this.page.waitForURL(/\/game\/\w+/);
        await expect(this.page.getByText('Waiting for players')).toBeVisible();
        return this.roomId;
    }

    async joinRoom(code) {
        await this.page.getByRole('textbox', { name: 'Room code' }).fill(code);
        await this.page.getByRole('button', { name: 'Join', exact: true }).click();
        await this.page.waitForURL(`**/game/${code}`);
    }

    async startGame() {
        await this.page.getByRole('button', { name: 'Start game' }).click();
        await expect(this.hand).toHaveCount(13);
    }

    async quickPlay() {
        await this.page.getByRole('button', { name: /Quick play/ }).click();
        await this.page.waitForURL(/\/game\/\w+/);
        await expect(this.hand).toHaveCount(13);
    }

    // ---- At the table ----
    card(card) {
        return this.page.getByRole('button', { name: cardLabel(card), exact: true });
    }

    async select(...cards) {
        // A card shows only a sliver under its right-hand neighbour, so aim for
        // the corner that is always visible, as a player would.
        for (const card of cards) {
            await this.card(card).click({ position: { x: 8, y: 40 } });
            await expect(this.card(card)).toHaveAttribute('aria-pressed', 'true');
        }
    }

    async play(...cards) {
        await this.select(...cards);
        await this.page.getByRole('button', { name: `Play ${cards.length}`, exact: true }).click();
        for (const card of cards) await expect(this.card(card)).toHaveCount(0);
    }

    async pass() {
        await this.passButton.click();
    }

    async expectMyTurn() {
        await expect(this.page.getByText(/^Your turn|^Play your highest card$|^Singles must be your highest$/)).toBeVisible();
    }

    /** Plays out deals.quickWin: three plays nobody contests. */
    async winRound() {
        await this.play('3D', '4D', '5D', '6D', '7D');
        await this.expectMyTurn();
        await this.play('8D', '9D', '10D', 'JD', 'QD');
        await this.expectMyTurn();
        await this.play('KD', 'KC', 'KH');
    }

    /** Wins two quickWin rounds in a row, which ends a Short game. */
    async winShortGame() {
        await this.winRound();
        await this.startRoundButton.click();
        await expect(this.hand).toHaveCount(13);
        await this.winRound();
        await expect(this.gameOver).toBeVisible();
    }

    async openSettings() {
        await this.page.getByRole('button', { name: 'Settings', exact: true }).click();
        return this.page.getByRole('dialog', { name: 'Settings' });
    }

    /** Leaves through the settings panel and its confirmation. */
    async leaveGame() {
        const settings = await this.openSettings();
        await settings.getByRole('button', { name: 'Leave Room' }).click();
        await expect(this.page.getByRole('heading', { name: 'Leave Room?' })).toBeVisible();
        await this.page.getByRole('button', { name: 'Leave Room' }).last().click();
        await this.page.waitForURL('**/lobby');
    }
}

module.exports = { Player, cardLabel };
