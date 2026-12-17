# AdilQazy

**Olympiad results that anyone can check.** Works are sealed in Zcash before judging, a future Zcash
block picks the jury, judges score codes instead of names, and every changed score stays visible.

Category: **III. Records & Verification**. Built for Zcash Build Weekend Kazakhstan 2026.

**Two ways to check it quickly:** `npm run simulate` opens the whole app without Zcash, and
`bash deploy/check.sh examples/testnet-olympiad.json` verifies a real finished olympiad from the Zcash testnet.

![The home page: the ornament is drawn from the hash of the text](docs/home.png)

## Team

<!-- TODO: names and roles -->

## Project Description

In a school or university olympiad, participants have to trust the organiser on four things: that
the work which was judged is the work they handed in, that the jury was not chosen for someone, that
scores were not changed afterwards, and that names did not matter. AdilQazy turns each of them into
a check.

1. **Submit.** The browser hashes the file and seals it. The participant keeps a receipt.
2. **Draw.** After submissions close, the hash of a later Zcash block decides who judges what. A judge
   never gets a work from their own region, and the judges of one work come from different organisations.
3. **Judge.** Every judge sees a different code for the same work. Scores are sealed first and opened
   together. The median counts, so one unfair judge out of three cannot decide.
4. **Appeal.** A judge who has not seen the work answers. The old score, the new one and the reason stay.
5. **Verify.** When the contest ends, all the data is opened. The browser, or a separate program,
   recomputes everything from the records in Zcash.

It is for organisers of olympiads and contests with a jury, and for the participants who want to
check them.

## Zcash Integration

Zcash is not used for payment here. It is where the contest commits to each step, in order, in private.

| What Zcash gives | How it is used |
| --- | --- |
| Shielded memos | Seven kinds of signed record: rules, task, works, closing, scores, corrections, result. |
| Privacy | While the contest runs, an outsider cannot read the records or learn how many works there are. On a transparent chain the number and time of submissions would be public. |
| Viewing keys | Each contest has its own address. When it ends, its viewing key is published: everyone can read all its records, nobody can spend, and other contests stay closed. |
| Block order | Shows that the rules came before the works and the scores after the draw. |
| Block hash | The public randomness of the draw, unknown when submissions close. |

The app talks to [zecd](https://github.com/zecrocks/zecd) over JSON-RPC in
[packages/zecd/src/client.js](packages/zecd/src/client.js): `z_sendmany` writes up to 10 records in one
shielded transaction of 1 zatoshi each, and `z_listtransactions` on a **viewing-only** wallet reads them back.
The record format is described in [PROTOCOL.md](PROTOCOL.md). Transactions of a complete olympiad are
listed in [PROOF.md](PROOF.md). Everything runs on the Zcash **testnet**.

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
npm run simulate                   # simulated blocks, http://127.0.0.1:3000
```

This version never contacts Zcash. Its Results page shows a saved copy of an olympiad that really ran on
the testnet. The same version can be put on Vercel with `vercel deploy`.

The full version needs two terminals:

```bash
bash deploy/testnet-run.sh         # the two wallet daemons, keep this running
npm start                          # the site on the Zcash testnet
```

On the first start the server plays a whole demo olympiad on the testnet. It takes 10 to 30 minutes,
because every stage waits for a block. After that it is on the Results page.

## Testing

```bash
npm test                           # no Zcash needed
```

Expected: `pass 68`, `fail 0`.

```bash
bash deploy/check.sh examples/testnet-olympiad.json
```

This checks an olympiad that ran on the testnet on 17 December 2026, **without our server, coins or
wallets**. It needs Linux (or WSL), Node.js and zecd in `/opt/zecd`. The script creates a fresh viewing-only
wallet from the published key, reads the records from the testnet and recomputes the contest. Expected: nine
lines starting with `OK` and `Everything matches.` Change any score in the file and it answers `FAIL`.
The Results page offers the same file for its own olympiad.

```bash
npm run check:testnet              # seals two files on the testnet, needs coins
```

Expected: four lines starting with `OK`, after the next block.

By hand, with `npm run simulate`: open **Try it**, hand in the work, close submissions, score the works, open
the scores, send the appeal, open the result. The panel on the right says *Everything matches*. Each
button under *Now try to cheat* changes it to *Cheating found* and names the failed check.

The tests cover complete contests, 20 ways of cheating that must be caught, a judge who never opens
the scores, a crash while sending, a lost reply, a chain reorganisation and an expired transaction.

## Limitations

- It is a testnet prototype. All the judges and works in the demo are invented, and the server holds the keys
  of the simulated judges. A real judge would keep their own key.
- The trial on the site uses simulated blocks, so that nobody has to wait. It says so on the trial pages.
- The server knows whose work is whose and can read the files, because it has to show them to the judges.
- Zcash proves that a record is unchanged and when it was written. It does not prove that a person is the
  real author, or that a judge is fair.
- A participant can still tell a judge what they wrote. Codes make this harder, not impossible.
- It has had no independent security review. See [SECURITY.md](SECURITY.md).

## Demo

Simulated version, nothing to install: **https://adilqazy.vercel.app**

<!-- TODO: video -->

1. Open **Try it**, hand in a work, take a judge's seat, appeal, then press the buttons that cheat.
2. Open **Results** to see an olympiad whose records are on the Zcash testnet.

![Results of an olympiad recomputed in the browser](docs/results.png)

## What was made when, and by whom

- Design decisions, code and texts were written with an AI assistant, Claude by Anthropic, directed and
  checked by the team.
- Ready-made: zecd by zecrocks, Node.js, and Caddy on the server. All code in this repository is our own.
- The idea builds on earlier work: random juries in [Kleros](https://kleros.io) and sealed scores in
  [ChainJudge](https://github.com/SakthiQ/blockchain-project). New here is the whole path of an olympiad, with
  no tokens or stakes, hidden until the end by Zcash.
- Made before the official opening, on 17 December 2026: the protocol, the app, the tests and the testnet runs.
  Nothing was reused from older projects.
- Made during Build Weekend: <!-- TODO on 19-20 December -->

## License

[MIT](LICENSE)
