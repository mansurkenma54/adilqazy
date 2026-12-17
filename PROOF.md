# Evidence from the Zcash testnet

Run on 17 December 2026 with zecd 0.11.0-rc1 and `testnet.zec.rocks:443`.
Command: `npm run check:testnet`.

| What | Transaction | Block |
| --- | --- | --- |
| Two `ENTRY` records, 1 zatoshi each, in one transaction | `e837dc8104e54b0ef9ba930f56efe357d024697a8f5bc8df3b475fa1784374a8` | 4756101 |

Result of that run:

- the viewing-key wallet read both records 82 seconds after the send started;
- both original files were accepted, a changed file was rejected;
- the viewing-key wallet refused to spend (`-4 Private keys are disabled`);
- the transaction fee was 15,000 zatoshis (0.00015 TAZ).

The files in this check are short test strings, not real submissions. The records are
shielded: a block explorer shows the transaction but not the memos.

## The same path through the website, 17 December 2026

A work was submitted in the browser, sealed, and checked with its receipt. The original file passed;
a copy with one changed byte was rejected.

| Record | Transaction | Block |
| --- | --- | --- |
| `RULES` | `550220224c7422d9ab133a8e91f01c430602af5b76a972e0b50d76528cd6a84b` | 4756141 |
| `TASK` | `550220224c7422d9ab133a8e91f01c430602af5b76a972e0b50d76528cd6a84b` | 4756141 |
| `ENTRY` | `8afc100c6f8064c58a5e797a96344cff6f12218626ec85adca6e989b5fef4bba` | 4756144 |

## A whole olympiad, 17 December 2026

Contest `f819af97ff0e4c47`: 6 invented works, a registry of 30 simulated judges, one appeal.
The server was restarted in the middle and continued from the same place.
The draw used block 4756172, `000065cb3f003d7a116fa7a27ec69f8cf9f965278df6196f3ee5a3c0cdf66de6`.

| Block | Records | Transaction |
| --- | --- | --- |
| 4756165 | 1 TASK, 1 RULES | `be98268b14b87667ad40f34b499d1cd3b38806d62a385b6c64ed115b87abd516` |
| 4756167 | 6 ENTRY | `bba90d3ae4c4f5ea38539d6b2ca42e785d8b8d2b6b7059ed963e279a9766e86a` |
| 4756170 | 1 CLOSE | `e412e3045db5467c6e3adafeabe52c078b9952695408174cf3dd0fb58ccf80de` |
| 4756178 | 8 BALLOT | `b334a0a3af7b100fe890f407a992dff126f382d0887a919ed3e5aa29f76c036c` |
| 4756182 | 1 FIX | `5387a171d7180a3d66fee19dbaa353844455fb7fdabcb3e0c8701d3bd98d6729` |
| 4756185 | 1 RESULT | `f32af109cb893142597df36f7126f486fa35f42bfe0157126c1488c02ba10f67` |

It was then checked with `npm run verify` against a **separate, newly created zecd** that had only the
viewing key and never contacted the AdilQazy server: all 9 checks passed. The same data with one
score changed failed, as it should.

## An olympiad in its own mailbox, 17 December 2026

Since this run every contest writes to its own Zcash address. Contest `1afbb3474a916087`,
draw block 4756247, `00003763235ce2d2a8d7c61411ccfb4e96659678a9820ae3e4c323ffcd4ecdb0`.

| Block | Records | Transaction |
| --- | --- | --- |
| 4756240 | 1 RULES, 1 TASK | `98951930fed3fbda812a27727151e591467fb32495a45f5fad10367ff395b446` |
| 4756243 | 6 ENTRY | `a60c68f4b2004765f70948cf40c3386b774128e78578a889f21bdd3f1725d049` |
| 4756245 | 1 CLOSE | `acb62d7d94a119b666a73983d563a917623bf7072938ac0ae6fbfe02278eb2e5` |
| 4756253 | 8 BALLOT | `6b2e281bddb60ec15b2a6ac9c732547d04146655c42d515224d88b98e2bb3886` |
| 4756256 | 1 FIX | `66ef8dbb22c2f6830ac28cf57906586555e0e556afde405077ad5c750cdf260c` |
| 4756259 | 1 RESULT | `29745c545c8c8cd333016c4c06a7606f92ec3953eae5b7e44bce903b0cb05efa` |

`deploy/check.sh` created a new wallet from the viewing key below. It saw exactly these 19 records
and none of the contest that was still open. All 9 checks passed in 22 seconds. With one score changed
in the file, the check failed. Node.js ran on Windows and zecd in WSL during this check.

Anyone can read the records with this key (birthday 4756137):

```
uviewtest1v2m33q6tg2qfuq0c3pm0fmrkuafnwmg3h804cmy49m9s3h3vnmmwxr9rdmarswh8jh7w0v6fjvwmy5czq7nn7mfwmk58aq3n0s2ass5n3k65h75g58sfuwlzfrvfueezzsj34hxg0rvya4w7yl8s7lpn2h5hverj00pxh44az5jadhs6w4mpzh3xyluw8s6zhatcgaxq3sewj2jxsc4ddt0zk5jt6jye3h2c5lshfayte6wr0e26ek2jsmvjak7pcd2n5klf00yuxyd4t9my2sffdqdkenz59z5rxcj3vvj3rnm4jmmqld2d8h6dz4t5h2nan5makavfpqpk0z3jmzrst59elx64k3laermfqem0jadrf4rxrc8scuzghpynuaukhjp7h7q8fjl0qu5f9x58dt27pugr6ztrx5fsjjmvghf8e3a3we4acd4wycp46szag4cj9lz6uytty9v8j3j3xtt6fauqy8lljlj6pmhclpkj4vfz3trw
```
