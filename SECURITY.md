# Security and privacy

AdilQazy is a testnet prototype and has had no independent review.

## What a dishonest person could try

| Attempt | What happens |
| --- | --- |
| The organiser changes a work, a name, a score, the jury or a place after the fact | The check fails and names the step. |
| The organiser hides a work or a correction | The published viewing key shows every record, so it is noticed. |
| The organiser chooses a convenient draw | The secret is sealed before the works, and the block comes after closing. Starting over would leave the abandoned contest's receipts with the participants. |
| A miner influences the draw | They do not know the secret, so they cannot tell which block helps them. An organiser who is also a miner could discard blocks at the cost of the reward. |
| A judge copies others' scores | They are sealed until every judge has sealed theirs. |
| A judge gives unfair scores | The median limits one judge out of three, and a score far from the others is marked. Two judges who agree are not stopped. |
| A judge refuses to open scores | After the time limit the contest goes on without them, and this is announced. |
| The server loses its connection or crashes | Records wait in the database. Before sending again, the server asks the wallet what was really sent. |

## Who can see what

| | During the contest | After it |
| --- | --- | --- |
| Outsiders | Rules and task. Not the number of works. | Everything except the files |
| Participant | Their own work and receipt, later their own scores | Everything except others' files |
| Judge | The assigned works under codes | The same as outsiders |
| Server | Everything except scores that a real judge has not opened yet | Everything |

Anyone who knows a work's 256-bit seal can ask whether it is in Zcash. The answer contains no name.

Names are published at the end. With real people, especially children, the organiser needs their consent
and may publish a code instead of a name.

## Secrets

- Spending keys are only in the spend wallet. The wallet that reads records holds viewing keys.
- Wallet daemons and the site listen on 127.0.0.1. Only Caddy is open to the internet.
- Works, names and hidden contest data are encrypted in the database with AES-256-GCM. The key is in
  `app.env`, so this protects a copied database, not a fully compromised server.
- The participant's access token is kept only in their link. The server stores its hash.
