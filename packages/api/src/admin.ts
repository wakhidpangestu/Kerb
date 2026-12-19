import {
  BaseError,
  ContractFunctionRevertedError,
  encodeAbiParameters,
  getAbiItem,
  keccak256,
  toFunctionSelector,
  type Account,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type Transport,
  type WalletClient,
} from 'viem';
import { z } from 'zod';

import { KerbVaultAbi } from '../../adapter/src/abi/KerbVault.ts';
import { SerialQueue } from '../../adapter/src/nonceQueue.ts';

const bytes32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/).transform((v) => v as Hex);
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/).transform((v) => v as Address);
const hexData = z.string().regex(/^0x([0-9a-fA-F]{2})*$/).max(65_536).transform((v) => v as Hex);
const uint = z.union([z.string().regex(/^[0-9]{1,78}$/), z.number().int().min(0)]).transform((v) => BigInt(v));

/** Every owner action KerbVault exposes. Each is authorised on-chain by the owner's Passkey, never by the relayer. */
export const AdminOp = z.discriminatedUnion('op', [
  z.object({ op: z.literal('unfreezeSession'), k: bytes32 }).strict(),
  z.object({ op: z.literal('setEmergencyPause'), paused: z.boolean() }).strict(),
  z.object({ op: z.literal('grantAuditorAccess'), k: bytes32, auditor: address }).strict(),
  z.object({ op: z.literal('rotatePasskey'), qx: bytes32, qy: bytes32 }).strict(),
  z
    .object({ op: z.literal('setVendorCommitments'), gate: address, policyRoot: bytes32, commitments: z.array(bytes32).min(1).max(256), allowed: z.boolean() })
    .strict(),
  z
    .object({
      op: z.literal('configureSession'),
      k: bytes32,
      cfg: z.object({ agentSigner: address, vendorGate: address, vendorPolicyRoot: bytes32, minCooldownSec: z.number().int().min(0).max(4_294_967_295) }).strict(),
      extMaxPerTx: bytes32,
      extDailyBudget: bytes32,
      inputProof: hexData,
    })
    .strict(),
]);
export type AdminOp = z.infer<typeof AdminOp>;

export const PasskeyProof = z
  .object({
    auth: z
      .object({
        r: bytes32,
        s: bytes32,
        challengeIndex: uint,
        typeIndex: uint,
        authenticatorData: hexData,
        clientDataJSON: z.string().max(4_096),
      })
      .strict(),
    originIndex: uint,
  })
  .strict();
export type PasskeyProof = z.infer<typeof PasskeyProof>;

export const SubmitBody = z.object({ action: AdminOp, passkey: PasskeyProof }).strict();

const SESSION_CFG = {
  type: 'tuple',
  components: [
    { name: 'agentSigner', type: 'address' },
    { name: 'vendorGate', type: 'address' },
    { name: 'vendorPolicyRoot', type: 'bytes32' },
    { name: 'minCooldownSec', type: 'uint32' },
  ],
} as const;

/** paramsHash exactly as KerbVault computes it for each selector. */
export function paramsHashOf(a: AdminOp): Hex {
  switch (a.op) {
    case 'unfreezeSession':
      return keccak256(encodeAbiParameters([{ type: 'bytes32' }], [a.k]));
    case 'setEmergencyPause':
      return keccak256(encodeAbiParameters([{ type: 'bool' }], [a.paused]));
    case 'grantAuditorAccess':
      return keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'address' }], [a.k, a.auditor]));
    case 'rotatePasskey':
      return keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'bytes32' }], [a.qx, a.qy]));
    case 'setVendorCommitments':
      return keccak256(
        encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }, { type: 'bytes32[]' }, { type: 'bool' }], [a.gate, a.policyRoot, a.commitments, a.allowed]),
      );
    case 'configureSession':
      return keccak256(
        encodeAbiParameters([{ type: 'bytes32' }, SESSION_CFG, { type: 'bytes32' }, { type: 'bytes32' }], [a.k, a.cfg, a.extMaxPerTx, a.extDailyBudget]),
      );
  }
}

export function selectorOf(op: AdminOp['op']): Hex {
  return toFunctionSelector(getAbiItem({ abi: KerbVaultAbi, name: op }) as never);
}

function argsOf(a: AdminOp, p: PasskeyProof): readonly unknown[] {
  switch (a.op) {
    case 'unfreezeSession':
      return [a.k, p];
    case 'setEmergencyPause':
      return [a.paused, p];
    case 'grantAuditorAccess':
      return [a.k, a.auditor, p];
    case 'rotatePasskey':
      return [a.qx, a.qy, p];
    case 'setVendorCommitments':
      return [a.gate, a.policyRoot, a.commitments, a.allowed, p];
    case 'configureSession':
      return [a.k, a.cfg, a.extMaxPerTx, a.extDailyBudget, a.inputProof, p];
  }
}

export class AdminError extends Error {
  readonly code: 'PASSKEY_INVALID' | 'REVERTED' | 'TX_FAILED';
  readonly txHash: Hex | undefined;
  constructor(code: AdminError['code'], txHash?: Hex) {
    super(code);
    this.code = code;
    this.txHash = txHash;
  }
}

export interface AdminRelayOptions {
  publicClient: PublicClient;
  /** Gas-only relayer key. It cannot authorise anything: every action needs the owner's Passkey assertion. */
  walletClient: WalletClient<Transport, Chain, Account>;
  vault: Address;
  receiptTimeoutMs?: number;
}

/**
 * Write path for the owner: builds the Passkey challenge for an action, then relays the signed action as a tx
 * paid by the relayer (gas sponsorship for admin actions). Simulates first, so a stale adminNonce or a bad
 * assertion costs no gas. Never sees caps in plaintext: configureSession takes ciphertext handles + input proof
 * encrypted by the owner for `userAddress = relayer` (FHE.fromExternal binds the proof to msg.sender).
 */
export class AdminRelay {
  private readonly o: AdminRelayOptions;
  private readonly queue = new SerialQueue();

  constructor(o: AdminRelayOptions) {
    this.o = o;
  }

  get relayer(): Address {
    return this.o.walletClient.account.address;
  }

  private read<T>(functionName: string, args: readonly unknown[] = []): Promise<T> {
    return this.o.publicClient.readContract({ address: this.o.vault, abi: KerbVaultAbi, functionName: functionName as never, args: args as never }) as Promise<T>;
  }

  async info() {
    const [adminNonce, passkeyX, passkeyY, emergencyPaused] = await Promise.all([
      this.read<bigint>('adminNonce'),
      this.read<Hex>('passkeyX'),
      this.read<Hex>('passkeyY'),
      this.read<boolean>('emergencyPaused'),
    ]);
    return { vault: this.o.vault, relayer: this.relayer, adminNonce: adminNonce.toString(), passkey: { qx: passkeyX, qy: passkeyY }, emergencyPaused };
  }

  /** The 32-byte challenge the owner's authenticator must sign (WebAuthn `challenge`, base64url of these bytes). */
  async prepare(a: AdminOp) {
    const selector = selectorOf(a.op);
    const paramsHash = paramsHashOf(a);
    const [challenge, adminNonce] = await Promise.all([this.read<Hex>('adminChallenge', [selector, paramsHash]), this.read<bigint>('adminNonce')]);
    return { op: a.op, selector, paramsHash, adminNonce: adminNonce.toString(), challenge };
  }

  async submit(a: AdminOp, p: PasskeyProof): Promise<{ txHash: Hex; blockNumber: string; gasUsed: string }> {
    return this.queue.run(this.relayer, async () => {
      const base = {
        address: this.o.vault,
        abi: KerbVaultAbi,
        functionName: a.op,
        args: argsOf(a, p),
        account: this.o.walletClient.account,
      } as const;
      try {
        await this.o.publicClient.simulateContract(base as never);
      } catch (e) {
        throw new AdminError(revertName(e) === 'PasskeyInvalid' ? 'PASSKEY_INVALID' : 'REVERTED');
      }
      let txHash: Hex;
      try {
        txHash = await this.o.walletClient.writeContract({ ...base, chain: this.o.walletClient.chain } as never);
      } catch {
        throw new AdminError('TX_FAILED');
      }
      const r = await this.o.publicClient.waitForTransactionReceipt({ hash: txHash, timeout: this.o.receiptTimeoutMs ?? 180_000 }).catch(() => undefined);
      if (!r) throw new AdminError('TX_FAILED', txHash);
      if (r.status !== 'success') throw new AdminError('REVERTED', txHash);
      return { txHash, blockNumber: r.blockNumber.toString(), gasUsed: r.gasUsed.toString() };
    });
  }
}

function revertName(e: unknown): string | undefined {
  if (!(e instanceof BaseError)) return undefined;
  const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
  return r instanceof ContractFunctionRevertedError ? r.data?.errorName : undefined;
}
