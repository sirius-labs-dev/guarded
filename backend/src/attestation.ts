// The 80-byte attestation the guard program verifies. This is the one encoder: the
// attestor, the tests and the scripts all use it. Layout (little-endian), as in
// programs/guard/src/attestation.rs:
//
//   0..32   token mint
//   32..40  expiry slot (u64)
//   40..48  price numerator (u64): this many quote units ...
//   48..56  price denominator (u64): ... buy this many token units
//   56..58  top-10 holder share, basis points (u16). Unknown must be sent as 10000.
//   58..62  pool creation time, unix seconds (u32). 0 means unknown, and then no age rule can pass.
//   62      sell share of recent trades, percent (u8, informational)
//   63      GeckoTerminal score (u8, informational)
//   64..80  first 16 bytes of sha256(raw CoinGecko JSON), for off-chain audit

import { createHash } from 'node:crypto';

export const ATTESTATION_LEN = 80;

export type AttestationFields = {
  /** The 32 bytes of the token mint address. */
  mint: Uint8Array;
  expirySlot: number | bigint;
  priceNum: bigint;
  priceDen: bigint;
  top10Bps: number;
  poolCreatedAt: number;
  sellSharePct?: number;
  gtScore?: number;
  /** The raw CoinGecko response text the figures came from. */
  rawJson?: string;
};

/** First 16 bytes of sha256 over the raw CoinGecko response text. */
export function rawHash(rawJson: string): Buffer {
  return createHash('sha256').update(rawJson).digest().subarray(0, 16);
}

export function encodeAttestation(f: AttestationFields): Buffer {
  if (f.mint.length !== 32) throw new Error('mint must be 32 bytes');
  const b = Buffer.alloc(ATTESTATION_LEN);
  Buffer.from(f.mint).copy(b, 0);
  b.writeBigUInt64LE(BigInt(f.expirySlot), 32);
  b.writeBigUInt64LE(f.priceNum, 40);
  b.writeBigUInt64LE(f.priceDen, 48);
  b.writeUInt16LE(f.top10Bps, 56);
  b.writeUInt32LE(f.poolCreatedAt, 58);
  b.writeUInt8(f.sellSharePct ?? 0, 62);
  b.writeUInt8(f.gtScore ?? 0, 63);
  rawHash(f.rawJson ?? '').copy(b, 64);
  return b;
}

/**
 * A price in quote-per-whole-token (for example SOL per token) as the fraction the
 * attestation carries: `num` smallest quote units buy `den` smallest token units.
 */
export function priceFraction(price: number, tokenDecimals: number, quoteDecimals = 9): { num: bigint; den: bigint } {
  let scale = 0;
  while (price * 10 ** (quoteDecimals + scale) < 1e12 && tokenDecimals + scale < 18) scale++;
  return { num: BigInt(Math.round(price * 10 ** (quoteDecimals + scale))), den: 10n ** BigInt(tokenDecimals + scale) };
}
