# Evidence from the Zcash testnet

The first section is the current example on both public sites. Earlier runs are retained for comparison. The verifier
supports the v2 and latest record formats. The initial experimental formats further below are historical evidence.

## Current example — auditable appeal receipts, 19 December 2026 (UTC)

Olympiad `d870f59236e9c4f5`: seven test works, eight separate signing keys, a sealed appeal request, and a signed appeal decision. A scripted organizer and participant, one independently signing test judge and seven marked practice judges exercised the deployed live testnet service. The task attachment hash matched its exact bytes. The server refused early publication, the original submission verified, and the changed copy was rejected. All ten integrity checks passed, including appeal-request accounting. A fresh viewing-only wallet independently read all 22 records at tip 4761418 and returned ten successful integrity checks, one additional successful appeal-receipt inclusion check, and `Everything matches.`

Data: [examples/testnet-olympiad.json](examples/testnet-olympiad.json). The example [appeal receipt](examples/testnet-appeal-receipt.json) can also be checked using `bash deploy/check.sh examples/testnet-olympiad.json examples/testnet-appeal-receipt.json`. Live result: https://168-107-88-143.sslip.io/#/o/d870f59236e9c4f5. Draw block: 4761396.

| Block | Records | Transaction |
| --- | --- | --- |
| 4761390 | TASK, RULES | [9c8c7687…](https://testnet.zecblock.com/tx/9c8c7687c097fac55056d3de4766a8d089f9939ec2d564837b69e614f4878048) |
| 4761392 | 7 × ENTRY | [5b134eb2…](https://testnet.zecblock.com/tx/5b134eb28049f14e967345fe277e237f1ba1e1ee29d4d32df62ef5ac09173693) |
| 4761394 | CLOSE | [ee0c3ec3…](https://testnet.zecblock.com/tx/ee0c3ec3b925e82f3d420965274ea273442e5c37ff0143c10dd0b5a2b7dcc068) |
| 4761401 | 8 × BALLOT | [d1971dbc…](https://testnet.zecblock.com/tx/d1971dbc270851c4d3ec6b0a31b1ae2a2c81a95c0d4ccb8ac8d0632612433704) |
| 4761402 | APPEALS | [ad197cce…](https://testnet.zecblock.com/tx/ad197cce086e3aae4e2a0adf9a31867bb0f32149eed88217f61432665de2a32e) |
| 4761406 | REQUEST | [267413c7…](https://testnet.zecblock.com/tx/267413c7307f480bbe249e581ebe218f96a07cf17e1d08841a79028b22987824) |
| 4761407 | FIX | [aa380585…](https://testnet.zecblock.com/tx/aa3805853b9651ec33188f41cb4f87cdbf8fcc477d1be9207ac9fb261abe2a20) |
| 4761412 | RESULT | [43c268a7…](https://testnet.zecblock.com/tx/43c268a7dc4bb7c27704b5ac13b1286acfc930d0d7abe20e1c073467fe988101) |

22 records in eight transactions. The result block timestamp is 226 seconds later than the appeal anchor. The published result is a practice example with test participants and program judges identified as such.

## Earlier example — appeal-window verification, 18 December 2026 (UTC)

Olympiad `170fb1986ec81f98`: seven test works, eight separate signing keys, a signed appeal decision and an explicit
`APPEALS` commitment. The run took place against the live testnet API using a scripted organizer, participant and one
externally signing test judge, plus the same seven practice judges provided by the app. The sealed rules mark it as practice.

- An attempt to publish the result during the 60-second practice appeal window was rejected by the live server.
- The participant's original file matched its mined receipt; adding one character caused the check to fail.
- All nine checks passed using the Zcash wallet's actual block hashes and block timestamps.
- A separate fresh viewing-only wallet imported the published key and read all 21 records directly from the testnet.
  The viewing-only check of this earlier example returned nine `OK` lines and `Everything matches.`

Data: [examples/testnet-olympiad-appeal-window.json](examples/testnet-olympiad-appeal-window.json). Live result:
https://168-107-88-143.sslip.io/#/o/170fb1986ec81f98. Draw block: 4759844.

| Block | Records | Transaction |
| --- | --- | --- |
| 4759837 | RULES, TASK | [b2c50b2a…](https://testnet.zecblock.com/tx/b2c50b2a411b626c2b6c3e4995300cfcada335bd113138d98c21be57b94ed724) |
| 4759838 | 7 × ENTRY | [ae7fb822…](https://testnet.zecblock.com/tx/ae7fb822157ac5b7566d5a928eeb621c1086c56cd001c4ca5c26ef15d32de3cc) |
| 4759842 | CLOSE | [9bce59ca…](https://testnet.zecblock.com/tx/9bce59ca9abd86b90b3990c7ba495dcd8578405ae9bbeffb6d6e58e058cc0c36) |
| 4759848 | 8 × BALLOT | [1fc4f8da…](https://testnet.zecblock.com/tx/1fc4f8daed3d8cf9d9fdcdd9f73706d0173520a286efa0b94cd28adbbc2a11ea) |
| 4759849 | APPEALS | [985ea62a…](https://testnet.zecblock.com/tx/985ea62a01da8d123a6da996721a2f74404ce20ce1d496600740c8feeadb4167) |
| 4759853 | FIX | [0d2d8766…](https://testnet.zecblock.com/tx/0d2d8766e36c67f457f78715cc7490694129528eeae9297cf3377b295209f56f) |
| 4759860 | RESULT | [008f0a35…](https://testnet.zecblock.com/tx/008f0a3585cdb3d58a8c10910a4310f3b5f18ac339c85f4614ed2bcddade555c) |

21 records in seven transactions. The result block is 210 seconds later than the appeal block by their recorded timestamps.

## The example olympiad, 18 December 2026 (v2, through the website)

Olympiad `e7b5253b78e7abcb`, a **practice** olympiad (marked in its sealed rules). Everything was done in the browser,
on the server running on the testnet:

- the organiser created a draft and invited one judge, who accepted in another browser profile: the key pair was made
  in that browser and only the public key reached the server;
- seven practice judges and six sample works were added by the buttons for a practice olympiad;
- one work was handed in on the public page, then submissions were closed;
- draw block 4756894, `000010263df2e6096dc90abaac8fb08152595d16a2096f9a7041e03f8ec442b7`;
- the browser judge scored two works and sealed the scores; the page opened them by itself once mined;
- the participant appealed one criterion, a drawn practice judge answered, then the organiser published the result.

20 records in 8 transactions, from block 4756885 to 4756906, about 25 minutes. `bash deploy/check.sh
examples/testnet-olympiad-v2.json` with a fresh viewing-only wallet: nine `OK` and `Everything matches.` After one
judge's score was changed in a copy of the file: `FAIL scores are the ones the judges signed`.
Data: [examples/testnet-olympiad-v2.json](examples/testnet-olympiad-v2.json).

| Block | Records | Transaction |
| --- | --- | --- |
| 4756885 | RULES, TASK | [a1800a55…](https://testnet.zecblock.com/tx/a1800a554893e1d46d5e74e9b01222a46cb0d7a2599503e618a2927e643115aa) |
| 4756890 | 6 × ENTRY (sample works) | [47f56e85…](https://testnet.zecblock.com/tx/47f56e859b17baa756be58530310418c7938e89f29a195b42916de0bb83c748a) |
| 4756891 | ENTRY (handed in on the public page) | [51312562…](https://testnet.zecblock.com/tx/51312562089d11b7152ec995ba228893c3546c3761dc3d17078579c27619c375) |
| 4756892 | CLOSE | [5182285b…](https://testnet.zecblock.com/tx/5182285b419df2b9adf7c4d9f232f3b67bc30396f86b7ae9c7bc4ad7c0824887) |
| 4756900 | 7 × BALLOT | [e68ae3cf…](https://testnet.zecblock.com/tx/e68ae3cfbe0fa0e674cb91f540e49a00984cfa1d0467ef23b1137d6f4e1a65d2) |
| 4756901 | BALLOT (the browser judge) | [de67a83e…](https://testnet.zecblock.com/tx/de67a83edbaed26480c8d845606285012d544f5ed28e7e8e1fd5ffdd3a542d37) |
| 4756903 | FIX (appeal answered) | [453202ad…](https://testnet.zecblock.com/tx/453202ad05291736624921236d6b0440b821dd78a3d145b82132cd1861d89b47) |
| 4756906 | RESULT | [c8bc619d…](https://testnet.zecblock.com/tx/c8bc619dea4d57708e941b17537be23a3d26116006fa7e80ad54aa831b15dffa) |

## The earlier example olympiad, 18 December 2026 (v1)

Contest `b7915bc6c054cb80`: 6 invented works, a registry of 30 simulated judges, one appeal. Draw block 4756493,
`00000d4a985c8c97b54daa1174aaecc7a06ae487b628a3c693acefab6c453772`. Data: [examples/testnet-olympiad-v1.json](examples/testnet-olympiad-v1.json).

| Block | Records | Transaction |
| --- | --- | --- |
| 4756483 | 1 RULES, 1 TASK | `fa9a8a418d3a37cfaaabac98f6a96037b3cf2dd8025d0aa736dbcca3682736d9` |
| 4756489 | 6 ENTRY | `477f4dc2ee6c1d258ae08110496428a3896cfcdcd55cc2d94fba6d4b300767ea` |
| 4756491 | 1 CLOSE | `d6f88fe3655651b8bb68e7e6d76f981e1a648c31834e78a94470b05220b6b774` |
| 4756498 | 8 BALLOT | `5ff08ba11d1f60d3d6355a4ec915353b005274bd2e6a5424521e52584e07c1b9` |
| 4756504 | 1 FIX | `23c60abdd67f82f4d34cece9401c940893ff75c5666c807d036e022b9fb820b0` |
| 4756508 | 1 RESULT | `f6d1c6e4a58479fa5f8e85b8e534edc7a2a5d41a8ed225a39efc9f239b1e27a6` |

`deploy/check.sh` created a new wallet from the viewing key below and saw exactly these 19 records. All 9 checks passed, and a
receipt was found in the result, in 64 seconds. With one ballot counted twice in the file, the check failed. Node.js ran on
Windows and zecd in WSL during this check.

Anyone can read the records with this key (birthday 4756378):

```
uviewtest1cex7jpe8rjpfydwqhdgr5cu63uktk8sejfmkv8njqhst5vxtjyrd5uveum0f9elrztgalelqsd7laucm6c59prfxq092makalyyg5sw3awf8cm4teqlxayqw6cgs8esf3vhqmsxf2gmt47d5vl93x07h953whzgqv7hlwtzfv6qu24phke26exzext6sw9g07jjp4crrvj235gyj9xwp7kgzhvvkxpeeqgz7carxrweuf9h3aphh7sr8yz6xqlp3t2f2hlhdhrkearvjg4et6s6fttl8pkehjehyrh3scqak5ymkfysefedjqskd298r6k8j9fe76gtlp62uz5l4c2p827vdt05egs52dz682muf2f4lpywnus33xwrwjqguph2sxxfanefxwvwmfv802efp9vtumfg847ujwa3q59z30hkra540wlkn3sp684vrg8wa5wepnsn3qq2tdky60fe423drme64mmzhpu9pvnfugg2vtu2hjzus
```

## A contest run by hand, 18 December 2026

Contest `c4a1a94859ad5948`. Two works were handed in on the website, the organiser used the command line (since removed) to close and
`-- finish`, and one participant appealed from the page of their work. Draw block 4756500. All 9 checks of `deploy/check.sh`
passed on these 13 records.

| Block | Records | Transaction |
| --- | --- | --- |
| 4756483 | 1 RULES, 1 TASK | `fe6a0323bfee6dc60e8165c49e10d533d95d3d59243545573dd8529d78ad40e2` |
| 4756493 | 1 ENTRY | `e5f934917572e76eb7645400882c2f3593777a2653ab54bd73c0fbd9d6fb0f84` |
| 4756494 | 1 ENTRY | `d1bc5ec9eac25635ebf61f3d414844414fd8a6e4c995cb836608668088101444` |
| 4756498 | 1 CLOSE | `7adf93a4542997fba7b74df4b4d21b7b64961cea584c28e94d9325c0aecc7a07` |
| 4756506 | 6 BALLOT | `39d24bd07bb97d2c8e5b65eb554c451ff2a6404f0251cd2722956b8d8e8fe81c` |
| 4756509 | 1 FIX | `d8d1dcc896e7debab2e23a2e56f6cc89558d0286aee0ed9e4b03d03a74bdb10c` |
| 4756513 | 1 RESULT | `00cab57ca0a57ce26a8a736bb4fd6e0cc9cc476a8179a602f300d749ed9c68f8` |

# Earlier runs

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
viewing key and never contacted the SealScore server: all 9 checks passed. The same data with one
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
