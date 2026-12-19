# SealScore: submission package

Everything needed for the Zcash Build Weekend Kazakhstan 2026 form at https://buildz.cash/submit.

| Field | Value |
| --- | --- |
| Project | SealScore: olympiad results anyone can check |
| Category | III. Records & Verification |
| GitHub repository | https://github.com/mansurkenma54/sealscore |
| Commit | the full hash of the final commit on `main` (`git rev-parse HEAD`) |
| Demo video | [docs/sealscore-demo.mp4](sealscore-demo.mp4), 2:44, 14 MB, English narration, music and sound generated in code, and [subtitles](sealscore-demo.srt) |
| Telegram demo post | posted in https://t.me/zcashkz/595, link to that message |
| Live Zcash testnet | https://168-107-88-143.sslip.io |
| Instant sandbox | https://sealscore.vercel.app |
| Promo image | [docs/sealscore-poster.png](sealscore-poster.png) |

## Text for the Telegram post

> **SealScore: olympiad results anyone can check**
>
> I raised one judge's score by two points. The verifier caught it at once: 8 of 10 checks failed and it named what changed.
>
> SealScore seals every stage of an olympiad (rules and task, works, the jury draw from an unpredictable block, signed judge scores, appeals, the result) as a shielded Zcash memo. While it runs nobody can read them. At the end the olympiad publishes its viewing key, and anyone can recompute all ten checks: in the browser, or with `deploy/check.sh` and their own viewing-only wallet.
>
> Real run on testnet: 22 records, 8 transactions, blocks 4,761,390 – 4,761,412.
>
> Live: https://168-107-88-143.sslip.io
> GitHub: https://github.com/mansurkenma54/sealscore
> Category III: Records & Verification

## What a judge can verify in a minute

1. Open the live site, press **Verify original**, then **Verify changed copy**.
2. Open **verified results**, press **Raise one score**, then **Back to the original**.
3. Run `bash deploy/check.sh examples/testnet-olympiad.json` on a machine with zecd ([PROOF.md](../PROOF.md)).
