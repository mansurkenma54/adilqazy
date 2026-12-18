# SealScore design review

## Current responsive workspace (19 December 2026)

The final design uses a light navigation rail on desktop, a compact mobile menu, local Inter typography,
blue primary actions and separate green/red verification states. Real evidence, actions and the current stage
are visible without navigating through promotional screens.

| Current screen | Preview |
| --- | --- |
| Live testnet homepage | [Desktop](new-home.jpg) |
| Create olympiad | [Desktop](new-create-1265.jpg) |
| Organizer workspace | [Desktop](new-manage.jpg) · [Mobile](new-manage-mobile.jpg) |
| File and receipt verification | [Desktop](new-check.jpg) |
| Published results | [Desktop](new-results.jpg) |

Reference patterns were studied from the [Colosseum World’s Fair Zcash winners](https://blog.colosseum.com/announcing-the-winners-of-crypto-worlds-fair/),
including [Gleyo](https://gleyo.app/), [ZOL.cash](https://zol.cash/), [Sotto](https://colosseum.com/arena/projects/sotto-2)
and [ZEC-OS](https://zec-os.com/). The workspace prioritizes immediate actions, visible network evidence and
role-based navigation. The visual system is specific to SealScore.

## Earlier design studies

[Chosen mark and rationale](../logo/README.md) · [Three logo studies](../logo/compare.png) · [Link preview](../../apps/web/og.png)

The first screen pairs an exam sheet with the top three results. Visitors can raise one score on a copy, see which check failed and undo the change. The same browser verifier runs on the full results page.

## English screenshots

Captured in headless Chromium at 1440 × 900 and 375 × 812. The images include the full scrollable page. Each trial runs independently, so the draw and work codes may differ.

| Screen | Desktop | Phone |
| --- | --- | --- |
| Home | [1440 px](home-1440.png) | [375 px](home-375.png) |
| Home after raising a score | [1440 px](raised-1440.png) | [375 px](raised-375.png) |
| Published results | [1440 px](results-1440.png) | [375 px](results-375.png) |
| Failed verification | [1440 px](cheating-1440.png) | [375 px](cheating-375.png) |
| Trial roles | [1440 px](try-1440.png) | [375 px](try-375.png) |
| Participant’s solution | [1440 px](solution-1440.png) | [375 px](solution-375.png) |
| Sealed work | [1440 px](sealed-1440.png) | [375 px](sealed-375.png) |
| Jury draw and judging desk | [1440 px](judge-1440.png) | [375 px](judge-375.png) |
| Sealed ballot | [1440 px](opening-1440.png) | [375 px](opening-375.png) |
| Appeal | [1440 px](appeal-1440.png) | [375 px](appeal-375.png) |
| Appeal decision | [1440 px](answer-1440.png) | [375 px](answer-375.png) |
| Trial verdict | [1440 px](trial-results-1440.png) | [375 px](trial-results-375.png) |
| Submit a work | [1440 px](submit-1440.png) | [375 px](submit-375.png) |
| Receipt | [1440 px](receipt-1440.png) | [375 px](receipt-375.png) |
| Compare files | [1440 px](check-1440.png) | [375 px](check-375.png) |
| Matching file | [1440 px](match-1440.png) | [375 px](match-375.png) |
| Changed file | [1440 px](different-1440.png) | [375 px](different-375.png) |

## What I checked

- Ran `npm run simulate` locally. Port 3000 was occupied, so the simulator selected 3001. I restarted the in-memory simulator between submission batches after reaching its rate limit.
- Completed the original trial in English and Russian at both capture sizes. After redesign, exercised home, results, the full trial including appeal, submission, receipt and file comparison at 320, 375, 768 and 1440 px in both languages. Reviewed screenshots in both languages. I found no document overflow or visible control smaller than 44 × 44 px in the final captured states.
- Ran all eight changes on trial and published results. Each turned the verdict red and showed at least one failed check. Undo restored a passing verdict. The home score change and reset also worked.
- Uploaded a sample file, verified the carried receipt and changed one byte. Downloaded the JSON receipt and checked it in a fresh tab. Reopened the receipt with a private code and confirmed the resulting URL ended in `#/work`.
- Used browser response overrides for missing results, a missing record, an unavailable Zcash node and an unreachable server. Tested retry, Enter and Escape in the mobile header, language switching, file input focus and Tab navigation.
- Measured 138,826 decoded bytes for the home document and non-API resources in Chromium. The social preview is separate. Delaying the results response moved the start of “How it works” by 0 px at all eight width and language combinations.
- Checked palette contrast using relative luminance. Hint text on the page measured 5.93 to 1, successful and failed verdict text on their backgrounds measured 6.47 and 6.38 to 1, and the control border on the page measured 3.49 to 1.
- Ran `node --check` on the browser modules, `git diff --check` and `npm test`. All 86 tests passed across 14 suites.

## Limits and decisions

- The receipt lookup originally returned one record, so the page could not notice a replaced work. After this review the server was changed to return every seal of the same work, and raising a score now also changes the places in the table.
- The drawing shows the number of seats filled. The desk exposes the jury size before publication. Identifiable positions appear in the final results. The existing 0–7 scoring scale uses a native select so all eight permitted values remain available.
- New receipt links contain no access token. The current tab remembers the private code. Older private links are accepted and the fragment is immediately cleaned. Saved receipts retain the existing protocol identifier.
- Testing used the simulator and the saved testnet contest. I did not write to Zcash, consult an independent node, test a live network outage, or check a deployed social preview. The simulator banner still uses the original name in the protected tooling.
- I did not test physical phones, other browser engines, a screen reader, OS-level file dragging or comprehension and completion times with new users. These checks do not constitute a full WCAG audit.

## Changed files

| Area | Files |
| --- | --- |
| Project text | `README.md`, `SECURITY.md`, `PROOF.md`, `PROTOCOL.md`, `LICENSE` |
| Site assets in `apps/web/` | `index.html`, `styles.css`, `icon.svg`, `og.png` |
| Browser modules in `apps/web/js/` | `home.js`, `main.js`, `pages.js`, `results.js`, `trial.js`, `scores.js`, `ui.js`, `ornament.js`, `i18n.js`, `words-contest.js` |
| Logo studies in `docs/logo/` | `marked-seal.svg`, `median.svg`, `marked-paper.svg`, `compare.png`, `README.md` |
| Review in `docs/design/` | This report and the 34 PNG files linked above |
