# SealScore: submission package

Everything for Zcash Build Weekend Kazakhstan 2026. Deadline: **Sunday 20 December, 23:59 (UTC+5)**.

## Links

| What | Link |
| --- | --- |
| Live Zcash testnet | https://168-107-88-143.sslip.io |
| Verified results of the testnet olympiad | https://168-107-88-143.sslip.io/#/example |
| Instant sandbox | https://sealscore.vercel.app |
| GitHub repository | https://github.com/mansurkenma54/sealscore |
| Real transactions and independent check | [PROOF.md](../PROOF.md) |
| Demo video | [sealscore-demo.mp4](sealscore-demo.mp4), 2:44, 1080p, 13.6 MB, [subtitles](sealscore-demo.srt) |
| Poster | [sealscore-poster.png](sealscore-poster.png), 1920 × 1080 |
| Screenshots | [screens/](screens) |

## Step 1. Post the demo in Telegram

Topic **Submit your project**: https://t.me/zcashkz/595

1. Attach `docs/sealscore-demo.mp4` as a video (under 15 MB, so Telegram accepts it).
2. Paste the text below as the caption.
3. Send, then right-click the message → **Copy Message Link**. The form needs this link.

The poster can go in the same topic as a second message, or stay in the README.

### Post text

```text
SealScore — olympiad results anyone can check
Category III: Records & Verification

I raised one judge's score by two points. The verifier caught it at once: 2 of 10 checks failed, and it named what changed.

SealScore seals every stage of an olympiad as a shielded Zcash memo: rules and task, works, the jury draw from a block nobody could predict, signed judge scores, appeals and the result. Nobody can read them while it runs. At the end the olympiad publishes its viewing key, and anyone can recompute all ten checks — in the browser, or with deploy/check.sh and their own viewing-only wallet.

Real run on Zcash testnet: 22 records, 8 transactions, blocks 4,761,390 – 4,761,412.

Live: https://168-107-88-143.sslip.io
GitHub: https://github.com/mansurkenma54/sealscore
```

## Step 2. Fill in the form

https://buildz.cash/submit

| Field | What to enter |
| --- | --- |
| Project demo | The Telegram message link from step 1 |
| Your name, email, phone | Your own details, the email you registered on Luma with |
| University or organization | Your own |
| Add teammates | Your teammate's Luma email |
| Project category | **Records & Verification** |
| Project challenge | **None selected** (no challenge fits this project) |
| Project GitHub | `https://github.com/mansurkenma54/sealscore` |
| The exact Git commit | the full 40-character hash of the final commit (`git rev-parse HEAD`); pick it from the list or enter it by hand |

Press **Submit project** once per team.

## What a judge can verify in a minute

1. Open the live site, press **Verify original**, then **Verify changed copy**.
2. Open **Open verified results**, press **Raise one score**, then **Back to the original**.
3. On a machine with zecd: `bash deploy/check.sh examples/testnet-olympiad.json` ([PROOF.md](../PROOF.md)).
