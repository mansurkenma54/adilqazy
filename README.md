# SealScore

**Olympiad results that anyone can check.** Works are sealed in Zcash before judging, a future Zcash
block picks the jury, judges score codes instead of names, and corrections stay next to the old score.

Category: **III. Records & Verification**. Built for Zcash Build Weekend Kazakhstan 2026.

**Three ways to check it quickly:** open https://sealscore.vercel.app, run it yourself with
`npm run simulate`, or let
`bash deploy/check.sh examples/testnet-olympiad.json` verify a finished olympiad from the Zcash testnet.

![SealScore checks three places from the testnet olympiad](docs/design/home-1440.png)

## Team

<!-- TODO: names and roles -->

## Project Description

In a school or university olympiad, participants have to trust the organiser on four things: that
the work which was judged is the work they handed in, that the jury was not chosen for someone, that
scores were not changed afterwards, and that judges did not know the names. SealScore turns the first three
into checks and makes the fourth harder to break: judges get codes, but the server still knows the names.

There are four roles, each with its own private link:

1. **Organiser** writes the rules and the task. The draft is free and private. They invite judges with one-time
   links and press **Seal the rules and open**: the rules, the judge list and a hidden task go to Zcash.
2. **Judge** opens the invitation. Their browser creates a signing key and keeps it; only the public key goes to
   the server, so neither the organiser nor the server can sign for them.
3. **Participant** hands in a file. The browser computes its seal, Zcash keeps it, the participant keeps a receipt.
4. **Anyone** can open the public page, and after the end recompute the whole olympiad.

What happens in between:

- **Draw.** After submissions close, the hash of a later Zcash block decides who judges what. A judge never
  gets a work from their own group (region or class), and the judges of one work come from different schools.
- **Judge.** Each judge sees a different code for the same work, scores every criterion from 0 to 7 with a reason,
  and signs the hash of the file they were shown. Scores are sealed before anyone sees them, then opened.
  The median counts, so one unfair judge out of three cannot pull a score past the other two.
- **Appeal.** A drawn judge who has not seen the work answers with a new score and a reason. The old score stays.
- **Result.** The organiser publishes it, and the olympiad's viewing key with it.

A **practice olympiad** fills the missing people with program judges and six sample works, so a single person
can go through the whole path on the testnet in about 15 minutes. It is marked `practice` in its sealed rules
and on every page. The program judges use the same invitations, keys and API as people do.

It is for organisers of school, city and regional olympiads in Kazakhstan, and for the participants who want to
check them. The site is in Kazakh, Russian and English.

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
listed in [PROOF.md](PROOF.md). The full version runs on the Zcash **testnet**. The Vercel copy has no wallet: it runs a sandbox with
simulated blocks in the visitor's browser and says so under the header of every page.

## What is where

| Folder | Contents |
| --- | --- |
| [packages/core](packages/core) | The protocol: seals, records, draw, scores, verifier. Runs in the browser and in Node.js. |
| [packages/zecd](packages/zecd) | Client for the Zcash wallet daemon |
| [apps/server](apps/server) | Roles and access links, olympiad stages, encrypted storage, the queue that writes to Zcash, HTTP API |
| [apps/web](apps/web) | The site in Kazakh, Russian and English, without a framework |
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
[faucet](https://faucet.testnet.valargroup.dev). A practice olympiad costs about 0.002 TAZ in fees.

**To put it on a server:** `bash deploy/install.sh your.domain` as root on Ubuntu 24.04 or newer.

## Running

```bash
npm run simulate                   # sandbox: simulated blocks, nothing stored on the server
```

Open the address it prints, usually http://127.0.0.1:3000. If that port is busy, it takes the next free one. To choose
a port yourself: `PORT=4000 npm run simulate`, or in PowerShell `$env:PORT=4000; npm run simulate`.
The sandbox never contacts Zcash. Each visitor's browser carries its own olympiads, so several copies of the
server can answer the same visitor. This is what runs on Vercel.

The full version needs two terminals:

```bash
bash deploy/testnet-run.sh         # the two wallet daemons, keep this running
npm start                          # the site on the Zcash testnet
```

Each olympiad uses its own Zcash address ("mailbox"). `deploy/testnet-init.sh` makes eight; to make more, stop the
daemons and run `MAILBOXES=16 bash deploy/testnet-init.sh`. The last one is kept for `npm run check:testnet`.
If `CREATE_CODE` is set in `.env`, creating an olympiad asks for that code, so strangers cannot spend your coins.

## Testing

```bash
npm test                           # no Zcash needed
```

Expected: `pass 81`, `fail 0`. The tests run whole olympiads through the HTTP API as separate people, check
that a judge's private key never reaches the server, and try 32 ways of cheating that must be caught, among
them a false record signed with the real olympiad key, a crash while sending and a chain reorganisation.

```bash
bash deploy/check.sh examples/testnet-olympiad.json
```

This checks an olympiad that ran on the testnet, **without our server, coins or a wallet of your own**. It needs
Linux (or WSL), Node.js and zecd in `/opt/zecd`. The script creates a fresh viewing-only wallet from the published
key, reads the records from the testnet and recomputes the olympiad. Expected: nine lines starting with `OK` and
`Everything matches.` Change any score in the file and it answers `FAIL`. Every finished olympiad offers the same
file on its page. A participant can add their receipt as a second argument to check that their own work is in it.

```bash
npm run check:testnet              # seals two files on the testnet, needs coins
```

Expected: four lines starting with `OK`, usually after the next block. It gives up after 15 minutes.

By hand, in the sandbox or on the testnet:

1. **Create an olympiad** → **Fill with an example** → **Create the draft**. Expected: the organiser page, stage 1 of 5.
2. Add yourself as a judge, open your invitation link, **Accept**. Expected: "Accepted, key registered" on the organiser page.
3. **No judges at hand? Run a practice olympiad** → **Add practice judges**, then **Seal the rules and open**. Expected: within 1–3 minutes on the testnet
   the records RULES and TASK show a block number and a link to the block explorer.
4. **Add 6 practice works**, then on the public page hand in a file of your own. Expected: a receipt with a block.
5. **Close submissions**. Your judge page lists works under codes. Score them and **Seal my scores**.
6. On your work's page appeal one criterion. Expected: a drawn judge answers, the old and new score both stay.
7. **Publish the result**. Expected: the public page says *The result is confirmed* and *9 of 9 checks passed*.
   Under **Test the check: change a copy** every button makes the same check fail and name what changed.

## Limitations

- It runs on the Zcash testnet. Moving to the main network needs only other settings, but nobody has paid real fees for it yet.
- The sandbox on Vercel simulates blocks in the visitor's browser and says so. Its olympiads are not on Zcash.
- The check in the browser trusts our server to supply the records and the block hash. `deploy/check.sh` does not.
- The server knows whose work is whose and can read the files, because it has to show them to judges.
  Judges see only codes.
- A judge's key lives in their browser. If they clear it without the backup file, they cannot sign any more.
- If a judge never opens their scores, the result names that judge. Zcash cannot show why.
- Zcash proves that a record is unchanged and when it was written. It does not prove who the real author is,
  or that a judge is fair.
- A participant can still tell a judge what they wrote. Codes make this harder, not impossible.
- It has had no independent security review. See [SECURITY.md](SECURITY.md).

## Demo

**https://sealscore.vercel.app** (sandbox, simulated blocks; **See a finished one** shows the olympiad that ran on the testnet)

<!-- TODO: video -->

![Results of an olympiad recomputed in the browser](docs/design/results-1440.png)

## What was made when, and by whom

- Design decisions, code and texts were written with AI assistants, directed and checked by the team: Claude by
  Anthropic for the protocol and the app, Codex by OpenAI for an earlier look of the site and the logo.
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
