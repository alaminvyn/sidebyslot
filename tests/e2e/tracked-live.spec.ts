import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { abi } from 'genlayer-js';
import { bytesToHex, encodeAbiParameters, encodeEventTopics, fromRlp, hexToBytes, parseAbi, type Hex } from 'viem';
const live = JSON.parse(readFileSync('evidence/live-morning.json', 'utf8')) as typeof import('../../evidence/live-morning.json');
const receipt = JSON.parse(readFileSync('tests/e2e/fixtures/morning-receipt.json', 'utf8')) as typeof import('./fixtures/morning-receipt.json');

const { address, actor, evmHash, txId, decision, snapshot } = live;
const trackingKey = `sidebyslot:clarke:${address}`;
const stored = { id: decision.id, slot: decision.slot, activity: decision.activity, account: actor, evmHash, txId, attempted: true };
const code = readFileSync('contracts/sidebyslot.py').toString('base64');
const consensus = '0xa44222E0beDaB12329557499ae6E555b1c9D02ee';
const events = parseAbi(['event CreatedTransaction(bytes32 indexed txId, uint256 txSlot)']);

for (const finalized of [true, false]) {
  test(finalized ? 'saved finalized morning request releases the next booking' : 'saved provisional request stays locked without polling', async ({ page }) => {
    const calls: string[] = [];
    await page.addInitScript(({ trackingKey, stored }) => {
      localStorage.setItem(trackingKey, JSON.stringify(stored));
      Object.defineProperty(window, 'ethereum', { value: { request: async ({ method }: { method: string }) => {
        if (['eth_requestAccounts', 'eth_accounts'].includes(method)) return [stored.account];
        if (method === 'eth_chainId') return '0x107d';
        throw new Error('Wallet write methods are blocked in this test.');
      } } });
    }, { trackingKey, stored });
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === '127.0.0.1') return route.continue();
      if (url.hostname !== 'rpc.clarke.genlayer.com' || route.request().method() !== 'POST') return route.abort();
      const packet = route.request().postDataJSON();
      calls.push(packet.method);
      let result: unknown;
      switch (packet.method) {
        case 'eth_chainId': result = '0x107d'; break;
        case 'eth_getBlockByNumber': result = { hash: '0x17d89764d4f4f963158fc4c5e8f2cb670c2837740b35f37081c12860c3df97e4' }; break;
        case 'eth_call': result = '0x000000000000000000000000a79da7c238905fd0f10298cd579b0733ad1b1d0e'; break;
        case 'gen_getContractCode': result = code; break;
        case 'eth_getTransactionReceipt': result = { status: '0x1', logs: [{
          address: consensus,
          topics: encodeEventTopics({ abi: events, eventName: 'CreatedTransaction', args: { txId: txId as Hex } }),
          data: encodeAbiParameters([{ type: 'uint256' }], [1n]),
        }] }; break;
        case 'gen_getTransactionReceipt':
          result = finalized ? receipt : { ...receipt, status: 5, statusName: 'Accepted' };
          break;
        case 'gen_call': {
          const [payload] = fromRlp(packet.params[0].data) as [Hex];
          const method = (abi.calldata.decode(hexToBytes(payload)) as Map<string, string>).get('');
          if (method !== 'snapshot' && method !== 'request_result') throw new Error(`Unexpected view: ${method}`);
          result = { status: { code: 0 }, data: bytesToHex(abi.calldata.encode(JSON.stringify(method === 'snapshot' ? snapshot : decision))) };
          break;
        }
        default: throw new Error(`Unexpected RPC method: ${packet.method}`);
      }
      return route.fulfill({ json: { result }, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    await page.goto('/');
    if (finalized) {
      await expect(page.getByText('Finalized · verified')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Co-use approved' })).toBeVisible();
      await page.getByRole('button', { name: 'Start another request' }).click();
      await expect(page.getByRole('radio', { name: /Silent reading club/ })).toBeChecked();
      await expect(page.getByText('Second seat booked')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Refresh transaction' })).toHaveCount(0);
      await page.getByRole('button', { name: 'Connect wallet' }).click();
      await expect(page.getByRole('button', { name: 'Prepare wallet request' })).toBeEnabled();
      expect(await page.evaluate((key) => localStorage.getItem(key), trackingKey)).toBeNull();
    } else {
      await expect(page.getByText('Accepted', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Refresh transaction' })).toBeEnabled();
      await expect(page.getByRole('button', { name: 'Start another request' })).toHaveCount(0);
      await expect(page.getByRole('radio', { name: /Silent reading club/ })).toBeDisabled();
    }
    expect(calls.filter((method) => method === 'gen_getTransactionReceipt')).toHaveLength(1);
    expect(calls).not.toContain('eth_sendTransaction');
  });
}
