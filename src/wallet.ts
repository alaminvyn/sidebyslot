import { formatEther, isAddress, zeroAddress, type Address, type Hex } from 'viem';

export const CLARKE_CHAIN = 4221;
export const CHAIN_HEX = '0x107d';
export const CHAIN_RPC = 'https://rpc.testnet-chain.genlayer.com';
export const EXPLORER = 'https://scan.testnet-chain.genlayer.com';

export interface WalletProvider {
  request(args: { method: string; params?: readonly unknown[] | object }): Promise<unknown>;
  on?(event: string, listener: () => void): void;
  removeListener?(event: string, listener: () => void): void;
}

export function browserWallet(): WalletProvider {
  const provider = (window as Window & { ethereum?: WalletProvider }).ethereum;
  if (!provider || typeof provider.request !== 'function') throw new Error('Open this site in a browser with an EIP-1193 wallet.');
  return provider;
}

export const sameAddress = (a: unknown, b: string) => typeof a === 'string' && a.toLowerCase() === b.toLowerCase();
export const isHash = (value: unknown): value is Hex => typeof value === 'string' && /^0x[0-9a-f]{64}$/i.test(value);

export async function identity(provider: WalletProvider, connect = false) {
  const accounts = await provider.request({ method: connect ? 'eth_requestAccounts' : 'eth_accounts' });
  const chain = await provider.request({ method: 'eth_chainId' });
  const account: unknown = Array.isArray(accounts) ? accounts[0] : undefined;
  if (typeof account !== 'string' || !isAddress(account, { strict: false }) || sameAddress(account, zeroAddress)) {
    throw new Error('The wallet has no connected account.');
  }
  return { account: account as Address, chain: Number(chain) };
}

export async function connectClarke(provider: WalletProvider): Promise<Address> {
  const initial = await identity(provider, true);
  if (initial.chain !== CLARKE_CHAIN) {
    const switchChain = () => provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN_HEX }] });
    try { await switchChain(); }
    catch (error) {
      if ((error as { code?: number })?.code !== 4902) throw error;
      await provider.request({ method: 'wallet_addEthereumChain', params: [{
        chainId: CHAIN_HEX, chainName: 'GenLayer Chain Testnet',
        nativeCurrency: { name: 'GEN', symbol: 'GEN', decimals: 18 },
        rpcUrls: [CHAIN_RPC], blockExplorerUrls: [EXPLORER],
      }] });
      await switchChain();
    }
  }
  await verifyWallet(provider, initial.account);
  return initial.account;
}

export async function verifyWallet(provider: WalletProvider, expected: Address) {
  const current = await identity(provider);
  if (current.chain !== CLARKE_CHAIN || !sameAddress(current.account, expected)) {
    throw new Error('Wallet account or network changed. Reconnect and prepare a new quote.');
  }
}

export function captureWallet(provider: WalletProvider, onAttempt: () => void, onHash: (value: Hex) => void): WalletProvider {
  return { async request(args) {
    if (args.method !== 'eth_sendTransaction') return provider.request(args);
    onAttempt();
    const hash = await provider.request(args);
    if (!isHash(hash)) throw new Error('The wallet returned no transaction hash. Check wallet activity before retrying.');
    onHash(hash);
    return hash;
  } };
}

// Providers may wrap the original EIP-1193 rejection in one or more SDK errors.
export function userRejected(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth++) {
    const item = current as { code?: number; cause?: unknown };
    if (item.code === 4001) return true;
    current = item.cause;
  }
  return false;
}

export function envelopeFees(params: unknown, account: Address, recipient: Address, deposit: bigint) {
  const call = Array.isArray(params) ? params[0] as {
    from?: string; to?: string; chainId?: string; value?: unknown; gas?: unknown; gasPrice?: unknown;
  } | undefined : undefined;
  const quantity = (value: unknown) => typeof value === 'string' && /^0x[a-f0-9]+$/i.test(value);
  if (!call || !sameAddress(call.from, account) || !sameAddress(call.to, recipient) ||
      call.chainId !== CHAIN_HEX || !quantity(call.value) || !quantity(call.gas) || !quantity(call.gasPrice) ||
      BigInt(call.value as string) !== deposit) {
    throw new Error('Could not verify the wallet transaction and its fee fields.');
  }
  const gasFee = BigInt(call.gas as string) * BigInt(call.gasPrice as string);
  if (gasFee <= 0n || gasFee > 100000000000000000n) throw new Error('The EVM fee is outside the safety ceiling.');
  return { protocol: formatEther(deposit), gas: formatEther(gasFee), maximum: formatEther(deposit + gasFee) };
}

export type EnvelopeFees = ReturnType<typeof envelopeFees>;
