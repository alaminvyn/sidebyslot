# SideBySlot

SideBySlot helps a library or community room decide whether a second group can share an existing quiet-use booking. The demo has one fictional room and three fixed slots. Each slot can hold one additional booking.

## Live on GenLayer Clarke

[Open SideBySlot](https://sidebyslot.vercel.app/) · [GitHub Pages fallback](https://alaminvyn.github.io/sidebyslot/) · [Verify the three finalized outcomes](deploy/LIVE-EVIDENCE.md)

Contract `0x1119cd591f80ed4c073ed4faf8059e3d294c7784` is deployed on Clarke (chain ID `4221`). Silent laptop work received `ALLOW` and booked the morning seat. The pronunciation workshop received `CONFLICT` and the underspecified workshop received `NEEDS_CLARIFICATION`. Both other seats remained open. Use the request IDs in the evidence guide to inspect finalized decisions without connecting a wallet.

## Run locally

```sh
npm ci
npm run dev
```

In the local preview, choose a room slot and select **Preview scenario**. These three outcomes are illustrative. The preview does not call a model, submit a transaction, or update chain state.

| Slot | Existing booking | Second activity | Expected decision |
| --- | --- | --- | --- |
| 09:00–10:00 | Exam preparation | Silent laptop work with headphones | `ALLOW`, second booking assigned |
| 11:30–12:30 | Silent reading club | Pronunciation workshop with spoken repetition | `CONFLICT`, second booking left open |
| 14:00–15:00 | Independent study | Workshop with an unspecified format | `NEEDS_CLARIFICATION`, second booking left open |

The deployed contract reads only submitted public text and its fixed quiet-use policy. The leader proposes a normalized verdict and reason. Each validator makes an independent GenVM model call and verifies the same consequential tuple. Literal evidence excerpts are checked separately in each execution and may differ. The contract writes a receipt only after the nondeterministic block returns. Deterministic code assigns the second seat only for `ALLOW`.

The deployer is the organizer. It can authorize or revoke reviewers. The constructor can preauthorize one reviewer without a later setup transaction. Request IDs bind the sender address to a random nonce. Consumed IDs and repeat activity text from the same reviewer and slot are rejected. Accepted bookings cannot be displaced. The prompt separates the rule from untrusted data and checks constrained outputs and literal source excerpts. Model judgments remain fallible, and the demo does not verify whether groups follow their submitted plans. Use fictional descriptions because transaction input and decision records are public.

## Run verification

```sh
python3.12 -m venv .venv
. .venv/bin/activate
pip install --pre -r requirements-dev.txt
genvm-lint check contracts/sidebyslot.py
python -m pytest tests/direct -q
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

Direct Mode checks storage transitions and replays the independent validator with model mocks. The frontend tests use a mocked wallet and RPC, including receipt-to-booking verification. The browser suite serves the compiled preview and blocks requests outside its localhost server. None of these tests is a substitute for the owner-approved Clarke consensus smoke test.

See [Clarke handoff](deploy/CLARKE.md) for the release gates, reviewer instructions, and evidence checklist.
