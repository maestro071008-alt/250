# Dhaai Sau

A 5-player, 250-point bidding card game. Needs Node 18 or newer, no other packages.

## Try it on your computer
    npm start
Open http://localhost:3000 in five browser tabs, one per player.

## Put it online for friends (Render, free tier)
1. Create a GitHub repository and upload the contents of this folder.
2. On render.com choose New, then Web Service, and connect the repository.
3. Runtime: Node. Build command: `npm install`. Start command: `npm start`. Instance type: Free.
4. Open the address Render gives you, create a table and share the invite link.

The free tier sleeps when idle, so the first visit can take about a minute.
Games are held in memory: a server restart ends them.

## Rules as built
- Deck: 5 to A in four suits. J 5, Q 10, K 15, A 20, Queen of Spades 60. Total 250.
- 5 cards each, then bidding in turns from the player after the dealer. Minimum 150, steps of 5.
  Passing takes you out. If all five pass, the cards are dealt again.
- The bidder picks trump and two friend cards (never a card already held; the Ace of Spades only in a 250 game).
  If a called card arrives in the bidder's own last 3 cards, the bidder has one friend fewer.
  One player may hold both called cards.
- 3 more cards each. Then anyone may call 250 and pick new trump and friends. First call wins.
- The bidder leads. Follow suit if possible; otherwise play anything. Trumping is not compulsory.
- A friend is revealed on playing their called card. There are 8 rounds; the last is played automatically.
- If anyone has no face card (J, Q, K or A) after 8 cards, the game is forfeited and dealt again.
- A team that wins a 250 game gets a party popper animation on every screen.
- The bidder's team must reach the bid. No running score is kept.

`npm test` plays 20,000 random rounds against the rules.
