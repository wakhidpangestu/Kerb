/**
 * Deploy Kerb to BSC Testnet (97):  npm run compile && node scripts/deploy-bsc-testnet.ts
 * Writes deployments/bsc-testnet.json (addresses, tx hashes, gasUsed). Prints addresses only, never keys.
 */
import { mkdir, writeFile } from 'node:fs/promises';

import { type Address, type Hex } from 'viem';

import { CUSDC, ORIGIN, RP_ID, artifact, demoPasskey, json, publicClient, rpIdHash, timedTx, wallet } from './lib/live.ts';

const chainId = await publicClient.getChainId();
if (chainId !== 97) throw new Error(`expected chain 97, got ${chainId}`);
const deployer = wallet('DEPLOYER');
const owner = wallet('OWNER');
const pk = await demoPasskey();
console.log(`deployer ${deployer.account.address}\nownerViewer ${owner.account.address}\nrpId ${RP_ID} origin ${ORIGIN}`);

async function deploy(path: string, args: unknown[]) {
  const a = await artifact(path);
  const { receipt, row } = await timedTx(`deploy ${path.split('/').pop()}`, () =>
    deployer.deployContract({ abi: a.abi as never, bytecode: a.bytecode, args: args as never }),
  );
  if (!receipt.contractAddress) throw new Error(`no contract address for ${path}`);
  return { address: receipt.contractAddress as Address, ...row };
}

const verifier = await deploy('auth/RIP7212PasskeyVerifier.sol/RIP7212PasskeyVerifier.json', [rpIdHash(), ORIGIN]);
const vault = await deploy('KerbVault.sol/KerbVault.json', [CUSDC, verifier.address, owner.account.address, pk.qx, pk.qy]);
const gate = await deploy('gates/SaltedVendorGate.sol/SaltedVendorGate.json', [vault.address]);

const out = {
  network: 'bscTestnet',
  chainId,
  deployedAt: new Date().toISOString(),
  token: CUSDC,
  ownerViewer: owner.account.address,
  passkey: { qx: pk.qx, qy: pk.qy, rpId: RP_ID, origin: ORIGIN, kind: 'software P-256 demo key (.kerb/demo-passkey.json)' },
  contracts: { RIP7212PasskeyVerifier: verifier, KerbVault: vault, SaltedVendorGate: gate },
};
await mkdir('deployments', { recursive: true });
await writeFile('deployments/bsc-testnet.json', json(out));
console.log(`\nKerbVault ${vault.address}\nSaltedVendorGate ${gate.address}\nRIP7212PasskeyVerifier ${verifier.address}\nwrote deployments/bsc-testnet.json`);
void (null as unknown as Hex);
