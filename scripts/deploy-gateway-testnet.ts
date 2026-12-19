/**
 * Deploy ConfidentialKerbGateway next to the live KerbVault on BSC Testnet (97). SENDS ONE TESTNET TX.
 *   npm run compile && node scripts/deploy-gateway-testnet.ts
 * The live KerbVault, verifier and gate are not touched. Writes deployments/bsc-testnet-gateway.json.
 * The agent address is derived from AGENT_PRIVATE_KEY; only addresses are printed, never keys.
 * After deploying, the owner sets up the escrow compartment with the Passkey (npm run admin -- submit ...):
 *   1. configureSession { k: <escrow k>, cfg.agentSigner: <gateway>, vendorGate/root as usual, caps }
 *   2. setVendorCommitments for (k, gateway, catId, gatewaySalt) and (k, merchant, catId, merchantSalt)
 */
import { readFile, writeFile } from 'node:fs/promises';

import { getAddress, type Address } from 'viem';

import { artifact, json, publicClient, timedTx, wallet } from './lib/live.ts';

const chainId = await publicClient.getChainId();
if (chainId !== 97) throw new Error(`expected chain 97, got ${chainId}`);
const live = JSON.parse(await readFile('deployments/bsc-testnet.json', 'utf8')) as { contracts: { KerbVault: { address: string } } };
const vault = getAddress(live.contracts.KerbVault.address);
const deployer = wallet('DEPLOYER');
const agent = wallet('AGENT').account.address;
console.log(`deployer ${deployer.account.address}\nvault ${vault}\nagent ${agent}`);

const a = await artifact('ConfidentialKerbGateway.sol/ConfidentialKerbGateway.json');
const { receipt, row } = await timedTx('deploy ConfidentialKerbGateway', () =>
  deployer.deployContract({ abi: a.abi as never, bytecode: a.bytecode, args: [vault, agent] as never }),
);
if (!receipt.contractAddress) throw new Error('no contract address');
const gateway = receipt.contractAddress as Address;
await writeFile(
  'deployments/bsc-testnet-gateway.json',
  json({ network: 'bscTestnet', chainId, deployedAt: new Date().toISOString(), vault, agent, ConfidentialKerbGateway: { address: gateway, ...row } }),
);
console.log(`\nConfidentialKerbGateway ${gateway}\nwrote deployments/bsc-testnet-gateway.json`);
