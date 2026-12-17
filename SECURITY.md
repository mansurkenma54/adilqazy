# Security and privacy

SealScore is a testnet prototype and has had no independent review.

## What a dishonest person could try

| Attempt | What happens |
| --- | --- |
| The organiser changes a work, a name, a score, the jury or a place after it was sealed | The check fails and names the step. |
| The organiser replaces a work before closing | A second seal for the same work makes the contest invalid, and the participant's receipt says *replaced*. |
| The organiser shows a judge another file | The judge signs the hash of what they saw, and it must match the sealed work. This needs judges who run their own software; in the demo they are simulated. |
| The organiser hides a judge's scores and says they were never opened | Not prevented. The seal shows that the judge voted, and the result names them, so they can object. |
| The organiser hides a work or a correction | The published viewing key shows every record, so `deploy/check.sh` notices. The page on our site alone does not prove this, because its records come from our server. |
| The organiser chooses a convenient draw | The secret is sealed before the works, and the block comes after closing. Starting over would leave the abandoned contest's receipts with the participants. |
| A miner influences the draw | They do not know the secret, so they cannot tell which block helps them. An organiser who is also a miner could discard blocks at the cost of the reward. |
| A judge copies others' scores | They are sealed until every judge has sealed theirs. In the demo the server itself makes the scores of simulated judges. |
| A judge gives unfair scores | The median limits one judge out of three, and a score far from the others is marked. Two judges who agree are not stopped. |
| A judge refuses to open scores | After the time limit in the rules the contest goes on without them and the result names them. If a work would have too few scores, the contest waits. |
| The server loses its connection or crashes | Records wait in the database. Before sending again, the server asks the wallet what was really sent. |

## Who can see what

| | During the contest | After it |
| --- | --- | --- |
| Outsiders | Rules, task, the judges' list, and after closing the draw block. The number of works is not shown; only the limit of 300 can be noticed. | All published data: names, works' hashes, every opened score, reason and appeal. Not the files, keys or unopened scores |
| Participant | Their own work and receipt, later their own scores | Everything except others' files |
| Judge | The assigned works under codes | The same as outsiders |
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
- Files, names and hidden contest data (draw secret, scores, keys of simulated judges) are encrypted in the database with AES-256-GCM. Hashes, seals,
  file types and the signed records are not encrypted. The key is in `app.env`, so this protects a copied database, not a fully compromised server.
- A simulated contest, including the keys of its invented judges, travels in the visitor's browser. The visitor can read and
  change it, which affects only their own simulation. Contests on Zcash stay on the server and never accept such a state.
- The browser keeps the participant’s access token in the current tab. Save the private code separately to return later. Older private links still work. The server stores the token hash.
