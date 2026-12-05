# ☘ Irish Poker

An online multiplayer version of Irish Poker. Create a game, share the 4-letter code with friends, and fill empty seats with computer players.

## Rules

- Each player is dealt **5 cards**. The rest of the deck goes face down and **one card is flipped** face up.
- Play starts **left of the dealer**. On your turn **put one card down first**, then pick up either **the top card of the deck** or **the face-up card** the previous player put down.
- Make the best poker hand you can (standard rankings, no wild cards).
- **Knock** instead of swapping when you think you have the best hand. Everyone else gets one last swap, then all hands are shown.
- **Blind knock**: knock before you pick up your cards. If your hand is best, everyone else gets 2 tallies.
- **Tallies** are losses:
  - Showdown with no knock (or a knock that holds up): the **worst hand** gets 1 tally.
  - A knock that fails only counts if the **knocker has the worst hand**: then they get 2 tallies. If their hand beats anyone, they get nothing and the worst hand gets 1.
  - A blind knock that fails: the **knocker** gets 2 tallies, and the worst hand (if someone else) still gets 1.
  - Successful blind knock: **everyone else** gets 2 tallies.
- **Four of a kind** wins the round instantly. The worst of the other hands gets 1 tally, and if someone had knocked, the knocker's knock fails.
- **Royal flush** wins the whole game instantly.
- If the **deck runs out**, everyone shows their hand.
- Reach the tally limit (a game setting, default 5) and you're out. Last player standing wins.
- Setting: whether a knocker who only *ties* for the best hand loses the knock (default: yes).

## Running it

Needs Node.js 18+.

```sh
npm install
npm start        # http://localhost:3000  (set PORT to change)
npm test
```

Open `/play.html` for an offline practice mode against computer players; it runs the game entirely in the browser.

To play with friends over the internet, deploy it to any host that runs a Node server and supports WebSockets (e.g. Render, Railway, Fly.io). The start command is `npm start`, and the server reads the `PORT` environment variable.

## Code layout

- `src/game.js`: the rules engine. The server holds the real game state and each player only receives what they're allowed to see.
- `src/hands.js`: poker hand evaluation.
- `src/bot.js`: computer player logic.
- `server.js`: HTTP + WebSocket server with game rooms.
- `public/`: the browser client.
