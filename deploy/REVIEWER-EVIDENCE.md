# Live evidence checklist

The public preview and local screenshots are illustrative. The live submission bundle requires a verified deployment followed by all three finalized Clarke cases.

| Case | Approval sequence | Required finalized readback |
| --- | --- | --- |
| Deployment | Owner reviews the Clarke fee and confirms once in the wallet | Contract source hash matches the release, and the three room slots are open |
| Morning | First live semantic write from the hosted site | `ALLOW`, request ID equals the second booking ID |
| Midday | Owner confirms after verified morning success | `CONFLICT`, second booking remains empty |
| Afternoon | Owner confirms after verified morning success | `NEEDS_CLARIFICATION`, second booking remains empty |

The read-only reviewer verifier takes a public EVM hash. It links the Clarke consensus event to the protocol transaction, checks finalized successful execution, then verifies the posted source and reads finalized application state.

```sh
node deploy/verify-live.mjs deployment <EVM hash>
node deploy/verify-live.mjs morning <EVM hash> <contract address>
node deploy/verify-live.mjs midday <EVM hash> <contract address>
node deploy/verify-live.mjs afternoon <EVM hash> <contract address>
```

The verifier saves `evidence/live-*.json` only after all checks pass. Pending results are reported without a verified artifact. No transaction is sent by the verifier. If execution fails, record the actual receipt and stop progression. Never use the same method call as an automatic retry.

Use the deployment and morning receipts to record actual deposited and consumed fees before changing the bootstrap inputs. Publish the verified source revision, hosted URL, contract address, request IDs, EVM hashes, protocol IDs, and independent verification counts together with the release.
