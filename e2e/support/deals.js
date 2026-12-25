const cards = (text) => text.split(' ');

// Seats are in join order: the host is seat 0, the next human seat 1, and bots
// take what is left. Seats left out are filled with the remaining cards.

/** Seat 0 opens and goes out in three uncontested plays. */
const quickWin = [cards('3D 4D 5D 6D 7D 8D 9D 10D JD QD KD KC KH')];

/** As quickWin, but seat 1 holds nothing that beats the opening straight flush. */
const unbeatableLead = [quickWin[0], cards('3C 3H 3S 4C 4H 4S 6C 6H 6S 9C 9H 10C JC')];

/** Seat 0 opens; both players hold something for every shape. */
const mixed = [
    cards('3D 3C 5H 6S 7C 8D 9H 10C JD QS KH AC 2S'),
    cards('4D 4C 5S 6H 7D 8C 9S 10D JC QH KD AS 2D'),
];

/** Seat 0 is dealt one card of every rank: an instant win. */
const dragon = [cards('3D 4C 5H 6S 7D 8C 9H 10S JD QC KH AS 2D')];

module.exports = { cards, quickWin, unbeatableLead, mixed, dragon };
