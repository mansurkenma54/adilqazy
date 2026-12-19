# SealScore

**Every score leaves proof.** SealScore helps school and university olympiads publish independently
verifiable results. Submissions are committed to Zcash before judging, a future block determines the jury,
judges score coded works, and appeal decisions preserve the original scores.

Category: **III. Records & Verification**. Built for Zcash Build Weekend Kazakhstan 2026.

**Live Zcash testnet:** https://168-107-88-143.sslip.io — open the published olympiad or verify a sample file.
**Instant sandbox:** https://sealscore.vercel.app — run the whole workflow without waiting for blocks.
**Independent verification:** `bash deploy/check.sh examples/testnet-olympiad.json` reads the real shielded
records using the published viewing key.

## Judge quickstart (under a minute)

1. Open the [live testnet](https://168-107-88-143.sslip.io/) and try **Verify original**, then **Verify changed copy**. The browser checks the exact bytes against the same mined receipt.
2. Open [verified results](https://168-107-88-143.sslip.io/#/example). Raise a score in the tamper panel and watch the verifier reject the altered copy. Restore the original.
3. Inspect the [real transactions and independent verification instructions](PROOF.md), or run the [instant sandbox](https://sealscore.vercel.app/) for the full organizer, participant and judge workflow.

![SealScore: olympiad results anyone can check](docs/sealscore-poster.png)

## 1. Team

- Abilmansur Arystanbay — full-stack development, Zcash integration, protocol, testing and deployment.
- Karakat Akbayeva — UI/UX design, visual design and user experience.

## 2. Project Description

In a school or university olympiad, participants have to trust the organiser on four things: that
the work which was judged is the work they handed in, that the jury was not chosen for someone, that
scores were not changed afterwards, and that judges did not know the names. SealScore turns the first three
into checks and makes the fourth harder to break: judges get codes, but the server still knows the names.

There are four roles, each with its own private link:

1. **Organiser** writes the rules and the task. The draft is free and private. They invite judges with one-time
   links and press **Seal the rules and open**: the rules, the judge list and a hidden task go to Zcash.
2. **Judge** opens the invitation. Their browser creates a signing key and keeps it; only the public key goes to
   the server. The delivered web application must be trusted, and the organizer registers judge identities and affiliations.
3. **Participant** hands in a file. The browser computes its seal, Zcash keeps it, the participant keeps a receipt.
4. **Anyone** can open the public page, and after the end recompute the whole olympiad.

What happens in between:

- **Draw.** After submissions close, the hash of a later Zcash block decides who judges what. A judge never
  gets a work from their own group (region or class), and the judges of one work come from different schools.
- **Judge.** Each judge sees a different code for the same work, scores every criterion from 0 to 7 with a reason,
   and signs the hash of the exact file response they opened. Scores stay sealed until all assigned judges have
   sealed theirs, or the judging deadline arrives, then open together.
  The median counts, so one unfair judge out of three cannot pull a score past the other two.
- **Appeal.** An on-chain commitment opens the appeal window. New contests also seal every received request, issue a downloadable appeal receipt and verify that all recorded requests and their statuses appear in the published result. A drawn judge who has not seen the work answers
  with a new score and a reason. A normal olympiad allows at least 24 hours for appeals; a marked practice one
  allows at least 60 seconds. The old score stays. The organiser cannot publish early.
- **Result.** The organiser publishes it, and the olympiad's viewing key with it.

A **practice olympiad** fills the missing people with program judges and six sample works, so a single person
can go through the whole path on the testnet in about 15 minutes. It is marked `practice` in its sealed rules
and on every page. The program judges use the same invitations, keys and API as people do.

It is for organisers of school, city and regional olympiads in Kazakhstan, and for the participants who want to
check them. The site is in Kazakh, Russian and English.

## 3. Zcash Integration

Zcash is not used for payment here. It is where the contest commits to each step, in order, in private.

| What Zcash gives | How it is used |
| --- | --- |
| Shielded memos | Nine kinds of signed record in new contests: rules, task, works, closing, scores, appeal window, appeal requests, corrections, result. |
| Privacy | Outsiders cannot read the encrypted memos while a contest runs. Public transaction timing and output counts remain observable, and the server has access to the work files. |
| Viewing keys | Each contest has its own address. When it ends, its viewing key is published: everyone can read all its records, nobody can spend, and other contests stay closed. |
| Block order | Shows that the rules came before the works and the scores after the draw. |
| Block hash | The public randomness of the draw, unknown when submissions close. |

The app talks to [zecd](https://github.com/zecrocks/zecd) over JSON-RPC in
[packages/zecd/src/client.js](packages/zecd/src/client.js): `z_sendmany` writes up to 10 records in one
shielded transaction, 1 zatoshi for each record plus the network fee, and `z_listtransactions` on a **viewing-only** wallet reads them back.
The record format is described in [PROTOCOL.md](PROTOCOL.md). Transactions of a complete olympiad are
listed in [PROOF.md](PROOF.md). The live server runs on the Zcash **testnet**. The Vercel copy runs an isolated
sandbox and lets anyone verify the published testnet example, including an actual file and receipt.

The integration follows the event's [Records & Verification](https://buildz.cash/#tracks) use cases, including proof of existence, commit-reveal and selective disclosure. The receipt design is related to [Memo Stones](https://appliedzcash.com/patterns/memo-stones/). SealScore places individually signed commitments directly in a dedicated shielded mailbox and uses a [viewing-only wallet](https://appliedzcash.com/basics/watch-only-keys/) for independent auditing.

```mermaid
flowchart LR
    P[Participant browser] -->|File hash and salted commitment| S[SealScore API]
    J[Judge browser] -->|Signed sealed ballot or correction| S
    O[Organizer browser] -->|Rules, task and stage changes| S
    S -->|Encrypted files and record queue| DB[(SQLite)]
    S -->|Signed memos via JSON-RPC| W[Spending wallet]
    W -->|Shielded testnet transactions| Z[(Zcash)]
    Z -->|Published viewing key| V[Independent viewing wallet]
    V --> C[Shared verifier in Node.js]
    S -->|Opened bundle and records| B[Shared verifier in browser]
```

### Code map

| Folder | Contents |
| --- | --- |
| [packages/core](packages/core) | The protocol: seals, records, draw, scores, verifier. Runs in the browser and in Node.js. |
| [packages/zecd](packages/zecd) | Client for the Zcash wallet daemon |
| [apps/server](apps/server) | Roles and access links, olympiad stages, encrypted storage, the queue that writes to Zcash, HTTP API |
| [apps/web](apps/web) | The site in Kazakh, Russian and English, without a framework |
| [deploy](deploy) | Wallet setup, the independent check, server installation |
| [examples](examples) | A finished olympiad from the testnet, ready to verify |

## 4. Installation

**To try the app without Zcash** you need only [Node.js 24](https://nodejs.org). There are no packages to
install: the project has no dependencies.

```bash
git clone https://github.com/mansurkenma54/sealscore.git && cd sealscore
npm run simulate                   # the sandbox at http://127.0.0.1:3000
```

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

## 5. Running the Project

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

Each olympiad uses its own Zcash address ("mailbox"). `deploy/testnet-init.sh` makes four by default; to make more, stop the
daemons and run `MAILBOXES=16 bash deploy/testnet-init.sh`. The last one is kept for `npm run check:testnet`.
If `CREATE_CODE` is set in `.env`, creating an olympiad asks for that code, so strangers cannot spend your coins.

## 6. Testing

```bash
npm test                           # no Zcash needed
```

Expected: `pass 86`, `fail 0`. The tests run whole olympiads through the HTTP API as separate people, check
that a judge's private key never reaches the server, and try 32 ways of cheating that must be caught, among
them a false record signed with the real olympiad key, a crash while sending and a chain reorganisation.

```bash
bash deploy/check.sh examples/testnet-olympiad.json
```

This checks an olympiad that ran on the testnet, **without our server, coins or a wallet of your own**. It needs
Linux (or WSL), Node.js and zecd in `/opt/zecd`. The script creates a fresh viewing-only wallet from the published
key, reads the records from the testnet and recomputes the olympiad. Expected: ten lines starting with `OK` and
`Everything matches.` Change any score in the file and it answers `FAIL`. Every finished olympiad offers the same
file on its page. A participant can add a file or appeal receipt as a second argument to check its inclusion. The current example has a [saved appeal receipt](examples/testnet-appeal-receipt.json).

```bash
npm run check:testnet              # seals two files on the testnet, needs coins
```

Expected: four lines starting with `OK`, usually after the next block. It gives up after 15 minutes.

By hand, in the sandbox or on the testnet:

1. **Create an olympiad** → **Fill with an example** → **Create the draft**. Expected: the organiser page, stage 1 of 5.
2. Add yourself as a judge, open your invitation link, **Accept**. Expected: "Accepted, key registered" on the organiser page.
3. **Add practice judges** if no other judges are available, then **Seal the rules and open**. Expected: within 1–3 minutes on the testnet
   the records RULES and TASK show a block number and a link to the block explorer.
4. **Add 6 practice works**, then on the public page hand in a file of your own. Expected: a receipt with a block.
5. **Close submissions** (or wait for the sealed deadline). Your judge page lists works under codes. Open each
   assigned file, score it and **Seal my scores**.
6. On your work's page appeal one criterion. Expected: a drawn judge answers, the old and new score both stay.
7. Wait for the sealed appeal window to end, then **Publish the result**. Expected: the public page says
  *The result is confirmed* and *10 of 10 checks passed* for new contests and the current real testnet example. Older archived examples have nine checks.
   Under **Test the check: change a copy** every button makes the same check fail and name what changed.

Quick file-integrity check: open [Check a file on the live testnet site](https://168-107-88-143.sslip.io/#/check)
and click **Verify original**, then **Verify changed copy**. The original matches a mined testnet commitment;
the edited copy is rejected. Both the sample file and receipt can be downloaded. The live lookup reads the
wallet, while the same sample on Vercel uses the published testnet records.

## 7. Project Limitations

- It runs on the Zcash testnet. Moving to the main network needs only other settings, but nobody has paid real fees for it yet.
- The sandbox on Vercel simulates blocks in the visitor's browser and says so. Its olympiads are not on Zcash.
- The browser check trusts our server to supply the records, block hash and block timestamps. `deploy/check.sh` obtains them with its own viewing wallet.
- New contests verify recorded appeal requests. A request omitted before it is mined cannot be independently established. Save its receipt and wait for confirmation. Legacy results committed only answered corrections.
- Task attachment downloads are checked against the published fingerprint. During judging, the server supplies that fingerprint and the task commitment can be independently recomputed from the final bundle.
- The server knows whose work is whose and can read the files, because it has to show them to judges.
  Judges see only codes.
- A judge's key lives in their browser. If they clear it without the backup file, they cannot sign any more.
  They also trust the application code served to that browser. The organizer registers judge identities and affiliations.
- If a judge never opens their scores, the result names that judge. Zcash cannot show why.
- Zcash proves that a record is unchanged and when it was written. It does not prove who the real author is,
  or that a judge is fair.
- A participant can still tell a judge what they wrote. Codes make this harder, not impossible.
- It has had no independent security review. See [SECURITY.md](SECURITY.md).

## 8. Demo

**Live testnet:** https://168-107-88-143.sslip.io — results, file verification and explorer links work without signing in.
Use **Start live practice** to run a bounded ready-made olympiad with program judges on the real testnet, without a code.
Custom live contests use an organizer access code to protect the limited testnet wallet pool. The public practice
quota is configurable with `PUBLIC_PRACTICE_LIMIT`; it is disabled by default when installing locally. `UNLISTED_OLYMPIADS`
(comma-separated ids) hides early test runs from the public list; they stay open by direct link.
Judges can also run the complete creation workflow instantly from https://sealscore.vercel.app, or run it locally.

**[Demo video, 2:44, 1080p, 14 MB](docs/sealscore-demo.mp4)** ([English subtitles](docs/sealscore-demo.srt)). It opens
on the real testnet olympiad, raises one score as a dishonest organiser would and shows the verifier reject it.
Then: the problem, how an olympiad runs (with its real block heights), why it needs shielded memos and viewing keys,
a real receipt checked on the live site, the block explorer view, the architecture, and a real run of
`deploy/check.sh` (22 records, 10 of 10 checks, 17.6 s). Narration is synthetic (Microsoft neural voice); the music and sound effects are synthesised in code; every
screen and number is from the live system.

![Results of the testnet olympiad recomputed in the browser](docs/design/new-results.jpg)

## 9. Work before the event, reused parts and AI

- Design decisions, code and texts were written with AI assistants, directed and checked by the team: Claude by
  Anthropic for the protocol and the app, Codex by OpenAI for an earlier look of the site and the logo.
- Ready-made: zecd by zecrocks, Node.js, Caddy on the server and Inter fonts. The application code is original team-directed, AI-assisted work.
- The idea builds on earlier work: random juries in [Kleros](https://kleros.io) and sealed scores in
  [ChainJudge](https://github.com/SakthiQ/blockchain-project). New here is the whole path of an olympiad, with
  no tokens or stakes, and records that Zcash keeps private until the end.
- Made before the official opening, on 17–19 December 2026: the protocol, the app, the tests and the testnet runs.
  Nothing was reused from older projects. Another AI assistant audited this version and found holes in the
  verifier; they are fixed and each has a test.
- Before the official opening, the team also added file integrity checks using the exact displayed bytes,
  sealed submission and appeal timing, a public testnet file/receipt demonstration, independent block-time checks,
  and the responsive workspace redesign using AI-assisted implementation.
- Inter, distributed under the SIL Open Font License, is bundled in [apps/web/fonts](apps/web/fonts/OFL.txt).
- On December 19, the team added the independent appeal-request check and receipts, task-attachment verification,
  receipt fingerprint validation and interactive proof-first English dashboard with AI-assisted implementation.
  The Git history records the release changes and their dates.

## License

[MIT](LICENSE)
