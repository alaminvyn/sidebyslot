import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';

const sha256 = async (filename) => createHash('sha256').update(await readFile(filename)).digest('hex');
const assets = await readdir('dist/assets');
const paths = [
  'contracts/sidebyslot.py', 'deploy/abi.json', 'deploy/fee-inputs.reference.json',
  'package-lock.json', 'dist/index.html', ...assets.sort().map((asset) => `dist/assets/${asset}`),
];
const hashes = await Promise.all(paths.map(async (name) => [name, await sha256(name)]));
const manifest = {
  app: 'SideBySlot',
  intendedNetwork: 'testnet-clarke',
  chainId: 4221,
  addressManager: '0xA79dA7c238905fD0F10298cD579B0733ad1B1d0E',
  genVmVersion: '0.4.0',
  runner: 'py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0',
  liveContractAddress: null,
  approvalPending: true,
  feeProfileStatus: 'unmeasured',
  buildMode: 'default local preview, signing disabled',
  sha256: Object.fromEntries(hashes),
};
await writeFile('deploy/release-manifest.json', JSON.stringify(manifest, null, 2) + '\n');
