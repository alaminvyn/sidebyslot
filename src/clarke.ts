import { abi, createClient } from 'genlayer-js';
import { testnetClarke } from 'genlayer-js/chains';
import {
  decodeEventLog, decodeFunctionResult, encodeFunctionData, formatEther, hexToBytes,
  isAddress, keccak256, parseAbi, zeroAddress, type Address, type Hex,
} from 'viem';
import contractSource from '../contracts/sidebyslot.py?raw';
import fees from '../deploy/fee-inputs.reference.json';
import { decisionFromRecord, demoSlots, isRequestId, normalizeActivity, policy, type Slot, type SlotId } from './domain';
import { captureWallet, CLARKE_CHAIN, envelopeFees, isHash, sameAddress, verifyWallet, type EnvelopeFees, type WalletProvider } from './wallet';

export const RPC = 'https://rpc.clarke.genlayer.com';
const MANAGER = '0xA79dA7c238905fD0F10298cD579B0733ad1B1d0E';
const GENESIS = '0x17d89764d4f4f963158fc4c5e8f2cb670c2837740b35f37081c12860c3df97e4';
const MANAGER_ABI = parseAbi(['function addressManager() view returns (address)']);
const CREATED = parseAbi(['event CreatedTransaction(bytes32 indexed txId, uint256 txSlot)']);
export const consensus = '0xa44222E0beDaB12329557499ae6E555b1c9D02ee';
const consensusData = '0x16Ef1E1EF400A7fE0e572445974b95DA17370de9';
const readClient = () => createClient({ chain: testnetClarke, endpoint: RPC });
const config = import.meta.env.VITE_SIDEBYSLOT_CONTRACT?.trim();
export const contractAddress = config && isAddress(config, { strict: false }) && !sameAddress(config, zeroAddress) ? config as Address : null;
export const hasConfigError = Boolean(config && !contractAddress);
export const writesEnabled = Boolean(contractAddress && import.meta.env.VITE_SIDEBYSLOT_WRITES === 'true');
export const feeProfileStatus = fees.status;

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const response = await fetch(RPC, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Clarke RPC returned HTTP ${response.status}.`);
  const body = await response.json() as { result?: T; error?: { message?: string } };
  if (body.error || !('result' in body)) throw new Error(body.error?.message || 'Clarke did not return a result.');
  return body.result as T;
}

function calldata(method: string, args: string[]) {
  return abi.transactions.serialize([abi.calldata.encode(abi.calldata.makeCalldataObject(method, args, undefined)), false]);
}

function hex(value: string): Hex {
  const prefixed = value.startsWith('0x') ? value : `0x${value}`;
  if (!/^0x(?:[a-f0-9]{2})+$/i.test(prefixed)) throw new Error('Invalid GenVM calldata.');
  return prefixed as Hex;
}

async function finalizedView(address: Address, method: string, args: string[] = []) {
  const result = await rpc<{ status: { code: number }; data: string }>('gen_call', [{
    from: zeroAddress, to: address, type: 'read', data: calldata(method, args),
    status: 'finalized', transaction_hash_variant: 'latest-final',
  }]);
  if (result.status?.code !== 0) throw new Error('Clarke finalized state read failed.');
  return abi.calldata.decode(hexToBytes(hex(result.data)));
}

export async function verifyClarke() {
  if (!sameAddress(testnetClarke.consensusMainContract?.address, consensus) ||
      !sameAddress(testnetClarke.consensusDataContract?.address, consensusData)) {
    throw new Error('The GenLayer SDK is configured for an unexpected consensus deployment.');
  }
  const [chain, block, manager] = await Promise.all([
    rpc<Hex>('eth_chainId', []),
    rpc<{ hash: Hex }>('eth_getBlockByNumber', ['0x0', false]),
    rpc<Hex>('eth_call', [{ to: consensusData,
      data: encodeFunctionData({ abi: MANAGER_ABI, functionName: 'addressManager' }) }, 'latest']),
  ]);
  const actualManager = decodeFunctionResult({ abi: MANAGER_ABI, functionName: 'addressManager', data: manager });
  if (Number(chain) !== CLARKE_CHAIN || block.hash !== GENESIS || !sameAddress(actualManager, MANAGER)) {
    throw new Error('RPC did not prove the expected Clarke deployment.');
  }
}

export async function verifyDeployment(address: Address) {
  await verifyClarke();
  const code = await rpc<string>('gen_getContractCode', [{ address, status: 'finalized' }]);
  const source = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(code), (c) => c.charCodeAt(0)));
  if (source !== contractSource) throw new Error('Deployed contract source differs from this SideBySlot build.');
  return readSnapshot(address);
}

export async function readSnapshot(address: Address): Promise<Slot[]> {
  const snapshot = JSON.parse(String(await finalizedView(address, 'snapshot'))) as {
    app?: string; version?: number; policy?: string; slots?: Slot[];
  };
  if (snapshot.app !== 'SideBySlot' || snapshot.version !== 1 || snapshot.policy !== policy ||
      !Array.isArray(snapshot.slots) || snapshot.slots.length !== demoSlots.length) {
    throw new Error('Unexpected SideBySlot policy or slot set.');
  }
  const slots = snapshot.slots;
  if (demoSlots.some((slot, i) => !slots[i] || slots[i].id !== slot.id ||
      slots[i].title !== slot.title || slots[i].time !== slot.time || slots[i].incumbent !== slot.incumbent ||
      (slots[i].booking !== '' && !isRequestId(slots[i].booking)))) throw new Error('Invalid finalized slot data.');
  return slots;
}

export interface RequestDetails { id: string; slot: SlotId; activity: string; account: Address }
export interface Tracking extends RequestDetails { evmHash?: Hex; txId?: Hex; attempted: true }
const args = (request: RequestDetails) => [request.slot, request.id, request.activity];

export async function prepareRequest(address: Address, request: RequestDetails) {
  if (!isRequestId(request.id) || request.id.slice(0, 40) !== request.account.slice(2).toLowerCase()) throw new Error('Request ID is not bound to this wallet.');
  const slots = await verifyDeployment(address);
  if (slots.find((slot) => slot.id === request.slot)?.booking) throw new Error('The second seat has already been booked.');
  if (request.slot !== 'morning') {
    const morning = slots.find((slot) => slot.id === 'morning');
    if (!morning?.booking) throw new Error('Finalize and verify the compatible morning booking first.');
    const proved = decisionFromRecord(JSON.parse(String(await finalizedView(address, 'request_result', [morning.booking]))));
    if (proved.verdict !== 'ALLOW' || proved.slot !== 'morning' || proved.id !== morning.booking) {
      throw new Error('Could not verify the finalized compatible morning booking.');
    }
  }
  if (await finalizedView(address, 'can_request', [request.account]) !== true) {
    throw new Error('This wallet needs reviewer authorization from the organizer.');
  }
  if (await finalizedView(address, 'request_result', [request.id]) !== '') throw new Error('This request ID was already used.');
  const estimate = await readClient().estimateTransactionFees({
    leaderTimeunitsAllocation: BigInt(fees.leaderTimeunitsAllocation),
    validatorTimeunitsAllocation: BigInt(fees.validatorTimeunitsAllocation),
    executionBudgetPerRound: BigInt(fees.executionBudgetPerRound),
    totalMessageFees: 0n, rotations: fees.rotations.map(BigInt), appealRounds: BigInt(fees.appealRounds),
  });
  if (!estimate.policy.enabled || estimate.distribution.totalMessageFees !== 0n ||
      estimate.feeValue <= 0n || estimate.feeValue > BigInt(fees.maxFeeWei)) {
    throw new Error('Quote exceeds the fee ceiling or uses an unexpected fee policy.');
  }
  return { estimate, request: { ...request }, address, quotedAt: Date.now(), total: formatEther(estimate.feeValue) };
}

export type Quote = Awaited<ReturnType<typeof prepareRequest>>;
type SdkProvider = NonNullable<NonNullable<Parameters<typeof createClient>[0]>['provider']>;

export async function submitRequest(
  quote: Quote, provider: WalletProvider, save: (data: Tracking) => void, review: (fees: EnvelopeFees) => Promise<boolean>,
) {
  if (!writesEnabled || !contractAddress || !sameAddress(quote.address, contractAddress)) throw new Error('Live signing is disabled.');
  await verifyWallet(provider, quote.request.account);
  if (Date.now() - quote.quotedAt > 60000) throw new Error('This quote expired. Prepare a fresh quote before signing.');
  const tracked: Tracking = { ...quote.request, attempted: true };
  const persist = captureWallet(provider, () => save({ ...tracked }), (hash) => {
    tracked.evmHash = hash;
    save({ ...tracked });
  });
  const reviewProvider: WalletProvider = { async request(envelope) {
    if (envelope.method !== 'eth_sendTransaction') return provider.request(envelope);
    const fees = envelopeFees(envelope.params, quote.request.account, consensus, quote.estimate.feeValue);
    if (!await review(fees)) throw Object.assign(new Error('Wallet request canceled.'), { code: 4001 });
    await verifyWallet(provider, quote.request.account);
    if (Date.now() - quote.quotedAt > 120000) throw new Error('The reviewed quote expired before signing.');
    return persist.request(envelope);
  } };
  const client = createClient({
    chain: testnetClarke, endpoint: RPC, account: quote.request.account, provider: reviewProvider as SdkProvider,
  });
  const txId = await client.writeContract({
    address: quote.address, functionName: 'request', args: args(quote.request), leaderOnly: false,
    consensusMaxRotations: Number(quote.estimate.distribution.rotations[0]),
    fees: { distribution: quote.estimate.distribution, feeValue: quote.estimate.feeValue },
  });
  if (!isHash(txId)) throw new Error('Protocol ID unavailable. Recover with the wallet transaction hash.');
  tracked.txId = txId;
  save({ ...tracked });
  return tracked;
}

export function mapEnvelope(receipt: { status: string; logs: { address: string; data: Hex; topics: Hex[] }[] }) {
  if (receipt.status !== '0x1') throw new Error('The EVM submission reverted.');
  for (const log of receipt.logs) {
    if (!sameAddress(log.address, consensus)) continue;
    try {
      const event = decodeEventLog({ abi: CREATED, data: log.data, topics: log.topics as [Hex, ...Hex[]] });
      if (isHash(event.args.txId)) return event.args.txId;
    } catch { /* Other logs may share the consensus contract address. */ }
  }
  throw new Error('The wallet transaction did not create a Clarke protocol transaction.');
}

export async function inspectRequest(address: Address, tracked: Tracking) {
  let txId = tracked.txId;
  if (tracked.evmHash) {
    const envelope = await rpc<Parameters<typeof mapEnvelope>[0] | null>('eth_getTransactionReceipt', [tracked.evmHash]);
    if (!envelope) return { status: 'Wallet transaction pending', txId };
    const mapped = mapEnvelope(envelope);
    if (txId && txId.toLowerCase() !== mapped.toLowerCase()) throw new Error('EVM and protocol identifiers do not match.');
    txId = mapped;
  }
  if (!txId) throw new Error('Enter the transaction hash from your wallet to recover this request.');
  const rec = await rpc<{ id: string; recipient: string; sender: string; status: number; statusName: string;
    result: number; txExecutionResult: number; txExecutionResultName: string; txCallData: string }>(
    'gen_getTransactionReceipt', [{ txId }],
  );
  if (rec.id?.toLowerCase() !== txId.toLowerCase() || !sameAddress(rec.recipient, address) ||
      !sameAddress(rec.sender, tracked.account) ||
      keccak256(hex(rec.txCallData)) !== keccak256(calldata('request', args(tracked)))) {
    throw new Error('The receipt does not match the signed SideBySlot request.');
  }
  if (rec.status === 8) return { status: 'Canceled', txId, failed: true as const };
  if (rec.status !== 7) return { status: rec.statusName, txId };
  if (rec.result !== 1 || rec.txExecutionResult !== 1) {
    return { status: `Finalized · ${rec.txExecutionResultName}`, txId, failed: true as const };
  }
  const decision = decisionFromRecord(JSON.parse(String(await finalizedView(address, 'request_result', [tracked.id]))));
  if (decision.id !== tracked.id || decision.slot !== tracked.slot || normalizeActivity(decision.activity) !== normalizeActivity(tracked.activity) ||
      !sameAddress(decision.actor, tracked.account)) throw new Error('Finalized record does not match the signed request.');
  const slots = await readSnapshot(address);
  if (decision.verdict === 'ALLOW' && slots.find((slot) => slot.id === decision.slot)?.booking !== decision.id) {
    throw new Error('The finalized booking does not match the decision.');
  }
  return { status: 'Finalized · verified', txId, decision, slots };
}

export async function readPublicDecision(address: Address, id: string) {
  if (!isRequestId(id)) throw new Error('Enter a 72-character lowercase request ID.');
  await verifyDeployment(address);
  const raw = await finalizedView(address, 'request_result', [id]);
  if (raw === '') throw new Error('No finalized decision exists for this ID.');
  const decision = decisionFromRecord(JSON.parse(String(raw)));
  if (decision.id !== id) throw new Error('Unexpected request ID in finalized record.');
  return decision;
}
