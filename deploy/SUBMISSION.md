# SideBySlot · Builder Projects submission draft

- **Title** · SideBySlot
- **Suggested track** · Builder Program → Projects
- **Network** · GenLayer Testnet Clarke, chain ID `4221`
- **Intelligent Contract** · `0x1119cd591f80ed4c073ed4faf8059e3d294c7784`
- **Suggested tags** · Booking, coordination, semantic consensus

## Short description

SideBySlot helps libraries and community rooms decide whether a second group can share an existing quiet-use booking. GenLayer validators independently interpret both activity descriptions under a fixed room policy. A compatible decision assigns the second seat. Conflict or insufficient detail leaves it open.

## What makes GenLayer necessary

A room label or calendar overlap cannot tell whether two activities can coexist. SideBySlot asks GenVM validators to interpret the same submitted text independently and compare the verdict and reason under a custom Equivalence Principle. The contract enforces reviewer authorization, request replay protection, and one extra seat per slot with deterministic checks. The contract uses no web retrieval and holds no booking funds.

## How to try it as a reviewer

1. Open the hosted app and locate **Find a finalized decision**. Public readback works without connecting a wallet.
2. Use the request IDs in the [GitHub evidence guide](./LIVE-EVIDENCE.md) to inspect all three decisions. Only silent laptop work was assigned a seat. The audible workshop and underspecified workshop both left their slots open.
3. Follow each EVM submission link and, for independent readback, run the read-only verifier with the public transaction hash and deployed contract address.

## Links

- [Live application](https://sidebyslot.vercel.app/)
- [Portal logo PNG](assets/sidebyslot-logo-512.png)
- [GitHub Pages fallback](https://alaminvyn.github.io/sidebyslot/)
- [Source repository](https://github.com/alaminvyn/sidebyslot)
- [Contract in the chain explorer](https://scan.testnet-chain.genlayer.com/address/0x1119cd591f80ed4c073ed4faf8059e3d294c7784)
- [Finalized transaction evidence and request IDs](./LIVE-EVIDENCE.md)
- [Machine-readable final audit](../evidence/final-audit.json)

**Readiness:** A hosted working MVP with three independently verifiable outcomes on persistent public testnet, including one state change and two non-booking outcomes. Project tier and points remain subject to steward review. The demo uses fictional activities and a quiet-use rule, with no claim about real-life room conditions.
