# ZINGERS!

A live party game. One screen (a TV or laptop) is the host, everyone else plays from their phone.

**Play:** https://qwendor.github.io/zingers/

## How to start a game

1. On the TV or laptop, open the site and click **Host a game on this screen**.
2. Everyone else opens **qwendor.github.io/zingers** on their phone (or scans the QR) and types the 4-letter room code.
3. The first person to join is the **VIP** and starts the game from their phone once 3 or more people are in.

## How it plays

- **Round 1, Duel Time:** each prompt goes to two players. Everyone else votes for the funnier answer.
- **Round 2, Double Trouble:** same thing, votes worth double.
- **Final round, The Last Zing:** everyone answers the same prompt and votes for a favorite. Votes worth triple.
- Win every vote on a duel (at least 2 votes) for a **ZINGER** bonus. Same answer twice is a **JINX** and nobody scores.
- Stuck? The **Bail me out** button fills in a random answer you can edit.

3 to 20 players. With 9 or more, everyone gets one prompt per round instead of two so rounds stay short.
Anyone who joins after the crew is full, or mid-game, joins the audience and still votes.

### Scoring

| | |
| --- | --- |
| Each vote you get | 100 x round |
| Winning a duel | +100 x round |
| ZINGER (every vote) | +200 x round more |
| Opponent didn't answer | 200 x round |
| Each vote in the final | 300 |

## Host controls

| Key | |
| --- | --- |
| `Space` / `Enter` / `Right` | start, skip the current timer, play again |
| `M` | music on/off |
| `F` | fullscreen |

The bottom-right buttons toggle sound effects, the voice that reads prompts out loud, music and fullscreen.

## How it works

Static site, no build step. All game state lives in the host tab. Phones and the host talk over WebSockets
through a small Cloudflare Worker relay (the same one the trivia game uses, rooms prefixed `ZG`), on port 443,
so it works on campus Wi-Fi and cellular where peer-to-peer connections get blocked.

- Phones that lock or drop reconnect on their own and keep their name and score.
- Reloading the host tab keeps the same room and scores (it's saved in the tab's session storage).

| File | |
| --- | --- |
| `js/host.js` | game state machine, scoring and the big screen |
| `js/player.js` | phone controller |
| `js/net.js` | relay client with reconnects and heartbeats |
| `js/prompts.js` | all prompts and the bail-out answers |
| `js/ui.js` | faces, sound effects, voice, music, confetti |
| `selftest.html` | one host and three auto-playing phones on a single page |

### Test hooks

- `?host=1&bots=5` host with 5 bot players, `&fast` short timers, `&new` ignore a saved game.
- `selftest.html` runs a whole game through the live relay by itself.
- Console on the host: `ZINGERS.state()`, `ZINGERS.skip()`, `ZINGERS.addBots(3)`.
