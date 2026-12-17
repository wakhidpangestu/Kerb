import type { Address, Hex } from 'viem';

/** Encrypts a uint64 for (contract, user) and returns the external handle + input proof. */
export interface Encryptor {
  encryptU64(value: bigint, contractAddress: Address, userAddress: Address): Promise<{ handle: Hex; inputProof: Hex }>;
}

/** User-decrypts a euint64 handle the configured account has ACL on. */
export interface Decryptor {
  decryptU64(handle: Hex, contractAddress: Address): Promise<bigint>;
  decryptBool(handle: Hex, contractAddress: Address): Promise<boolean>;
}

/** Minimal structural view of ZamaSDK (@zama-fhe/sdk 3.9.x) that we use; verified against the SDK docs for v3.9.2. */
export interface ZamaSdkLike {
  encrypt(args: {
    values: { value: bigint; type: 'euint64' }[];
    contractAddress: Address;
    userAddress: Address;
  }): Promise<{ encryptedValues: readonly (Hex | Uint8Array)[]; inputProof: Hex | Uint8Array }>;
  decryption: {
    decryptValues(inputs: { encryptedValue: Hex; contractAddress: Address }[]): Promise<Record<string, bigint | boolean | string>>;
  };
}

/** Case-insensitive lookup of a handle in the SDK's decrypt result record. */
export function pickHandle<T>(record: Record<string, T>, handle: Hex): T | undefined {
  const want = handle.toLowerCase();
  for (const [k, v] of Object.entries(record)) if (k.toLowerCase() === want) return v;
  return undefined;
}

const toHex = (v: Hex | Uint8Array): Hex => (typeof v === 'string' ? v : (`0x${Buffer.from(v).toString('hex')}` as Hex));

export function zamaEncryptor(sdk: ZamaSdkLike): Encryptor {
  return {
    async encryptU64(value, contractAddress, userAddress) {
      const r = await sdk.encrypt({ values: [{ value, type: 'euint64' }], contractAddress, userAddress });
      return { handle: toHex(r.encryptedValues[0]!), inputProof: toHex(r.inputProof) };
    },
  };
}

export function zamaDecryptor(sdk: ZamaSdkLike): Decryptor {
  return {
    async decryptU64(handle, contractAddress) {
      const r = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress }]);
      const v = pickHandle(r, handle);
      if (typeof v !== 'bigint') throw new Error('decryption returned no uint64 for handle');
      return v;
    },
    async decryptBool(handle, contractAddress) {
      const r = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress }]);
      const v = pickHandle(r, handle);
      if (typeof v !== 'boolean') throw new Error('decryption returned no bool for handle');
      return v;
    },
  };
}
