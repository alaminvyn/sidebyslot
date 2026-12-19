import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { abi } from 'genlayer-js';
import { decodeEventLog, fromRlp, hexToBytes, isAddress, parseAbi } from 'viem';

const RPC = 'https://rpc.clarke.genlayer.com';
const CONSENSUS = '0xa44222e0bedab12329557499ae6e555b1c9d02ee';
const CREATED = parseAbi(['event CreatedTransaction(bytes32 indexed txId, uint256 txSlot)']);
const EXPECTED = { morning: 'ALLOW', midday: 'CONFLICT', afternoon: 'NEEDS_CLARIFICATION' };
const [caseId, evmHash, contractAddress] = process.argv.slice(2);
if (!['deployment', ...Object.keys(EXPECTED)].includes(caseId) ||
    !/^0x[a-f0-9]{64}$/i.test(evmHash ?? '') ||
    (caseId !== 'deployment' && !isAddress(contractAddress ?? '', { strict: false }))) {
  throw new Error('Usage: node deploy/verify-live.mjs <deployment|morning|midday|afternoon> <EVM hash> [contract address for a request]');
}

async function rpc(method, params) {
  const response = await fetch(RPC, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} from Clarke`);
  const body = await response.json();
  if (body.error || !('result' in body)) throw new Error(body.error?.message ?? 'Missing result');
  return body.result;
}

async function view(address, method, args = []) {
  const data = abi.transactions.serialize([abi.calldata.encode(abi.calldata.makeCalldataObject(method, args, undefined)), false]);
  const result = await rpc('gen_call', [{ from: '0x' + '0'.repeat(40), to: address, type: 'read',
    status: 'finalized', transaction_hash_variant: 'latest-final', data }]);
  if (result.status?.code !== 0) throw new Error(`Finalized view ${method} failed.`);
  const value = abi.calldata.decode(Buffer.from(result.data.replace(/^0x/, ''), 'hex'));
  return JSON.parse(value);
}

function findProtocolId(envelope) {
  for (const log of envelope.logs) {
    if (log.address.toLowerCase() !== CONSENSUS) continue;
    try { return decodeEventLog({ abi: CREATED, topics: log.topics, data: log.data }).args.txId; }
    catch { /* Other consensus events are expected. */ }
  }
  throw new Error('No Clarke CreatedTransaction event in that EVM receipt.');
}

async function main() {
  const envelope = await rpc('eth_getTransactionReceipt', [evmHash]);
  if (!envelope) return { status: 'Awaiting EVM receipt', evmHash };
  if (envelope.status !== '0x1') throw new Error('EVM transaction reverted.');
  const txId = findProtocolId(envelope);
  const receipt = await rpc('gen_getTransactionReceipt', [{ txId }]);
  if (receipt.id.toLowerCase() !== txId.toLowerCase() ||
      receipt.txOrigin.toLowerCase() !== envelope.from.toLowerCase()) throw new Error('Receipt does not match the wallet envelope.');
  const result = { caseId, network: 'Clarke', chainId: 4221, checkedAtUtc: new Date().toISOString(),
    evmHash, txId, address: receipt.recipient, actor: receipt.txOrigin, status: receipt.statusName,
    execution: receipt.txExecutionResultName, feeAccounting: receipt.fees };
  if (receipt.status !== 7) return result;
  if (receipt.result !== 1 || receipt.txExecutionResult !== 1) throw new Error(`Finalized execution failed: ${receipt.txExecutionResultName}`);
  const address = receipt.recipient;
  if (contractAddress && address.toLowerCase() !== contractAddress.toLowerCase()) throw new Error('Unexpected deployed contract.');
  const code = Buffer.from(await rpc('gen_getContractCode', [{ address, status: 'finalized' }]), 'base64');
  const expected = await readFile(new URL('../contracts/sidebyslot.py', import.meta.url));
  if (!code.equals(expected)) throw new Error('Deployed source differs from the release.');
  result.sourceSha256 = createHash('sha256').update(code).digest('hex');
  result.snapshot = await view(address, 'snapshot');
  if (result.snapshot.app !== 'SideBySlot' || result.snapshot.version !== 1 || result.snapshot.slots.length !== 3) {
    throw new Error('Unexpected finalized SideBySlot state.');
  }
  const encoded = receipt.txCallData.startsWith('0x') ? receipt.txCallData : `0x${receipt.txCallData}`;
  const tuple = fromRlp(encoded);
  if (caseId === 'deployment') {
    if (tuple.length !== 3 || !Buffer.from(hexToBytes(tuple[0])).equals(expected)) throw new Error('Wallet transaction did not deploy this exact source.');
  } else {
    const call = abi.calldata.decode(hexToBytes(tuple[0]));
    const [slot, requestId, activity] = call.get('args');
    if (call.get('') !== 'request' || slot !== caseId || typeof activity !== 'string') throw new Error('Not the requested SideBySlot case.');
    const decision = await view(address, 'request_result', [requestId]);
    const seat = result.snapshot.slots.find((item) => item.id === slot)?.booking;
    if (decision.id !== requestId || decision.slot !== slot || decision.actor.toLowerCase() !== receipt.txOrigin.toLowerCase() ||
        decision.activity !== activity.trim().replace(/\s+/g, ' ') || decision.verdict !== EXPECTED[caseId] ||
        decision.booking !== (caseId === 'morning' ? requestId : '') ||
        seat !== (caseId === 'morning' ? requestId : '')) throw new Error('Finalized outcome or seat did not match the expected scenario.');
    result.decision = decision;
  }
  result.verified = true;
  await writeFile(new URL(`../evidence/live-${caseId}.json`, import.meta.url), JSON.stringify(result, null, 2) + '\n');
  return result;
}

try { console.log(JSON.stringify(await main(), null, 2)); }
catch (error) { console.error(String(error)); process.exitCode = 1; }
