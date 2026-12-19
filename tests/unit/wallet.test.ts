import { describe, expect, it, vi } from 'vitest';
import { captureWallet, CHAIN_HEX, connectClarke, userRejected, verifyWallet, type WalletProvider } from '../../src/wallet';

const account = '0xf6dbf59ccaa56d044c3e7bb72a136b96c277d52b';
const other = '0xdd85713cb9ea4f4a9ef242cb99aa3479fb50b9e3';
const hash = `0x${'ab'.repeat(32)}` as const;

describe('EIP-1193 wallet boundary', () => {
  it('switches or adds Clarke without sending a transaction', async () => {
    let chain = '0x1';
    let installed = false;
    const request = vi.fn(async ({ method }: Parameters<WalletProvider['request']>[0]) => {
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [account];
      if (method === 'eth_chainId') return chain;
      if (method === 'wallet_addEthereumChain') { installed = true; return null; }
      if (method === 'wallet_switchEthereumChain') {
        if (!installed) throw { code: 4902 };
        chain = CHAIN_HEX;
        return null;
      }
      throw new Error(`Unexpected wallet method: ${method}`);
    });
    expect(await connectClarke({ request })).toBe(account);
    expect(request.mock.calls.map(([call]) => call.method)).toEqual([
      'eth_requestAccounts', 'eth_chainId', 'wallet_switchEthereumChain',
      'wallet_addEthereumChain', 'wallet_switchEthereumChain', 'eth_accounts', 'eth_chainId',
    ]);
    expect(request.mock.calls.find(([call]) => call.method === 'wallet_addEthereumChain')?.[0].params)
      .toMatchObject([{ chainId: CHAIN_HEX, rpcUrls: ['https://rpc.testnet-chain.genlayer.com'] }]);
  });

  it.each([['0x1', account], [CHAIN_HEX, other]])('rejects changed chain or account (%s)', async (chain, current) => {
    const request = vi.fn(async ({ method }) => method === 'eth_accounts' ? [current] : chain);
    await expect(verifyWallet({ request }, account)).rejects.toThrow('Wallet account or network changed');
  });

  it('persists the attempt before invoking the signer and persists the hash', async () => {
    const events: string[] = [];
    const provider = captureWallet({ request: async () => { events.push('wallet'); return hash; } },
      () => { events.push('attempt'); }, (value) => { events.push(value); });
    expect(await provider.request({ method: 'eth_sendTransaction' })).toBe(hash);
    expect(events).toEqual(['attempt', 'wallet', hash]);
  });

  it('only classifies explicit wallet rejection as safe to discard', () => {
    expect(userRejected({ cause: { code: 4001 } })).toBe(true);
    expect(userRejected({ cause: { code: -32603 } })).toBe(false);
  });

  it('preserves attempted state on ambiguous responses and rejects invalid hashes', async () => {
    const attempted = vi.fn();
    const captured = vi.fn();
    const provider = captureWallet({ request: async () => 'unknown' }, attempted, captured);
    await expect(provider.request({ method: 'eth_sendTransaction' })).rejects.toThrow('no transaction hash');
    expect(attempted).toHaveBeenCalledOnce();
    expect(captured).not.toHaveBeenCalled();
  });
});
