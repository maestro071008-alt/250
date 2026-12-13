// Plays many random rounds against the rules and checks they stay consistent.
const assert = require('assert');
const game = require('./game');
const rnd = a => a[Math.floor(Math.random() * a.length)];

assert.strictEqual(game.DECK.length, 40);
assert.strictEqual(game.DECK.reduce((n, c) => n + game.points(c), 0), 250);
assert.strictEqual(game.winnerOf([{ seat: 0, card: 'AH' }, { seat: 1, card: '5S' }, { seat: 2, card: 'AD' }], 'S'), 1);
assert.strictEqual(game.winnerOf([{ seat: 0, card: '9H' }, { seat: 1, card: 'AC' }, { seat: 2, card: 'KH' }], 'S'), 2);

// Ace of Spades: only callable in a 250 game.
for (const [bid, ok] of [[150, false], [250, true]]) {
  const g = { names: ['a', 'b', 'c', 'd', 'e'], dealer: 0, phase: 'calling', bidder: 0, bid, hands: [[], [], [], [], []], rest: game.DECK.slice(25) };
  const call = () => game.call(g, 0, 'H', ['AS', 'KH']);
  if (ok) call(); else assert.throws(call, /250/);
}

// A hand with no face card forfeits the game.
{
  const g = { names: ['a', 'b', 'c', 'd', 'e'], dealer: 2 };
  game.newRound(g);
  g.phase = 'calling'; g.bidder = 0; g.bid = 150;
  g.hands = [['5S', '6S', '7S', '8S', '9S'], ['AH'], ['AD'], ['AC'], ['KS']];
  g.rest = ['5H', '6H', '7H', ...Array(12).fill('KD')];
  game.call(g, 0, 'H', ['QS', 'QH']);
  assert(g.phase === 'bidding' && g.dealer === 2 && /forfeited/.test(g.note));
}

let takeovers = 0, redeals = 0, forfeits = 0;
for (let round = 0; round < 20000; round++) {
  const g = { names: ['a', 'b', 'c', 'd', 'e'], dealer: round % 5 };
  game.newRound(g);
  const choose = () => {
    const pool = game.DECK.filter(c => (c !== 'AS' || g.bid === 250) && !g.hands[g.bidder].includes(c));
    const a = rnd(pool);
    game.call(g, g.bidder, rnd(['S', 'H', 'C', 'D']), [a, rnd(pool.filter(c => c !== a))]);
  };
  while (g.phase !== 'done') {
    if (g.phase === 'bidding') {
      const before = g.dealer;
      if (Math.random() < 0.5) game.pass(g, g.turn);
      else game.bid(g, g.turn, g.bid ? g.bid + 5 : 150);
      if (g.dealer !== before) redeals++;
    } else if (g.phase === 'calling' || g.phase === 'calling250') {
      const no = g.gameNo;
      choose();
      if (g.gameNo !== no) forfeits++;
      else assert(g.hands.every(h => h.some(game.points)));
    }
    else if (g.phase === 'window250') {
      const seat = rnd([0, 1, 2, 3, 4].filter(s => !g.answered[s]));
      const yes = Math.random() < 0.05;
      if (yes) takeovers++;
      game.answer250(g, seat, yes);
    } else if (g.resolving) {
      const seen = g.trick.map(p => p.card);
      for (const f of game.viewFor(g, 0).friends) assert(f.playedBy === null || g.hands.every(h => !h.includes(f.card)), 'friend leaked');
      game.clearTrick(g);
    }
    else game.play(g, g.turn, rnd(game.legalCards(g, g.turn)));
  }
  assert.strictEqual(g.won.reduce((a, b) => a + b), 250);
  assert(g.hands.every(h => h.length === 0));
  assert(g.result.team.length >= 1 && g.result.team.length <= 3);
}
console.log(`OK: 20000 rounds (${takeovers} 250 takeovers, ${redeals} all-pass redeals, ${forfeits} forfeits)`);
