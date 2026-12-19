import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { abi } from 'genlayer-js';
import { bytesToHex, encodeAbiParameters, encodeEventTopics, fromRlp, hexToBytes, type Hex } from 'viem';
import { demoSlots, policy, scenarios } from '../../src/domain';
import contractSource from '../../contracts/sidebyslot.py?raw';
import type { WalletProvider } from '../../src/wallet';

const mocks = vi.hoisted(() => ({ sdk: vi.fn(), estimate: vi.fn(), write: vi.fn() }));
vi.mock('genlayer-js', async (original) => ({ ...await original<typeof import('genlayer-js')>(), createClient: mocks.sdk }));
const address = '0xdd85713cb9ea4f4a9ef242cb99aa3479fb50b9e3';
const account = '0xf6dbf59ccaa56d044c3e7bb72a136b96c277d52b';
const protocol = `0x${'ab'.repeat(32)}` as const;
const hash = `0x${'cd'.repeat(32)}` as const;
const id = account.slice(2) + 'd'.repeat(32);
const details = { id, account, slot: 'morning' as const, activity: scenarios.morning.activity };
const decision = { ...details, actor: account, verdict: 'ALLOW', reason: 'QUIET_ACTIVITY', booking: id };
const managerResult = '0x000000000000000000000000a79da7c238905fd0f10298cd579b0733ad1b1d0e';
const data = (value: string | boolean) => ({ status: { code: 0 }, data: bytesToHex(abi.calldata.encode(value)) });
const serialized = abi.transactions.serialize([abi.calldata.encode(abi.calldata.makeCalldataObject(
  'request', [details.slot, details.id, details.activity], undefined,
)), false]);
const eventAbi = [{ type: 'event', name: 'CreatedTransaction', inputs: [
  { name: 'txId', type: 'bytes32', indexed: true }, { name: 'txSlot', type: 'uint256', indexed: false },
] }] as const;

let stage = 7;
let failure = false;
let wrongSource = false;
let wrongActor = false;
let allowed = true;
let occupied = false;
const requests: string[] = [];
const finalizedCalls: string[] = [];

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_SIDEBYSLOT_CONTRACT', address);
  vi.stubEnv('VITE_SIDEBYSLOT_WRITES', 'true');
  stage = 7; failure = false; wrongSource = false; wrongActor = false; allowed = true; occupied = false;
  requests.length = 0; finalizedCalls.length = 0;
  mocks.estimate.mockReset().mockResolvedValue({ policy: { enabled: true }, distribution: { totalMessageFees: 0n, rotations: [3n, 3n] }, feeValue: 10n });
  mocks.write.mockReset();
  mocks.sdk.mockReset().mockImplementation((opts) => ({
    estimateTransactionFees: mocks.estimate,
    writeContract: async (args: unknown) => {
      mocks.write(args);
      await opts.provider.request({ method: 'eth_sendTransaction', params: [{
        from: account, to: '0xa44222E0beDaB12329557499ae6E555b1c9D02ee', chainId: '0x107d',
        value: '0xa', gas: '0x5208', gasPrice: '0x1',
      }] });
      return protocol;
    },
  }));
  vi.stubGlobal('fetch', vi.fn(async (_url, request: RequestInit) => {
    const packet = JSON.parse(String(request.body));
    requests.push(packet.method);
    let result: unknown;
    switch (packet.method) {
      case 'eth_chainId': result = '0x107d'; break;
      case 'eth_getBlockByNumber': result = { hash: '0x17d89764d4f4f963158fc4c5e8f2cb670c2837740b35f37081c12860c3df97e4' }; break;
      case 'eth_call': result = managerResult; break;
      case 'gen_getContractCode': result = Buffer.from(wrongSource ? 'wrong' : contractSource).toString('base64'); break;
      case 'eth_getTransactionReceipt': result = { status: '0x1', logs: [{
        address: '0xa44222E0beDaB12329557499ae6E555b1c9D02ee',
        topics: encodeEventTopics({ abi: eventAbi, eventName: 'CreatedTransaction', args: { txId: protocol } }),
        data: encodeAbiParameters([{ type: 'uint256' }], [1n]),
      }] }; break;
      case 'gen_getTransactionReceipt': result = { id: protocol, recipient: address, sender: account, status: stage,
        statusName: stage === 7 ? 'Finalized' : 'Accepted', txExecutionResult: failure ? 2 : 1, result: 1,
        txExecutionResultName: failure ? 'FinishedWithError' : 'FinishedWithReturn', txCallData: serialized }; break;
      case 'gen_call': {
        const [call] = packet.params;
        expect(call.status).toBe('finalized');
        expect(call.transaction_hash_variant).toBe('latest-final');
        const [payload] = fromRlp(call.data) as [Hex];
        const method = (abi.calldata.decode(hexToBytes(payload)) as Map<string, string>).get('') ?? '';
        finalizedCalls.push(method);
        if (method === 'can_request') result = data(allowed);
        else if (method === 'snapshot') result = data(JSON.stringify({
          app: 'SideBySlot', policy, version: 1, slots: demoSlots.map((s) => ({ ...s, booking: occupied && s.id === 'morning' ? id : '' })),
        }));
        else if (method === 'request_result') result = data(occupied ? JSON.stringify({ ...decision, actor: wrongActor ? address : account }) : '');
        else throw new Error(`Unexpected view: ${method}`);
        break;
      }
      default: throw new Error(`Unexpected RPC method: ${packet.method}`);
    }
    return Response.json({ result });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('Clarke wallet and finalized readback integration', () => {
  it('prepares the bounded profile quote, submits through the wallet, and proves finalized state', async () => {
    const sdk = await import('../../src/clarke');
    const quote = await sdk.prepareRequest(address, details);
    expect(mocks.estimate).toHaveBeenCalledWith(expect.objectContaining({ totalMessageFees: 0n, rotations: [3n, 3n] }));
    const save = vi.fn();
    const provider: WalletProvider = { request: vi.fn(async ({ method }) =>
      method === 'eth_accounts' ? [account] : method === 'eth_chainId' ? '0x107d' : hash) };
    const review = vi.fn(async () => true);
    const tracked = await sdk.submitRequest(quote, provider, save, review);
    expect(review).toHaveBeenCalledWith({ protocol: '0.00000000000000001', gas: '0.000000000000021', maximum: '0.00000000000002101' });
    expect(mocks.write).toHaveBeenCalledWith(expect.objectContaining({
      address, functionName: 'request', args: ['morning', id, details.activity], leaderOnly: false,
    }));
    expect(save.mock.calls.map(([current]) => [current.attempted, current.evmHash, current.txId]))
      .toEqual([[true, undefined, undefined], [true, hash, undefined], [true, hash, protocol]]);
    occupied = true;
    const finalized = await sdk.inspectRequest(address, tracked);
    expect(finalized.status).toBe('Finalized · verified');
    expect(finalized.decision?.booking).toBe(id);
  });

  it('blocks unauthorized requests, occupied slots, and mismatched deployed byte source before writing', async () => {
    const sdk = await import('../../src/clarke');
    await expect(sdk.prepareRequest(address, { ...details, slot: 'midday' })).rejects.toThrow('compatible morning booking first');
    allowed = false;
    await expect(sdk.prepareRequest(address, details)).rejects.toThrow('reviewer authorization');
    occupied = true;
    await expect(sdk.prepareRequest(address, details)).rejects.toThrow('already been booked');
    wrongSource = true;
    await expect(sdk.prepareRequest(address, details)).rejects.toThrow('source differs');
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it('blocks expired quotes and builds with live signing disabled', async () => {
    const sdk = await import('../../src/clarke');
    const quote = await sdk.prepareRequest(address, details);
    const provider: WalletProvider = { request: vi.fn(async ({ method }) => method === 'eth_accounts' ? [account] : '0x107d') };
    await expect(sdk.submitRequest({ ...quote, quotedAt: Date.now() - 61000 }, provider, vi.fn(), vi.fn())).rejects.toThrow('expired');
    vi.stubEnv('VITE_SIDEBYSLOT_WRITES', 'false');
    vi.resetModules();
    const readonly = await import('../../src/clarke');
    await expect(readonly.submitRequest(quote, provider, vi.fn(), vi.fn())).rejects.toThrow('signing is disabled');
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it('leaves the wallet untouched if the owner declines the full fee review', async () => {
    const sdk = await import('../../src/clarke');
    const quote = await sdk.prepareRequest(address, details);
    const provider: WalletProvider = { request: vi.fn(async ({ method }) => method === 'eth_accounts' ? [account] : '0x107d') };
    const save = vi.fn();
    await expect(sdk.submitRequest(quote, provider, save, async () => false)).rejects.toThrow('Wallet request canceled');
    expect(vi.mocked(provider.request).mock.calls.some(([call]) => call.method === 'eth_sendTransaction')).toBe(false);
    expect(save).not.toHaveBeenCalled();
  });

  it('rejects accepted, failed or unrelated outcomes as finalized booking proof', async () => {
    const sdk = await import('../../src/clarke');
    const tracked = { ...details, attempted: true as const, evmHash: hash };
    stage = 5;
    expect(await sdk.inspectRequest(address, tracked)).toMatchObject({ status: 'Accepted', txId: protocol });
    expect(finalizedCalls).not.toContain('request_result');
    stage = 7; failure = true;
    expect(await sdk.inspectRequest(address, tracked)).toMatchObject({ failed: true });
    failure = false; occupied = true; wrongActor = true;
    await expect(sdk.inspectRequest(address, tracked)).rejects.toThrow('Decision ID does not belong to its reviewer');
  });
});
