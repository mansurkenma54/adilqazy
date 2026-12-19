# Security and privacy

SealScore is a testnet prototype and has had no independent review.

## What a dishonest person could try

| Attempt | What happens |
| --- | --- |
| The organiser changes a work, a name, a score, the jury or a place after it was sealed | The check fails and names the step. |
| The organiser replaces a work before closing | A second seal for the same work makes the olympiad invalid, and the participant's receipt says *replaced*. |
| The organiser shows a judge another file | The judge's browser hashes the exact response it displays and signs that retained hash. A second fetch while signing is unnecessary. The verifier requires the same hash as the sealed work. |
| The organiser closes submissions or appeals early | New contests seal the submission deadline and appeal duration in the rules. The server enforces them, and the independent verifier checks the close and result block timestamps. |
| The organiser hides a judge's scores and says they were never opened | Not prevented. The seal shows that the judge voted, and the result names them, so they can object. |
| The organiser hides a work or a correction | The published viewing key shows every record, so `deploy/check.sh` notices. The page on our site alone does not prove this, because its records come from our server. |
| The organiser hides an accepted appeal | New contests commit every accepted request and verify the complete request list and answer status. Participants can save an appeal receipt. A request that never reaches the chain cannot be proven by the verifier; earlier contests did not record requests separately. |
| The server substitutes a task attachment | The browser compares the exact response bytes with the announced SHA-256 hash before offering the file. The published task commitment binds the announced hash. During the contest the announcement is served by the application. |
| The organiser chooses a convenient draw | The secret is sealed before the works, and the block comes after closing. Starting over would leave the abandoned olympiad's receipts with the participants. |
| A miner influences the draw | They do not know the secret, so they cannot tell which block helps them. An organiser who is also a miner could discard blocks at the cost of the reward. |
| A judge copies others' scores | They are sealed until every judge has sealed theirs. |
| The organiser signs scores in a judge's name | Only the judge's public key is registered. The private key is created in the judge's browser and never sent; a test checks that it never reaches the server. |
| Someone uses an invitation twice | An invitation link stops working once accepted; the judge gets a new private link. |
| A practice olympiad is passed off as a real one | `practice: true` is in the sealed rules, and every page and the check show it. |
| A judge gives unfair scores | The median limits one judge out of three, and a score far from the others is marked. Two judges who agree are not stopped. |
| A judge refuses to open scores | After the time limit in the rules the olympiad goes on without them and the result names them. If a work would have too few scores, the olympiad waits. |
| The server loses its connection or crashes | Records wait in the database. Before sending again, the server asks the wallet what was really sent. |

## Who can see what

| | During the olympiad | After it |
| --- | --- | --- |
| Outsiders | Rules, task, the judges' list, and after closing the draw block. The application hides the number of works; transaction timing and counts may still reveal metadata. | All published data: names, works' hashes, every opened score, reason and appeal. Files, signing keys and unopened scores remain private. |
| Participant | Their own work and receipt, later their own scores | Everything except others' files |
| Judge | The assigned works under codes, the task | The same as outsiders |
| Organiser | The number of works, which judges accepted and sealed; not the scores until they are opened | Everything published |
| Server | Everything except scores that a real judge has not opened yet | Everything |

Anyone who knows a work's 256-bit seal can ask whether it is in Zcash. The answer contains no name.

Names are published at the end. With real people, especially children, the organiser needs their consent
and may publish a code instead of a name.

## Secrets

- The daemon that reads records holds viewing keys only. Spending keys are in the spend wallet and in `secrets/` and
  `mailbox/` in the wallet folder, where the seed of every mailbox is kept. Only the owner can read these files. Back them up
  and keep them away from the site.
- Wallet daemons and the site listen on 127.0.0.1. `deploy/install.sh` opens only Caddy to the internet
  but does not set up a firewall.
- Files, names and hidden olympiad data (draw secret, task nonce, scores, keys of practice judges) are encrypted in the database with AES-256-GCM. Hashes, seals,
  file types and the signed records are not encrypted. The key is in `app.env`, so this protects a copied database, not a fully compromised server.
- Organiser, judge and participant each get a random private link. The server stores only the SHA-256 of the token.
  The browser remembers the links in *My workspace* (localStorage) and can save them to a backup file.
- A judge's signing key (ECDSA P-256) is stored in their browser next to the link. Lose both without the backup file
  and the judge cannot sign any more. Nobody can recover it for them, by design.
- Judges trust the web application code delivered by the server. A compromised origin can serve malicious JavaScript.
  Signing keys and self-reported names do not establish a real judge's identity or school affiliation.
- Practice judges are program judges with their own keys on the server. They exist only in practice olympiads.
- The sandbox (no Zcash, used on Vercel) carries its whole state, including practice judges' keys, in the visitor's
  browser. The visitor can read and change it, which affects only their own sandbox. Olympiads on Zcash stay on the
  server and never accept such a state.
- If `CREATE_CODE` is set, creating an olympiad needs that code, so strangers cannot spend the operator's coins.
- An operator may enable a limited number of public, explicitly marked practice olympiads with
  `PUBLIC_PRACTICE_LIMIT`. Public starts are rate-limited and consume a persistent quota. The normal organiser code still protects arbitrary contests.
