// Everything the backend reads from the environment. Secrets are only ever read here.

import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';

import { decodeBase58, encodeBase58 } from './base58.js';

export type Cluster = 'mainnet' | 'devnet';
export const CLUSTERS: Cluster[] = ['mainnet', 'devnet'];

export const WSOL = 'So11111111111111111111111111111111111111112';
export const ATTRIBUTION = 'Powered by CoinGecko API';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export const config = {
  coingeckoBase: () => env('COINGECKO_BASE_URL') ?? 'https://pro-api.coingecko.com/api/v3',
  coingeckoStream: () => env('COINGECKO_STREAM_URL') ?? 'wss://stream.coingecko.com/v1',
  rpcUrl: (cluster: Cluster) =>
    cluster === 'mainnet'
      ? (env('SOLANA_RPC_MAINNET') ?? 'https://api.mainnet-beta.solana.com')
      : (env('SOLANA_RPC_DEVNET') ?? 'https://api.devnet.solana.com'),
  /** How long an attestation stays valid, in slots (about 0.4 s each). */
  attestationTtlSlots: () => Number(env('ATTESTATION_TTL_SLOTS') ?? 150),
  storePath: () => env('WATCH_STORE_FILE') ?? '.data/store.json',
  /** Jupiter's quote API, used for the price a swap would get. */
  jupiterBase: () => env('JUPITER_API_URL') ?? 'https://lite-api.jup.ag/swap/v1',
  /** Judge mode (devnet): the key that mints the demo tokens and pays the faucet. */
  judgeOperatorSecret: () => env('JUDGE_OPERATOR_SECRET'),
};

export function coingeckoKey(): string {
  const key = env('COINGECKO_API_KEY');
  if (!key) throw new HttpError(503, 'the backend has no CoinGecko key configured');
  return key;
}

// ---------------------------------------------------------------- attestor keys

const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex');

/** Accepts a Solana keypair file's content (JSON array), base58 or hex; 64 or 32 bytes. */
export function parseSecret(text: string): Uint8Array {
  let bytes: Uint8Array;
  if (text.startsWith('[')) bytes = Uint8Array.from(JSON.parse(text));
  else if (/^[0-9a-fA-F]{64}$|^[0-9a-fA-F]{128}$/.test(text)) bytes = Buffer.from(text, 'hex');
  else bytes = decodeBase58(text);
  if (bytes.length !== 64 && bytes.length !== 32) throw new Error('an attestor secret must be 32 or 64 bytes');
  return bytes.subarray(0, 32);
}

export type Attestor = { key: KeyObject; address: string; publicKey: Uint8Array };
const attestors = new Map<Cluster, Attestor | null>();

/** The signing key for a cluster, from ATTESTOR_SECRET_MAINNET / ATTESTOR_SECRET_DEVNET. */
export function attestor(cluster: Cluster): Attestor | null {
  if (!attestors.has(cluster)) {
    const secret = env(`ATTESTOR_SECRET_${cluster.toUpperCase()}`);
    if (!secret) {
      attestors.set(cluster, null);
    } else {
      const key = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, parseSecret(secret)]), format: 'der', type: 'pkcs8' });
      const publicKey = Uint8Array.from(createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(-32));
      attestors.set(cluster, { key, publicKey, address: encodeBase58(publicKey) });
    }
  }
  return attestors.get(cluster) ?? null;
}
