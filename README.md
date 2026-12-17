# SealScore

**Olympiad results that anyone can check.** Works are sealed in Zcash before judging, a future Zcash
block picks the jury, judges score codes instead of names, and corrections stay next to the old score.

Category: **III. Records & Verification**. Built for Zcash Build Weekend Kazakhstan 2026.

**Three ways to check it quickly:** open https://sealscore.vercel.app, run the whole app without Zcash with
`npm run simulate`, or let
`bash deploy/check.sh examples/testnet-olympiad.json` verify a real finished olympiad from the Zcash testnet.

![SealScore checks three places from the testnet olympiad](docs/design/home-1440.png)

## Team

<!-- TODO: names and roles -->

## Project Description

In a school or university olympiad, participants have to trust the organiser on four things: that
the work which was judged is the work they handed in, that the jury was not chosen for someone, that
scores were not changed afterwards, and that judges did not know the names. SealScore turns the first three
into checks and makes the fourth harder to break: judges get codes, but the server still knows the names.

1. **Submit.** The browser hashes the file and seals it. The participant keeps a receipt. A work can be sealed
   only once, so the organiser cannot replace it.
2. **Draw.** After submissions close, the hash of a later Zcash block decides who judges what. A judge
   never gets a work from their own region, and the judges of one work come from different organisations.
3. **Judge.** Every judge sees a different code for the same work and signs the hash of the file they were shown.
   Scores are opened only after all of them are sealed. The median counts, so one unfair judge out of three
   cannot push a score beyond what the other two gave.
4. **Appeal.** A judge who has not seen the work answers. The argument, the old score, the new one and the reason
   stay. In this demo a program plays that judge: it does not read the argument and adds one point.
5. **Verify.** When the contest ends, everything except the files is published. Anyone can recompute the contest.
   The button on the site does it with records our server supplies, which is quick but trusts the server to
   show the right ones. `deploy/check.sh` reads them from Zcash itself and needs no trust in us.

It is for organisers of olympiads and contests with a jury, and for the participants who want to
check them.

## Zcash Integration

Zcash is not used for payment here. It is where the contest commits to each step, in order, in private.

| What Zcash gives | How it is used |
| --- | --- |
| Shielded memos | Seven kinds of signed record: rules, task, works, closing, scores, corrections, result. |
| Privacy | While the contest runs, an outsider cannot read the records or learn how many works there are. On a transparent chain a record for every work would show their number and time. |
| Viewing keys | Each contest has its own address. When it ends, its viewing key is published: everyone can read all its records, nobody can spend, and other contests stay closed. |
| Block order | Shows that the rules came before the works and the scores after the draw. |
| Block hash | The public randomness of the draw, unknown when submissions close. |

The app talks to [zecd](https://github.com/zecrocks/zecd) over JSON-RPC in
[packages/zecd/src/client.js](packages/zecd/src/client.js): `z_sendmany` writes up to 10 records in one
shielded transaction, 1 zatoshi for each record plus the network fee, and `z_listtransactions` on a **viewing-only** wallet reads them back.
The record format is described in [PROTOCOL.md](PROTOCOL.md). Transactions of a complete olympiad are
listed in [PROOF.md](PROOF.md). The full version runs on the Zcash **testnet**; the trial and the Vercel copy use
simulated blocks and say so.

## What is where

| Folder | Contents |
| --- | --- |
| [packages/core](packages/core) | The protocol: seals, records, draw, scores, verifier. Runs in the browser and in Node.js. |
| [packages/zecd](packages/zecd) | Client for the Zcash wallet daemon |
| [apps/server](apps/server) | Contest stages, encrypted storage, the queue that writes to Zcash, HTTP API |
| [apps/web](apps/web) | The site in English and Russian, without a framework |
| [deploy](deploy) | Wallet setup, the independent check, server installation |
| [examples](examples) | A finished olympiad from the testnet, ready to verify |

## Installation

**To try the app without Zcash** you need only [Node.js 24](https://nodejs.org). There are no packages to
install: the project has no dependencies.

**To use the Zcash testnet** you also need Linux (or WSL) on x86-64 and zecd 0.11.0-rc1:

```bash
curl -LO https://github.com/zecrocks/zecd/releases/download/v0.11.0-rc1/zecd-0.11.0-rc1-linux-amd64.tar.gz
echo "ec47faf897bc0a0319e21d823424e368c3a3a4f1fa345ba6cde7a33cc1c348d9  zecd-0.11.0-rc1-linux-amd64.tar.gz" | sha256sum -c
sudo mkdir -p /opt/zecd && sudo tar -xzf zecd-0.11.0-rc1-linux-amd64.tar.gz -C /opt/zecd --strip-components=1
bash deploy/testnet-init.sh        # creates the wallets and the settings, prints an address
cp ~/adilqazy/app.env .env
```

Send testnet coins to the printed address, for example from the
[faucet](https://faucet.testnet.valargroup.dev). The demo olympiad costs about 0.0013 TAZ in fees.

**To put it on a server:** `bash deploy/install.sh your.domain` as root on Ubuntu 24.04 or newer.

## Running

```bash
npm run simulate                   # simulated blocks
```

Open the address it prints, usually http://127.0.0.1:3000. If that port is busy, it takes the next free one. To choose
a port yourself: `PORT=4000 npm run simulate`, or in PowerShell `$env:PORT=4000; npm run simulate`.

This version never contacts Zcash. The server keeps nothing: each visitor's browser carries the state of its own
simulated contest, so several copies of the server can answer the same visitor. Its Results page shows a saved copy of an olympiad that really ran on
the testnet. The same version can be put on Vercel with `vercel deploy`.

The full version needs two terminals:

```bash
bash deploy/testnet-run.sh         # the two wallet daemons, keep this running
npm start                          # the site on the Zcash testnet
```

On the first start the server plays a whole demo olympiad on the testnet. It took about 15 minutes in our runs,
because every stage waits for a block; a slow network makes it longer. After that it is on the Results page.

Visitors submit works to a second contest, which the organiser runs with commands:

```bash
npm run contest -- status          # what stage it is in
npm run contest -- close           # stop taking works; the draw and the scores follow
npm run contest -- finish          # end appeals and publish the result
npm run contest -- new             # start the next contest
```

Its judges are simulated too. Participants see their scores and can appeal on the page of their work. Save the receipt and keep the private
code separately. To return in a new tab, choose **Submit a work**, then **Open my receipt** and enter the code.
Older receipt links still work.

## Testing

```bash
npm test                           # no Zcash needed
```

Expected: `pass 87`, `fail 0`.

```bash
bash deploy/check.sh examples/testnet-olympiad.json
```

This checks an olympiad that ran on the testnet on 18 December 2026, **without our server, coins or
a wallet of your own**. It needs Linux (or WSL), Node.js and zecd in `/opt/zecd`. The script creates a fresh viewing-only
wallet from the published key, reads the records from the testnet and recomputes the contest. Expected: nine
lines starting with `OK` and `Everything matches.` Change any score in the file and it answers `FAIL`.
The Results page offers the same file for its own olympiad. A participant can add their receipt as a second
argument to check that their own work is in the result.

```bash
npm run check:testnet              # seals two files on the testnet, needs coins
```

Expected: four lines starting with `OK`, usually after the next block. It gives up after 15 minutes.

By hand, with `npm run simulate`: open **Try it**, hand in the work, close submissions, score the works, open
the scores, send the appeal, open the result. The panel above the standings, on both desktop and mobile, says *Everything matches*. Each
of the eight buttons under *Now try to cheat* changes it to *Cheating found* and names the failed check.

The tests cover complete contests, 32 ways of cheating that must be caught, among them an organiser who signs the false
record with the real contest key, a judge who never opens
the scores, a crash while sending, a lost reply, a chain reorganisation and an expired transaction.

## Limitations

- It is a testnet prototype. All the judges and works in the demo are invented, and the server holds the keys
  of the simulated judges. A real judge would keep their own key.
- The trial on the site uses simulated blocks, so that nobody has to wait. It says so on the trial pages.
- The check in the browser trusts our server to supply the records and the block hash. `deploy/check.sh` does not.
- If scores are missing, the organiser says which judge did not open them. Zcash cannot show whether that is true, so
  the result names these judges and the reader should ask them.
- The server knows whose work is whose and can read the files, because it has to show them to the judges.
- Zcash proves that a record is unchanged and when it was written. It does not prove that a person is the
  real author, or that a judge is fair.
- A participant can still tell a judge what they wrote. Codes make this harder, not impossible.
- It has had no independent security review. See [SECURITY.md](SECURITY.md).

## Demo

**https://sealscore.vercel.app** (simulated blocks; the Results page shows the testnet olympiad)

<!-- TODO: video -->

1. Open **Try it**, hand in a work, take a judge's seat, appeal, then press the buttons that cheat.
2. Open **Results** to see an olympiad whose records are on the Zcash testnet.

![Results of an olympiad recomputed in the browser](docs/design/results-1440.png)

## What was made when, and by whom

- Design decisions, code and texts were written with AI assistants, directed and checked by the team: Claude by
  Anthropic for the protocol and the app, Codex by OpenAI for the current look of the site and the logo.
- Ready-made: zecd by zecrocks, Node.js, and Caddy on the server. All code in this repository is our own.
- The idea builds on earlier work: random juries in [Kleros](https://kleros.io) and sealed scores in
  [ChainJudge](https://github.com/SakthiQ/blockchain-project). New here is the whole path of an olympiad, with
  no tokens or stakes, and records that Zcash keeps private until the end.
- Made before the official opening, on 17 and 18 December 2026: the protocol, the app, the tests and the testnet runs.
  Nothing was reused from older projects. Another AI assistant audited this version and found holes in the
  verifier; they are fixed and each has a test.
- Made during Build Weekend: <!-- TODO on 19-20 December -->

## License

[MIT](LICENSE)
