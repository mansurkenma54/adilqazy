# The AdilQazy protocol, version ADIL1

Anyone can run a contest or write a verifier from this page. The reference code is in
[packages/core/src](packages/core/src) and uses only WebCrypto.

## Building blocks

- `canonical(x)` is JSON without spaces and with object keys sorted.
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
| `TASK` | seal | contest | `seal("task", …, hash of the task)` |
| `ENTRY` | work id, version, seal | contest | `seal("entry", …, {fileHash, authorHash, version})`, where `authorHash = seal("author", …, {name, region})` |
| `CLOSE` | count, hash | contest | `fingerprint("list", [{id, version, seal}])` sorted by id |
| `BALLOT` | judge id, seal | that judge | `seal("ballot", …, {judge, scores: [{code, values, reasons}]})` |
| `FIX` | judge id, seal | that judge | `seal("fix", …, {code, criterion, before, score, reason})` |
| `RESULT` | hash | contest | `fingerprint("result", places)` |

A contest writes to one Zcash address that no other contest uses. A verifier ignores records with
another contest id or a wrong signature, because anybody may send memos to a published address.

## Order

`RULES` and `TASK` are in an earlier block than the first `ENTRY`. No `ENTRY` is later than `CLOSE`. The draw uses
the block at `height(CLOSE) + drawDelay`. Every `BALLOT` is later than that block. Every `FIX` is no earlier
than the last `BALLOT`, and `RESULT` is the last.

## The draw

`seed = HMAC(draw secret, "draw|" + block hash)`. The draw secret was sealed in `RULES`, so the organiser cannot
change it, and the block did not exist when submissions closed, so nobody could know the result.

1. Judges sorted by id are shuffled with `HMAC(seed, "jury")`. The first `jurySize` form the jury.
2. Works are shuffled with `HMAC(seed, "entries")`. Each gets the `perEntry` least busy judges who are not from
   the participant's region and not from the same organisation as each other. If there are too few, the
   next judge in the list joins the jury.
3. Work codes are 4 characters from `HMAC(draw secret, "code|judge|work|attempt")`, so every judge has different codes.
4. An appeal goes to a judge chosen with `HMAC(draw secret, "appeal|block hash|work")` among those who have not
   judged the work and are not from the same region.

The shuffle is Fisher-Yates with rejection sampling. Details are in [draw.js](packages/core/src/draw.js).

## Scores

Each criterion gets a whole score from 0 to 7. The median of the opened scores counts, and a correction replaces it. The
total is the weighted average scaled to 100 and rounded to two decimals. Equal totals share a place.

## Publishing and checking

After `RESULT` is mined, the organiser publishes the opened data and the viewing key of the contest's address.
A verifier reads the records with that key and makes nine checks: rules, task, order, works, names, draw,
scores, corrections, result. They are in [verify.js](packages/core/src/verify.js).
