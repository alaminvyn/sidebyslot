import { createClient } from 'genlayer-js';
import { testnetClarke } from 'genlayer-js/chains';
import { formatEther, isAddress, sha256, stringToHex, type Address, type Hex } from 'viem';
import source from '../contracts/sidebyslot.py?raw';
import profile from './fee-inputs.bootstrap.json';
import { consensus, mapEnvelope, RPC, verifyClarke, verifyDeployment } from '../src/clarke';
import { browserWallet, CHAIN_HEX, connectClarke, isHash, sameAddress, userRejected, verifyWallet, type WalletProvider } from '../src/wallet';
import '../src/style.css';
import './owner.css';

const button = (id: string) => document.getElementById(id) as HTMLButtonElement;
const show = (id: string, text: string) => { document.getElementById(id)!.textContent = text; };
const stateKey = 'sidebyslot:clarke:owner-deployment:609200c';
const MAX_GAS = 100000000000000000n;
const client = createClient({ chain: testnetClarke, endpoint: RPC });
type Estimate = Awaited<ReturnType<typeof client.estimateTransactionFees>>;
type Envelope = { from: Address; to: Address; chainId: Hex; gas: Hex; gasPrice: Hex; value: Hex; data: Hex };
type Log = { account: Address; evmHash?: Hex; txId?: Hex };
type Result = { id: Hex; txOrigin: Address; recipient: Address; status: number; statusName: string; result: number; txExecutionResult: number; txExecutionResultName: string };

let wallet: WalletProvider;
let account: Address;
let estimate: Estimate;
let validUntil = 0;
let prepared: { call: Envelope; resolve: (hash: Hex) => void; reject: (error: Error) => void } | undefined;
let log: Log | undefined = JSON.parse(localStorage.getItem(stateKey) || 'null') ?? undefined;

function save(next: Log) {
  localStorage.setItem(stateKey, JSON.stringify(next));
  log = next;
  button('quote').hidden = true;
  button('review').hidden = true;
  button('send').hidden = true;
  button('refresh').hidden = false;
}

async function action(task: () => Promise<void>) {
  try { await task(); }
  catch (error) { show('result', error instanceof Error ? error.message : String(error)); }
}

const digest = sha256(stringToHex(source)).slice(2);
show('source', `Contract SHA-256 ${digest}`);

if (!['localhost', '127.0.0.1'].includes(window.location.hostname) || digest !== profile.sourceSha256) {
  button('quote').disabled = true;
  throw new Error('Owner console requires localhost and the verified contract source.');
}

button('quote').onclick = () => void action(async () => {
  if (log) throw new Error('A deployment attempt is already recorded.');
  button('quote').disabled = true;
  try {
    wallet = browserWallet();
    account = await connectClarke(wallet);
    await verifyClarke();
    const p = profile.deployment;
    estimate = await client.estimateTransactionFees({
      leaderTimeunitsAllocation: BigInt(p.leaderTimeunitsAllocation),
      validatorTimeunitsAllocation: BigInt(p.validatorTimeunitsAllocation),
      executionBudgetPerRound: BigInt(p.executionBudgetPerRound), totalMessageFees: 0n,
      rotations: p.rotations.map(BigInt), appealRounds: BigInt(p.appealRounds),
    });
    if (!estimate.policy.enabled || estimate.feeValue <= 0n || estimate.feeValue > BigInt(p.maxFeeWei)) {
      throw new Error('The protocol quote is outside the configured fee ceiling.');
    }
    validUntil = Date.now() + 120000;
    show('details', `Network: Clarke · 4221\nOrganizer: ${account}\nConsensus contract: ${consensus}\nProtocol fee deposit: ${formatEther(estimate.feeValue)} GEN\nNo extra reviewer configured.\nPrepare to see the EVM gas ceiling.`);
    button('review').hidden = false;
  } finally { button('quote').disabled = false; }
});

button('review').onclick = () => void action(async () => {
  if (log || prepared || !estimate || Date.now() > validUntil) throw new Error('Prepare a new quote before continuing.');
  await verifyWallet(wallet, account);
  button('review').disabled = true;
  button('quote').disabled = true;
  const capture: WalletProvider = { async request(args) {
    if (args.method !== 'eth_sendTransaction') {
      if (!['eth_chainId', 'eth_accounts'].includes(args.method)) {
        throw new Error(`Unexpected injected-wallet request: ${args.method}`);
      }
      return wallet.request(args);
    }
    if (prepared) throw new Error('A single prepared envelope is allowed.');
    const [call] = args.params as [Envelope];
    if (!sameAddress(call.from, account) || !sameAddress(call.to, consensus) ||
        call.chainId !== CHAIN_HEX || BigInt(call.value) !== estimate.feeValue ||
        !call.gas || !call.gasPrice) throw new Error('The prepared deployment envelope could not be verified.');
    const gasCeiling = BigInt(call.gas) * BigInt(call.gasPrice);
    if (gasCeiling > MAX_GAS) throw new Error('The EVM gas estimate is outside the configured fee ceiling.');
    show('details', `Network: Clarke · 4221\nOrganizer: ${account}\nDestination: ${consensus}\nProtocol fee deposit: ${formatEther(estimate.feeValue)} GEN\nEVM gas ceiling for this envelope: ${formatEther(gasCeiling)} GEN\nMaximum for this envelope: ${formatEther(estimate.feeValue + gasCeiling)} GEN\nThe wallet shows the final terms for owner confirmation.`);
    button('send').hidden = false;
    return new Promise<Hex>((resolve, reject) => { prepared = { call, resolve, reject }; });
  } };
  const sender = createClient({ chain: testnetClarke, endpoint: RPC, account,
    provider: capture as NonNullable<NonNullable<Parameters<typeof createClient>[0]>['provider']> });
  try {
    const txId = await sender.deployContract({ code: source, args: [''], leaderOnly: false,
      consensusMaxRotations: Number(estimate.distribution.rotations[0]),
      fees: { distribution: estimate.distribution, feeValue: estimate.feeValue } });
    if (log && isHash(txId)) save({ ...(log as Log), txId });
    await refresh();
  } finally {
    button('quote').disabled = false;
    button('review').disabled = false;
    button('send').hidden = true;
  }
});

button('send').onclick = () => void action(async () => {
  if (!prepared || log) throw new Error('There is no unsent deployment envelope.');
  const outgoing = prepared;
  prepared = undefined;
  button('send').hidden = true;
  if (Date.now() > validUntil) { outgoing.reject(new Error('Quote expired. Get a fresh quote.')); return; }
  try {
    await verifyWallet(wallet, account);
    save({ account });
    const hash = await wallet.request({ method: 'eth_sendTransaction', params: [outgoing.call] });
    if (!isHash(hash)) throw new Error('Wallet hash unavailable. Check wallet activity before taking any further action.');
    save({ account, evmHash: hash });
    show('result', `Wallet submitted ${hash}. Waiting for Clarke.`);
    outgoing.resolve(hash);
  } catch (error) {
    if (userRejected(error)) {
      localStorage.removeItem(stateKey);
      log = undefined;
      button('quote').hidden = false;
      button('refresh').hidden = true;
    }
    outgoing.reject(error instanceof Error ? error : new Error(String(error)));
    throw error;
  }
});

async function refresh() {
  if (!log) return;
  if (!log.evmHash) {
    show('result', 'Wallet submission is unresolved. Check the wallet activity and share the existing transaction hash. Do not submit again.');
    return;
  }
  const envelope = await client.transport.request({ method: 'eth_getTransactionReceipt', params: [log.evmHash] }) as Parameters<typeof mapEnvelope>[0] | null;
  if (!envelope) { show('result', `Wallet transaction pending: ${log.evmHash}`); return; }
  const txId = mapEnvelope(envelope);
  if (log.txId && log.txId.toLowerCase() !== txId.toLowerCase()) throw new Error('Protocol ID does not match the wallet envelope.');
  save({ ...log, txId });
  const rec = await client.transport.request({ method: 'gen_getTransactionReceipt', params: [{ txId }] }) as Result;
  if (rec.id?.toLowerCase() !== txId.toLowerCase() || !sameAddress(rec.txOrigin, log.account)) throw new Error('Receipt does not match the recorded deployment.');
  const ids = `EVM: ${log.evmHash}\nProtocol: ${txId}`;
  show('details', ids);
  show('result', `${rec.statusName} · ${rec.txExecutionResultName}`);
  if (rec.status !== 7 || rec.txExecutionResult !== 1 || rec.result !== 1) return;
  if (!isAddress(rec.recipient, { strict: false })) throw new Error('Clarke returned an invalid contract address.');
  await verifyDeployment(rec.recipient);
  show('details', `${ids}\nContract: ${rec.recipient}`);
  show('result', 'Finalized deployment verified against the contract source and initial room state. Share the EVM hash, protocol ID, and contract address in the chat.');
}

button('refresh').onclick = () => void action(refresh);
if (log) { save(log); void action(refresh); }
