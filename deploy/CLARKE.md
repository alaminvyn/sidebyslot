# Clarke release and reviewer handoff

## Release state

This package contains the v0.4.0 contract, generated ABI, source and production build hashes, reference fee inputs, browser screenshots, and test logs. The production build opens in local preview with signing disabled. SideBySlot has no live contract address or finalized transaction evidence yet.

Prior verification established real Clarke consensus on an existing separate contract, an explicit finalized state read, and a profile-style fee quote without simulating an LLM call. SideBySlot still needs its own live deployment, a measured execution fee record, and three finalized scenario receipts. The reference quote is a conservative starting input and is not a measurement of this contract. [Existing Clarke execution](../evidence/clarke-actual-execution.json) · [Earlier read-only preflight](../evidence/clarke-preflight.json)

## Network and signer

- Select `testnet-clarke` explicitly with the current GenLayer CLI or `testnetClarke` in GenLayerJS 2.2.1.
- Verify chain ID `4221`, genesis `0x17d89764d4f4f963158fc4c5e8f2cb670c2837740b35f37081c12860c3df97e4`, and Clarke AddressManager `0xA79dA7c238905fD0F10298cD579B0733ad1B1d0E`. Bradbury shares the chain ID.
- The application uses the SDK’s Clarke node endpoint, `https://rpc.clarke.genlayer.com`, for GenLayer reads and fee quotes. The browser wallet uses `https://rpc.testnet-chain.genlayer.com` to send EVM transactions.
- Use a funded test wallet and [official testnet faucet](https://testnet-faucet.genlayer.foundation/). Keep the private key in the wallet or the CLI keystore. The contract constructor accepts one reviewer address string or an empty string. The deployer is the organizer.

## After explicit owner approval

The local owner console is available at `/deploy/owner.html` when running the Vite development server on localhost. It connects to the injected wallet, verifies the exact release fingerprint and prepares a single quoted deployment. The production site serves neither this console nor its deployment controls.

1. Run `genlayer network set testnet-clarke` and `genlayer network info`. Verify the release source against `deploy/release-manifest.json`. Use a current Clarke-aware CLI and an approved deterministic deployment quote. A quote must have both `distribution` and `feeValue`. Recheck the network and amount in the signing UI.
2. Deploy the exact source with `genlayer deploy --contract contracts/sidebyslot.py --args <reviewer-wallet> --fees '<reviewed-deploy-fees-json>'`. Record both identifiers as soon as available. Require the deployment’s protocol receipt to be `Finalized` and `FinishedWithReturn`. Match the exact bytes returned by `gen_getContractCode` and verify that a finalized `snapshot` has the three open second seats.
3. Configure the finalized contract address locally with `VITE_SIDEBYSLOT_CONTRACT`. Set `VITE_SIDEBYSLOT_WRITES=true` only when the owner authorizes live wallet actions, then rebuild. The frontend verifies the chain, AddressManager, deployed source, closed-seat state and reviewer permission before preparing a quote. It displays the signer, recipient and GEN quote before asking the wallet to sign. The `request` method sends no value apart from protocol fees and uses no cross-contract messages.
4. Start with the positive example from the authorized reviewer wallet. Check final success and the finalized booking before attempting the other two. Record actual consumed time units from the receipt and recalibrate the reference inputs for the remaining scenarios if needed. Keep per-transaction allowances and fee ceilings within owner-approved limits. A wallet request times out independently of consensus. Inspect its EVM hash or protocol ID before signing another transaction.
5. Run the conflict and clarification examples. The remaining scenarios can be queued once the positive result is verified. If a decided transaction stalls after its appeal window, check that its current lifecycle offers `Finalize`. Only with approval for that action, use `genlayer finalize <protocol-id>` and verify the resulting stored status.
6. After owner approval to publish, build against the confirmed contract and host the static `dist` output on a free public host such as GitHub Pages. Use the source and matching frontend build from the same release. The local preview build can always be served without a wallet.

## Reviewer walkthrough

- Open the app and verify the mode at the top. Use local preview to explore the three examples without a wallet. The preview labels each decision as illustrative.
- On a configured live build, anyone can retrieve a finalized decision by its request ID. A wallet authorized by the organizer can also prepare and sign a fresh request on an open slot. Selecting an example does not sign a transaction.
- Select the slot, inspect the incumbent booking and the prefilled activity, connect the reviewer wallet, then select **Prepare wallet request**. Choose **Review wallet transaction**, check the protocol deposit and the EVM gas ceiling, then choose **Open wallet confirmation**. Confirm the transaction in your wallet. Use **Refresh transaction** to follow consensus. Refreshing never submits a new request.
- If the wallet submitted a transaction and the app has no protocol ID, use the saved EVM hash or enter the hash from wallet activity in the recovery control. Pay attention to the account and Clarke network. Require **Finalized · verified** for a confirmed live result.

## Independent release evidence

For each scenario record the exact source hash, contract address, signer, request ID, submitted activity, wallet EVM hash, protocol ID, verdict, and resulting capacity. Verify the `CreatedTransaction` event from Clarke’s ConsensusMain against the envelope, then query the protocol receipt and confirm the recipient, origin, exact call data, final status and execution result. Read `request_result(request_id)` and `snapshot()` with `gen_call` and explicit `status: "finalized"`. The request record must match the signer, slot and text, and the positive booking ID must appear on that slot. Conflict and clarification records must have an empty booking field.

An EVM transaction link demonstrates chain admission. The protocol receipt and finalized contract reads prove the application outcome. No live figures, hashes or screenshots should be substituted with local fixtures.

[GenLayer networks](https://docs.genlayer.com/developers/networks) · [Fee profiles](https://docs.genlayer.com/developers/decentralized-applications/fee-profiling-and-estimation) · [Transaction finality](https://docs.genlayer.com/understand-genlayer-protocol/core-concepts/optimistic-democracy/finality)
