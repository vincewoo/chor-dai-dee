// Loaded with `node --require` ahead of server/index.js, so tests can control
// the two things that make a card game untestable - the shuffle and the bots -
// without the server growing any test-only code. Commands arrive over the IPC
// channel of the forked process; see support/server.js for the caller's side.
const path = require('node:path');

const gameDir = path.join(__dirname, '..', '..', 'server', 'game');
const { Deck } = require(path.join(gameDir, 'Deck.js'));
const { Big2Rules } = require(path.join(gameDir, 'Big2Rules.js'));
const roomModule = require(path.join(gameDir, 'RoomManager.js'));
const { Room, RoomManager } = roomModule;

// ---- Time ----
// The server pauses 250ms before a bot moves and 1.5s to show a won trick or
// round. Those are the only two it uses during play, and shrinking them is the
// difference between a two-minute suite and a ten-minute one.
const FASTER = new Map([[250, 40], [1500, 300]]);
const realSetTimeout = global.setTimeout;
global.setTimeout = (fn, ms, ...args) => realSetTimeout(fn, FASTER.get(ms) ?? ms, ...args);

// ---- Deals ----
let deals = [];
const parseCard = (text) => ({ rank: text.slice(0, -1), suit: text.slice(-1) });
const sameCard = (a) => (b) => a.rank === b.rank && a.suit === b.suit;

const shuffle = Deck.prototype.shuffle;
Deck.prototype.shuffle = function () {
    shuffle.call(this);
    const deal = deals.shift();
    if (!deal) return;

    const rest = this.cards.slice().sort((a, b) => a.value - b.value);
    const hands = [0, 1, 2, 3].map((seat) => (deal[seat] || []).map((text) => {
        const index = rest.findIndex(sameCard(parseCard(text)));
        if (index === -1) throw new Error(`Rigged deal uses ${text} twice, or it is not a card`);
        return rest.splice(index, 1)[0];
    }));
    // Unnamed cards fill the remaining seats in ascending order. That groups
    // ranks together, so a filler hand can never be an accidental dragon.
    for (const hand of hands) hand.push(...rest.splice(0, 13 - hand.length));
    // deal() pops from the end, a whole hand at a time.
    this.cards = hands.flat().reverse();
};

// ---- Bots ----
// 'passive' bots never contest a trick and lead their lowest card, so a test
// decides who wins. 'real' leaves the live policy in charge.
let botMode = 'passive';
const passiveMove = (hand, pile, isFirstTurn) => {
    if (pile) return null;
    const sorted = Big2Rules.sortCards(hand);
    return [isFirstTurn ? sorted.find(c => c.rank === '3' && c.suit === 'D') : sorted[0]];
};
const checkBotTurn = Room.prototype.checkBotTurn;
Room.prototype.checkBotTurn = function (callback) {
    const live = this.botPolicy;
    // Next to a player on one card the rules constrain what is legal, which the
    // live policy already knows how to respect.
    const constrained = Big2Rules.highestSingleRuleApplies(this.nextPlayerCardCount(this.currentTurnIndex));
    if (botMode !== 'passive' || constrained) return checkBotTurn.call(this, callback);
    this.botPolicy = {
        profileFor: () => null,
        getMove: passiveMove,
    };
    try {
        return checkBotTurn.call(this, callback);
    } finally {
        this.botPolicy = live;
    }
};

// ---- Rooms ----
let manager = null;
roomModule.RoomManager = class extends RoomManager {
    constructor(...args) {
        super(...args);
        manager = this;
    }
};
const roomOf = (id) => {
    const room = manager.getRoom(id);
    if (!room) throw new Error(`No room ${id}`);
    return room;
};

const commands = {
    reset() {
        for (const [id, room] of manager.rooms) {
            room.clearAllTimeouts();
            manager.deleteRoom(id);
        }
        deals = [];
        botMode = 'passive';
    },
    rigDeals(next) { deals = next; },
    setBots(mode) { botMode = mode; },
    roomIds() { return [...manager.rooms.keys()]; },
    describeRoom(id) {
        const room = roomOf(id);
        return {
            gameState: room.gameState,
            gameMode: room.gameMode,
            isPrivate: room.isPrivate,
            roundNumber: room.roundNumber,
            hostUsername: room.hostUsername,
            turn: room.players[room.currentTurnIndex]?.name,
            players: room.players.map(p => ({
                name: p.name, isBot: !!p.isBot, isDisconnected: !!p.isDisconnected, cards: p.hand?.length ?? 0,
            })),
        };
    },
    // Puts every seat most of the way to the end, so a real game is a few rounds.
    setScores(id, score) {
        const room = roomOf(id);
        for (const player of room.players) room.cumulativeScores[player.id] = score;
    },
    // A network drop as the client sees it: the transport dies, nothing is said.
    dropConnection(id, username) {
        const player = roomOf(id).players.find(p => p.name === username);
        player.socket.conn.close();
    },
};

process.on('message', ({ id, name, args }) => {
    try {
        process.send({ id, result: commands[name](...args) });
    } catch (error) {
        process.send({ id, error: error.message });
    }
});
// The test runner going away must not leave servers behind.
process.on('disconnect', () => process.exit(0));
