// All game rules live here. The server is the only thing that knows every hand.
const crypto = require('crypto');

const SUITS = ['S', 'H', 'C', 'D'];
const RANKS = ['5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const MIN_BID = 150, MAX_BID = 250, STEP = 5;

const suitOf = c => c.slice(-1);
const rankOf = c => RANKS.indexOf(c.slice(0, -1));
const points = c => c === 'QS' ? 60 : ({ J: 5, Q: 10, K: 15, A: 20 }[c.slice(0, -1)] || 0);
const DECK = SUITS.flatMap(s => RANKS.map(r => r + s));
const sortHand = h => h.sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b)) || rankOf(b) - rankOf(a));

function fail(msg) { const e = new Error(msg); e.user = true; throw e; }

function newRound(g) {
  const deck = DECK.slice();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  Object.assign(g, {
    phase: 'bidding',
    gameNo: (g.gameNo || 0) + 1,
    hands: [0, 1, 2, 3, 4].map(i => sortHand(deck.slice(i * 5, i * 5 + 5))),
    rest: deck.slice(25),
    turn: (g.dealer + 1) % 5,
    bid: null, bidder: null, trump: null, friends: [],
    passed: [false, false, false, false, false],
    answered: [false, false, false, false, false],
    trick: [], tricksPlayed: 0, resolving: false, trickWinner: null,
    won: [0, 0, 0, 0, 0], result: null,
  });
}

function nextBidder(g) {
  do { g.turn = (g.turn + 1) % 5; } while (g.passed[g.turn]);
}

function finishAuction(g) {
  g.phase = 'calling';
  g.turn = g.bidder;
}

function bid(g, seat, amount) {
  if (g.phase !== 'bidding' || g.turn !== seat) fail("It isn't your turn to bid.");
  const min = g.bid ? g.bid + STEP : MIN_BID;
  if (!Number.isInteger(amount) || amount < min || amount > MAX_BID || amount % STEP) {
    fail(`Bid between ${min} and ${MAX_BID}, in steps of ${STEP}.`);
  }
  g.bid = amount;
  g.bidder = seat;
  g.note = `${g.names[seat]} bid ${amount}.`;
  const others = g.passed.filter((p, i) => !p && i !== seat).length;
  if (amount === MAX_BID || others === 0) finishAuction(g);
  else nextBidder(g);
}

function pass(g, seat) {
  if (g.phase !== 'bidding' || g.turn !== seat) fail("It isn't your turn to bid.");
  g.passed[seat] = true;
  g.note = `${g.names[seat]} passed.`;
  const live = g.passed.filter(p => !p).length;
  if (live === 0) {
    g.dealer = (g.dealer + 1) % 5;
    newRound(g);
    g.note = 'Everyone passed, so the cards were dealt again.';
  } else if (g.bid && live === 1) {
    finishAuction(g);
  } else {
    nextBidder(g);
  }
}

function call(g, seat, trump, friends) {
  if (!['calling', 'calling250'].includes(g.phase) || g.bidder !== seat) fail("Only the bidder can call now.");
  if (!SUITS.includes(trump)) fail('Choose a trump suit.');
  if (!Array.isArray(friends) || friends.length !== 2 || friends[0] === friends[1]) fail('Choose two different friend cards.');
  for (const c of friends) {
    if (!DECK.includes(c)) fail('That card is not in the deck.');
    if (c === 'AS' && g.bid < MAX_BID) fail('The Ace of Spades can only be called in a 250 game.');
    if (g.hands[seat].includes(c)) fail("You can't call a card you already hold.");
  }
  g.trump = trump;
  g.friends = friends.map(card => ({ card, playedBy: null }));
  if (g.phase === 'calling') {
    g.hands.forEach((h, i) => { h.push(...g.rest.slice(i * 3, i * 3 + 3)); sortHand(h); });
    g.rest = [];
    const empty = g.hands.findIndex(h => !h.some(points));
    if (empty >= 0) {
      const name = g.names[empty];
      newRound(g);
      g.note = `${name} got no face card in 8 cards. The game was forfeited and dealt again.`;
      return;
    }
    g.note = `${g.names[seat]} called trump and friends. The last 3 cards are dealt.`;
    if (g.bid < MAX_BID) { g.phase = 'window250'; g.turn = null; return; }
  }
  startPlay(g);
}

function answer250(g, seat, yes) {
  if (g.phase !== 'window250') fail('The 250 window has closed.');
  if (g.answered[seat]) fail('You have already answered.');
  if (yes) {
    g.bid = MAX_BID;
    g.bidder = seat;
    g.turn = seat;
    g.trump = null;
    g.friends = [];
    g.phase = 'calling250';
    g.note = `${g.names[seat]} called 250!`;
    return;
  }
  g.answered[seat] = true;
  if (g.answered.every(Boolean)) startPlay(g);
}

function startPlay(g) {
  g.phase = 'playing';
  g.turn = g.bidder;
  g.note = `${g.names[g.bidder]} leads. Target: ${g.bid}.`;
}

function legalCards(g, seat) {
  if (g.phase !== 'playing' || g.resolving || g.turn !== seat) return [];
  const hand = g.hands[seat];
  if (!g.trick.length) return hand.slice();
  const follow = hand.filter(c => suitOf(c) === suitOf(g.trick[0].card));
  return follow.length ? follow : hand.slice();
}

function winnerOf(trick, trump) {
  const lead = suitOf(trick[0].card);
  const strength = c => suitOf(c) === trump ? 100 + rankOf(c) : suitOf(c) === lead ? rankOf(c) : -1;
  return trick.reduce((best, p) => strength(p.card) > strength(best.card) ? p : best).seat;
}

// In the 8th round everyone holds one card, so the server plays it for them.
const lastRound = g => g.phase === 'playing' && g.tricksPlayed === 7;

function play(g, seat, card) {
  if (!legalCards(g, seat).includes(card)) fail("You can't play that card now.");
  g.hands[seat].splice(g.hands[seat].indexOf(card), 1);
  g.trick.push({ seat, card });
  const f = g.friends.find(x => x.card === card);
  if (f) f.playedBy = seat;
  const reveal = f && seat !== g.bidder ? `${g.names[seat]} is a friend! ` : '';
  g.note = reveal;
  if (g.trick.length < 5) { g.turn = (g.turn + 1) % 5; return; }
  g.resolving = true;
  g.trickWinner = winnerOf(g.trick, g.trump);
  const value = g.trick.reduce((n, p) => n + points(p.card), 0);
  g.won[g.trickWinner] += value;
  g.note = `${reveal}${g.names[g.trickWinner]} takes the round (${value} points).`;
}

// Called by the server a few seconds after a round fills, so everyone can see it.
function clearTrick(g) {
  g.resolving = false;
  g.trick = [];
  g.tricksPlayed++;
  g.turn = g.trickWinner;
  if (g.tricksPlayed < 8) return;
  const team = [...new Set([g.bidder, ...g.friends.map(f => f.playedBy)])];
  const total = team.reduce((n, s) => n + g.won[s], 0);
  g.result = { team, total, made: total >= g.bid };
  g.phase = 'done';
  g.turn = null;
}

function viewFor(g, seat) {
  const lobby = g.phase === 'lobby';
  return {
    seat, phase: g.phase, names: g.names, dealer: g.dealer, note: g.note,
    hand: lobby ? [] : g.hands[seat],
    legal: lobby ? [] : legalCards(g, seat),
    turn: g.turn, bid: g.bid, bidder: g.bidder, passed: g.passed, answered: g.answered,
    trump: g.trump, // playedBy stays null until that card is on the table, so hidden friends stay hidden.
    friends: g.friends || [], trick: g.trick || [],
    trickWinner: g.resolving ? g.trickWinner : null,
    tricksPlayed: g.tricksPlayed || 0, won: g.won || [0, 0, 0, 0, 0], result: g.result, gameNo: g.gameNo || 0,
    auto: lastRound(g),
    minBid: g.bid ? g.bid + STEP : MIN_BID, maxBid: MAX_BID, step: STEP,
  };
}

module.exports = { DECK, points, newRound, bid, pass, call, answer250, play, clearTrick, lastRound, winnerOf, legalCards, viewFor };
