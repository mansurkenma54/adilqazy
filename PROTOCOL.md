# The SealScore protocol, version ADIL1

Anyone can run a contest or write a verifier from this page. The reference code is in
[packages/core/src](packages/core/src) and uses only WebCrypto.

## Building blocks

- `canonical(x)` is UTF-8 JSON without spaces, with object keys sorted by UTF-16 code units, and with strings and numbers
  written as `JSON.stringify` in ECMAScript writes them. Data contains no other types.
- `fingerprint(kind, data) = SHA-256(canonical(["ADIL1", kind, data]))`, for public data.
- `seal(kind, contest, data, nonce) = SHA-256(canonical(["ADIL1", kind, contest, data, nonce]))`.
  The nonce is 32 random bytes in hex. Without it a score from 0 to 7 could be guessed from its hash.
- Signatures are ECDSA P-256 with SHA-256, in base64url. Keys are raw uncompressed points in base64url.
- The contest has its own key. `contest id = first 16 hex characters of fingerprint("contest", key)`.

## Records

Every record is one line of ASCII in a Zcash shielded memo, at most 512 bytes:

```
ADIL1 <TYPE> <contest id> <fields...> <signature of everything before it>
```

| Type | Fields | Signed by | What is sealed |
| --- | --- | --- | --- |
| `RULES` | hash | contest | `fingerprint("rules", {rules, judges, secretSeal})`, where `secretSeal = seal("secret", …, draw secret)` |
| `TASK` | seal | contest | `seal("task", …, fingerprint("task", text))`, where `text` is `{en, ru}` |
| `ENTRY` | work id, `1`, seal | contest | `seal("entry", …, {fileHash, authorHash, version})`, where `authorHash = seal("author", …, {name, region})` |
| `CLOSE` | count, hash | contest | `fingerprint("list", [{id, version, seal}])` sorted by id |
| `BALLOT` | judge id, seal | that judge | `seal("ballot", …, {judge, scores: [{code, file, values, reasons}]})` |
| `APPEALS` | hash | contest | `fingerprint("appeals", ballots)` with opened ballots sorted by judge id |
| `REQUEST` | seal | contest | `seal("appeal-request", …, {entrySeal, criterion, argument})` |
| `FIX` | judge id, seal | that judge | `seal("fix", …, {code, file, argument, criterion, before, score, reason})` |
| `RESULT` | hash | contest | `fingerprint("result", places)` |

`file` is the SHA-256 of the file the judge was shown. It must equal the `fileHash` of the work. A judge learns
nothing new from it: they already have the file.
The browser retains the hash of the response it displays or offers for download and signs that hash.

A contest writes to one Zcash address that no other contest uses. A verifier ignores records with
another contest id or a wrong signature, because anybody may send memos to a published address.

## Order

`RULES` and `TASK` are in an earlier block than the first `ENTRY`. No `ENTRY` is later than `CLOSE`. The draw uses
the block at `height(CLOSE) + drawDelay`. Every `BALLOT` is in a later block than that one, every `FIX` in a later block
than the last `BALLOT`, and `RESULT` in a later block than all of them. Records in one block have no order.

For newly created contests, `closesAt` (UTC Unix epoch milliseconds, or null for manual closing) and `appealSeconds`
are also committed in `RULES`. A contest with a fixed deadline cannot close until that time. The verifier checks
the timestamp of the `CLOSE` block against it. After scores are opened, `APPEALS` commits to the entire opened
ballot set in a later block. All `FIX` records and `RESULT` must follow it. The independent verifier also checks
that the timestamp of the result block is at least `appealSeconds` after the appeal block. Older contests without
these fields use the original seven-record protocol and remain verifiable.

A work is sealed once. Two `ENTRY` records with the same work id and different seals make the contest invalid, and the
receipt of that work fails.

## Rules

The sealed rules contain `title`, `criteria` (`name`, `weight`), `jurySize`, `perEntry`, `minBallots`, `drawDelay`
and `judgingHours`. Olympiads made since v2 also seal `groups` (the regions or classes a judge may not judge)
and `practice`: `true` means program judges and sample works took part, and the result must be shown as practice.
A registry of up to 12 judges works whole; in a larger one `jurySize` is two thirds, so nobody knows the jury in advance. They are invalid unless weights are whole numbers from 1, `drawDelay` is at least 1,
`perEntry <= jurySize <= number of judges`, `minBallots` is more than half of `perEntry`, and every judge has their own
id and key. Each judge's key pair is made in the judge's browser; only the public key is in `RULES`.
For new contests, the appeal window is at least 24 hours (60 seconds for marked practice contests). It begins
after the `APPEALS` record is mined and sufficiently confirmed. Requests received after the window are rejected.

New rules include `appealRecords: true`. The server commits each accepted appeal with a separate, randomly salted
`REQUEST` memo, linking it to the participant's already sealed entry. The request and answer may be included in
the same block; the answer must never precede the request. Every request must follow the appeal-window anchor and
precede the result. The published bundle must include each opened request and salt, the signed correction when
answered, or an explicit unanswered status. The verifier rejects added, missing, modified or duplicated requests
and checks that the correction refers to the same argument. A participant may save the request receipt and later
pass it to `deploy/check.sh` as the optional second argument. Earlier results without this rule flag retain their
original verification behavior.

## The draw

`seed = HMAC(draw secret, "draw|" + block hash)`. The draw secret was sealed in `RULES`, so the organiser cannot
change it, and the block did not exist when submissions closed, so nobody could know the result.

1. Judges sorted by id are shuffled with `HMAC(seed, "jury")`. The first `jurySize` form the jury.
2. Works are shuffled with `HMAC(seed, "entries")`. Each gets the `perEntry` least busy judges who are not from
   the participant's region and not from the same organisation as each other. If there are too few, the
   next judge in the list joins the jury.
3. Work codes are 4 characters from `HMAC(draw secret, "code|judge|work|attempt")`, for judges and works sorted by id.
   If a code is already used anywhere in the contest, `attempt` grows by one. No two codes are equal.
4. An appeal goes to a judge chosen with `HMAC(draw secret, "appeal|block hash|work")` among those who have not
   judged the work and are not from the same region.

The shuffle is Fisher-Yates with rejection sampling: 32-bit big-endian numbers are taken from
`HMAC(seed, "stream|0")`, `HMAC(seed, "stream|1")` and so on. Ties between equally busy judges follow
`HMAC(seed, "entry|work")`. Details are in [draw.js](packages/core/src/draw.js).

## Scores

Each judge gives a whole score from 0 to 7 and a reason for each criterion. The median of the opened scores counts (with
two scores, their mean, so it can end in .5), and a correction replaces it. Each judge counts once. The
total is the weighted average scaled to 100 and rounded to two decimals. Equal totals share a place.

## Judges who do not finish

A judge who has not opened their scores `judgingHours` after the draw is listed in `unopened`. The contest goes on if every
work still has `minBallots` opened scores, otherwise it waits: there is no result without them. The list comes from
the organiser. A verifier cannot tell whether a judge refused or was left out, so it must show the list to the reader.

## Publishing and checking

After `RESULT` is mined, the organiser publishes the opened data and the viewing key of the contest's address.
A verifier reads the records with that key and checks rules, task, order, works, names, draw,
scores, corrections, result, and all recorded appeal requests when required by the sealed rules. They are in [verify.js](packages/core/src/verify.js). Every published field that a check
covers is recomputed and compared, including the jury, the reserves and the draw block.

The answer is only as good as the source of the records, the block hash and block timestamps. Take them from your own node or wallet, as
`deploy/check.sh` does. A page that gets them from the organiser shows only that the organiser's data is consistent.

## Test vectors

With nonce or seed `n` = 63 zeros and a 1:

| Input | Output |
| --- | --- |
| `fingerprint("rules", {b: 1, a: ["é", 2.5]})` | `880d86a80894aeaf8890b52298012354f523d10c70f45724581be3c3bee4a69d` |
| `seal("ballot", "c", {a: 1}, n)` | `72d923f3eb1c3be20ca5c787c769e6022bdd88b06d58586841ce50535cdaa92f` |
| codes for secret `01` × 32, judges `00000261` and `000003aa`, work `00000001` | `FPSV, SGVY` |
| shuffle of `a b c d e` with seed `n` | `a b e c d` |

[examples/testnet-olympiad.json](examples/testnet-olympiad.json) is a complete contest that passes all ten checks, including request accounting. Earlier archived examples pass their original nine checks.
