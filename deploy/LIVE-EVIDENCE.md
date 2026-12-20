# Verified Clarke evidence

The public deployment and all three booking requests returned `Finalized` and `FinishedWithReturn`. The source fingerprint matched the deployed contract in all four checks.

- Network: GenLayer Testnet Clarke, chain ID `4221`.
- Contract: `0x1119cd591f80ed4c073ed4faf8059e3d294c7784`.
- Contract source SHA-256: `609200c2678fe63f7aed10a6899c22d38f9f002dc7d4490c80f1a338ea58daf5`.
- [Vercel production app](https://sidebyslot.vercel.app/) · [GitHub Pages fallback](https://alaminvyn.github.io/sidebyslot/) · [Vercel build manifest](../evidence/vercel-build-manifest.json) · [Fallback build manifest](../evidence/hosted-build-manifest.json) · [Final audit](../evidence/final-audit.json)

| Case | Finalized decision | State after execution | Evidence |
| --- | --- | --- | --- |
| Deploy verified source | Deployment | All second seats open | [Chain submission](https://scan.testnet-chain.genlayer.com/tx/0x507449412d87e4ddeebdeeefda382d499210c2f741a3b3c7a35de95f3669403a) · [Protocol receipt and state](../evidence/live-deployment.json) |
| 09:00–10:00 · Silent laptop work | `ALLOW` | Morning second seat assigned | [Chain submission](https://scan.testnet-chain.genlayer.com/tx/0xb808eec93d42a42c2f8f02b820756465e5fed628d74c9cb0f5dd493cf1015942) · [Protocol receipt and state](../evidence/live-morning.json) |
| 11:30–12:30 · Pronunciation practice | `CONFLICT` | Midday second seat remains open | [Chain submission](https://scan.testnet-chain.genlayer.com/tx/0x7fe98a06f7e517019e6b0b039ecedf65283184074e1b967c3b7fcd605c5a2119) · [Protocol receipt and state](../evidence/live-midday.json) |
| 14:00–15:00 · Workshop format TBD | `NEEDS_CLARIFICATION` | Afternoon second seat remains open | [Chain submission](https://scan.testnet-chain.genlayer.com/tx/0x54cb9859910aabdfe94fecc3a2a7363cd5d1539c8a6faf813820b1ef1f5eac1b) · [Protocol receipt and state](../evidence/live-afternoon.json) |

## Review in the hosted app

Open **Find a finalized decision** and paste a request ID. The app reads finalized state without a wallet.

- 09:00–10:00 · Silent laptop work · `f6dbf59ccaa56d044c3e7bb72a136b96c277d52b2ce9dd1376a4c3645111faeb3141bd20`
- 11:30–12:30 · Pronunciation practice · `f6dbf59ccaa56d044c3e7bb72a136b96c277d52be363349830dbf95821dfb71d5b8faf57`
- 14:00–15:00 · Workshop format TBD · `f6dbf59ccaa56d044c3e7bb72a136b96c277d52bd5282bf067fc7eb470e0c7e2183df608`

## Reproduce the checks

From the repository, run `npm ci`, then `node deploy/verify-live.mjs <deployment|morning|midday|afternoon> <EVM hash> [contract address for a booking]`. Use the hashes above or in the audit JSON. The verifier checks the Clarke event, the finalized protocol receipt, the exact contract source, and the decision and assigned seat. It performs read-only RPC calls.

In the final state, only the morning reservation holds a second booking. Both other slots retain their empty booking field, and the morning booking ID is unchanged. The app evaluates submitted descriptions under the room policy. It cannot independently observe what happens in the room.
