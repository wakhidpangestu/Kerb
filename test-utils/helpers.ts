import { createHash, generateKeyPairSync, sign as nodeSign, type KeyObject } from 'node:crypto';

import { network } from 'hardhat';
import {
  encodeAbiParameters,
  getAbiItem,
  keccak256,
  toFunctionSelector,
  toHex,
  type Address,
  type Hex,
} from 'viem';

export const RP_ID = 'localhost';
export const ORIGIN = 'http://localhost:5173';
export const LOCAL_ACL = '0x50157CFfD6bBFA2DECe204a89ec419c23ef5755D' as Address;
export const ZERO32 = `0x${'00'.repeat(32)}` as Hex;
const P256_N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

const aclAbi = [
  {
    type: 'function',
    name: 'isAllowed',
    stateMutability: 'view',
    inputs: [
      { name: 'handle', type: 'bytes32' },
      { name: 'account', type: 'address' },
    ],
    outputs: [{ type: 'bool' }],
  },
] as const;

const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest();
const b64url = (b: Buffer) => b.toString('base64url');

export interface Passkey {
  key: KeyObject;
  qx: Hex;
  qy: Hex;
}

export function newPasskey(): Passkey {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  return {
    key: privateKey,
    qx: toHex(Buffer.from(jwk.x!, 'base64url')),
    qy: toHex(Buffer.from(jwk.y!, 'base64url')),
  };
}

export interface SignOpts {
  flags?: number;
  rpId?: string;
  origin?: string;
  type?: string;
  overrideChallenge?: Hex;
}

/** Builds a real WebAuthn assertion (authenticatorData + clientDataJSON + P-256 signature, low-s). */
export function passkeySign(pk: Passkey, challenge: Hex, opts: SignOpts = {}) {
  const flags = opts.flags ?? 0x05;
  const authData = Buffer.concat([sha256(opts.rpId ?? RP_ID), Buffer.from([flags]), Buffer.from([0, 0, 0, 1])]);
  const ch = Buffer.from((opts.overrideChallenge ?? challenge).slice(2), 'hex');
  const cdj = `{"type":"${opts.type ?? 'webauthn.get'}","challenge":"${b64url(ch)}","origin":"${opts.origin ?? ORIGIN}","crossOrigin":false}`;
  const sig = nodeSign('sha256', Buffer.concat([authData, sha256(cdj)]), { key: pk.key, dsaEncoding: 'ieee-p1363' });
  const r = BigInt(toHex(sig.subarray(0, 32)));
  let s = BigInt(toHex(sig.subarray(32, 64)));
  if (s > P256_N / 2n) s = P256_N - s;
  return {
    auth: {
      r: toHex(r, { size: 32 }),
      s: toHex(s, { size: 32 }),
      challengeIndex: BigInt(cdj.indexOf('"challenge"')),
      typeIndex: BigInt(cdj.indexOf('"type"')),
      authenticatorData: toHex(authData),
      clientDataJSON: cdj,
    },
    originIndex: BigInt(cdj.indexOf('"origin"')),
  };
}

export const SESSION_CFG_TUPLE = {
  type: 'tuple',
  components: [
    { name: 'agentSigner', type: 'address' },
    { name: 'vendorGate', type: 'address' },
    { name: 'vendorPolicyRoot', type: 'bytes32' },
    { name: 'minCooldownSec', type: 'uint32' },
  ],
} as const;

export async function setup() {
  const connection = await network.create();
  const { viem, fhevm, networkHelpers } = connection;
  const [deployer, owner, agent, merchant, merchant2, auditor, relayer, agent2, outsider] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const pk = newPasskey();

  // The plugin's user-decrypt permit starts at (wall clock - 3 s) by default and the cleartext KMS verifier
  // rejects a start after the latest block's timestamp. On a slow machine the mock chain's latest block can lag
  // the wall clock by more than 3 s (seen on Windows), so start the permit no later than chain time.
  for (const name of ['decryptUint64', 'decryptBool'] as const) {
    const orig = fhevm.helpers[name].bind(fhevm.helpers) as (args: Record<string, unknown>) => Promise<unknown>;
    (fhevm.helpers as unknown as Record<string, unknown>)[name] = async (args: Record<string, unknown>) => {
      if (args.options) return orig(args);
      // start <= both clocks (the plugin also rejects a start after the wall clock), and a window long
      // enough to cover tests that move chain time forward by days.
      const chain = Number((await publicClient.getBlock()).timestamp);
      const startTimestamp = Math.min(chain, Math.floor(Date.now() / 1000)) - 3;
      return orig({ ...args, options: { validity: { startTimestamp, durationDays: 365 } } });
    };
  }

  const token = await viem.deployContract('MockConfidentialUSDC');
  const verifier = await viem.deployContract('RIP7212PasskeyVerifier', [toHex(sha256(RP_ID)), ORIGIN]);
  const vault = await viem.deployContract('KerbVault', [
    token.address,
    verifier.address,
    owner.account.address,
    pk.qx,
    pk.qy,
  ]);
  const gate = await viem.deployContract('SaltedVendorGate', [vault.address]);

  const sel = (name: string) => toFunctionSelector(getAbiItem({ abi: vault.abi, name: name as never }) as never);

  async function adminAuth(name: string, paramsHash: Hex, opts: SignOpts = {}) {
    const challenge = (await vault.read.adminChallenge([sel(name), paramsHash])) as Hex;
    return passkeySign(pk, challenge, opts);
  }

  async function configure(
    k: Hex,
    cfg: { agentSigner: Address; vendorGate: Address; vendorPolicyRoot: Hex; minCooldownSec: number },
    maxPerTx: bigint,
    dailyBudget: bigint,
    submitter = relayer,
  ) {
    const enc = await fhevm.client.encryptValues({
      values: [
        { type: 'euint64', value: maxPerTx },
        { type: 'euint64', value: dailyBudget },
      ],
      contractAddress: vault.address,
      userAddress: submitter.account.address,
    });
    const [h1, h2] = enc.encryptedValues as unknown as Hex[];
    const paramsHash = keccak256(
      encodeAbiParameters(
        [{ type: 'bytes32' }, SESSION_CFG_TUPLE, { type: 'bytes32' }, { type: 'bytes32' }],
        [k, cfg, h1, h2],
      ),
    );
    const auth = await adminAuth('configureSession', paramsHash);
    return vault.write.configureSession([k, cfg, h1, h2, enc.inputProof as Hex, auth], {
      account: submitter.account,
    });
  }

  async function allowVendor(k: Hex, policyRoot: Hex, recipient: Address, catId: number, salt: Hex) {
    const commit = (await gate.read.commitmentOf([k, recipient, catId, salt])) as Hex;
    const paramsHash = keccak256(
      encodeAbiParameters(
        [{ type: 'address' }, { type: 'bytes32' }, { type: 'bytes32[]' }, { type: 'bool' }],
        [gate.address, policyRoot, [commit], true],
      ),
    );
    const auth = await adminAuth('setVendorCommitments', paramsHash);
    await vault.write.setVendorCommitments([gate.address, policyRoot, [commit], true, auth], {
      account: relayer.account,
    });
  }

  let h402Counter = 0n;
  async function spend(
    k: Hex,
    amount: bigint,
    o: {
      recipient?: Address;
      catId?: number;
      salt?: Hex;
      agentWallet?: typeof agent;
      h402?: Hex;
      deadline?: bigint;
      nonce?: bigint;
      gas?: bigint;
    } = {},
  ) {
    const a = o.agentWallet ?? agent;
    const sess = (await vault.read.getSession([k])) as readonly unknown[];
    const nonce = o.nonce ?? (sess[6] as bigint);
    const now = BigInt(await networkHelpers.time.latest());
    const intent = {
      recipient: o.recipient ?? merchant.account.address,
      catId: o.catId ?? 1,
      h402: o.h402 ?? keccak256(toHex(`invoice-${++h402Counter}-${Math.random()}`)),
      deadline: o.deadline ?? now + 3600n,
      nonce,
    };
    const enc = await fhevm.helpers.encryptUint64({
      value: amount,
      contractAddress: vault.address,
      userAddress: a.account.address,
    });
    const hash = await vault.write.spend(
      [k, intent, enc.externalEuint64 as Hex, enc.inputProof as Hex, encodeAbiParameters([{ type: 'bytes32' }], [o.salt ?? SALT])],
      { account: a.account, ...(o.gas ? { gas: o.gas } : {}) },
    );
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    const logs = await publicClient.getContractEvents({
      address: vault.address,
      abi: vault.abi,
      eventName: 'SpendSettled',
      fromBlock: receipt.blockNumber,
      toBlock: receipt.blockNumber,
    });
    const settledHandle = (logs[0] as unknown as { args: { settledHandle: Hex } }).args.settledHandle;
    return { receipt, settledHandle, intent };
  }

  async function isAllowed(handle: Hex, account: Address) {
    return publicClient.readContract({ address: LOCAL_ACL, abi: aclAbi, functionName: 'isAllowed', args: [handle, account] });
  }

  async function handles(k: Hex) {
    const [maxPerTx, dailyBudget, spent, frozen, softPaused] = (await vault.read.getPolicyHandles([k])) as unknown as Hex[];
    return { maxPerTx, dailyBudget, spent, frozen, softPaused };
  }

  /** Test-only cleartext read (bypasses ACL), used to assert state. */
  async function clear(k: Hex) {
    const h = await handles(k);
    return {
      maxPerTx: await fhevm.cleartextDb.readUint64({ euint64: h.maxPerTx }),
      dailyBudget: await fhevm.cleartextDb.readUint64({ euint64: h.dailyBudget }),
      spent: await fhevm.cleartextDb.readUint64({ euint64: h.spent }),
      frozen: await fhevm.cleartextDb.readBool({ ebool: h.frozen }),
      softPaused: await fhevm.cleartextDb.readBool({ ebool: h.softPaused }),
    };
  }

  async function readAmount(handle: Hex) {
    return fhevm.cleartextDb.readUint64({ euint64: handle });
  }

  return {
    connection,
    viem,
    fhevm,
    networkHelpers,
    publicClient,
    wallets: { deployer, owner, agent, merchant, merchant2, auditor, relayer, agent2, outsider },
    pk,
    token,
    verifier,
    vault,
    gate,
    sel,
    adminAuth,
    configure,
    allowVendor,
    spend,
    isAllowed,
    handles,
    clear,
    readAmount,
  };
}

export const SALT = keccak256(toHex('kerb-test-salt-merchant-1'));
export const ROOT = keccak256(toHex('policy-v1'));
export const K1 = keccak256(toHex('compartment-1'));
export const K2 = keccak256(toHex('compartment-2'));

/** Standard fixture: treasury funded with 1,000 cUSDC, K1 configured (L_tx 100, L_day 250), merchant allowlisted. */
export async function standard(opts: { maxPerTx?: bigint; daily?: bigint; cooldown?: number } = {}) {
  const f = await setup();
  const { wallets, token, vault, gate } = f;
  const owner = wallets.owner;
  await token.write.mintPlain([owner.account.address, 1_000_000_000n]);
  const until = Number(await f.networkHelpers.time.latest()) + 10 * 86400;
  await token.write.setOperator([vault.address, until], { account: owner.account });
  const dep = await f.fhevm.helpers.encryptUint64({
    value: 1_000_000_000n,
    contractAddress: vault.address,
    userAddress: owner.account.address,
  });
  await vault.write.depositTreasury([dep.externalEuint64 as Hex, dep.inputProof as Hex], { account: owner.account });

  const cfg = {
    agentSigner: wallets.agent.account.address,
    vendorGate: gate.address,
    vendorPolicyRoot: ROOT,
    minCooldownSec: opts.cooldown ?? 0,
  };
  await f.configure(K1, cfg, opts.maxPerTx ?? 100_000_000n, opts.daily ?? 250_000_000n);
  await f.allowVendor(K1, ROOT, wallets.merchant.account.address, 1, SALT);
  return { ...f, cfg };
}

/** Adapter-facing crypto backed by the Hardhat FHEVM plugin (mock). Same interfaces the Zama SDK backs in production. */
export function mockCrypto(fhevm: Awaited<ReturnType<typeof setup>>['fhevm'], user: Address) {
  return {
    encryptor: {
      async encryptU64(value: bigint, contractAddress: Address, userAddress: Address) {
        const r = await fhevm.helpers.encryptUint64({ value, contractAddress, userAddress });
        return { handle: r.externalEuint64 as Hex, inputProof: r.inputProof as Hex };
      },
    },
    decryptor: {
      decryptU64: (handle: Hex, contractAddress: Address) => fhevm.helpers.decryptUint64({ euint64: handle, contractAddress, userAddress: user }),
      decryptBool: (handle: Hex, contractAddress: Address) => fhevm.helpers.decryptBool({ ebool: handle, contractAddress, userAddress: user }),
    },
  };
}
