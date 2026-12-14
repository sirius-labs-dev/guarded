// The attestor: turns CoinGecko's figures for a token into the signed 80-byte snapshot
// the guard program checks. It is a receipt for what the user was shown, not an oracle:
// - the user's own rules account names the key that may sign it;
// - everything that can be read on-chain (authorities, extensions, reserve, executed
//   price) is read on-chain by the program and is not taken from here;
// - the snapshot carries a hash of the raw CoinGecko responses, which are returned
//   next to it so anyone can check the figures;
// - it expires after a few dozen seconds.

import { sign } from 'node:crypto';

import { encodeAttestation, priceFraction, rawHash } from './attestation.js';
import { decodeBase58 } from './base58.js';
import { ATTRIBUTION, attestor, config, HttpError, type Cluster } from './config.js';
import { getSlot } from './solana.js';
import { loadToken, poolPrice } from './token.js';

export type AttestRequest = {
  /** The token whose CoinGecko data is attested. */
  mint: string;
  /** The pool the trade will go through; defaults to the token's largest SOL pool. */
  pool?: string;
  cluster: Cluster;
  /**
   * The mint written into the snapshot when it is not `mint` itself. Callers must only
   * set this for a devnet stand-in of `mint`; the HTTP layer does not expose it.
   */
  attestedMint?: string;
};

export async function attest(request: AttestRequest) {
  const signer = attestor(request.cluster);
  if (!signer) throw new HttpError(503, `no attestor key is configured for ${request.cluster}`);

  const data = await loadToken(request.mint, request.pool);
  if (!data.pool || !data.side) throw new HttpError(404, 'this token has no SOL pool on CoinGecko, so there is nothing to attest');
  const token = data.info.json.data.attributes;
  const pool = data.pool.json.data.attributes;

  const quoted = poolPrice(data);
  if (!quoted) throw new HttpError(502, 'CoinGecko has no usable price for this pool');
  const { priceSol, decimals } = quoted;
  const price = priceFraction(priceSol, decimals);
  if (price.num <= 0n) throw new HttpError(502, 'the price is too small to attest');

  // Unknown values are encoded so that a rule on them cannot pass.
  const top10 = Number(token.holders?.distribution_percentage?.top_10);
  const top10Bps = Number.isFinite(top10) ? Math.min(10_000, Math.max(0, Math.round(top10 * 100))) : 10_000;
  const created = Date.parse(pool.pool_created_at ?? '');
  const poolCreatedAt = Number.isFinite(created) ? Math.floor(created / 1000) : 0;

  const h1 = pool.transactions?.h1;
  const trades = h1 ? Number(h1.buys) + Number(h1.sells) : 0;
  // Same rule as the report's check: fewer than 10 trades in the hour is too few to judge.
  const sellSharePct = trades >= 10 ? Math.round((Number(h1.sells) / trades) * 100) : 0;
  const gtScore = Math.min(100, Math.max(0, Math.round(Number(token.gt_score) || 0)));

  // The hash covers the two raw response bodies, joined by a line break.
  const raw = [data.info, data.pool].map((r) => ({ path: r.path, body: r.text }));
  const rawJson = raw.map((r) => r.body).join('\n');

  const slot = await getSlot(request.cluster);
  const expirySlot = slot + config.attestationTtlSlots();
  const attestedMint = request.attestedMint ?? request.mint;
  const message = encodeAttestation({
    mint: decodeBase58(attestedMint),
    expirySlot,
    priceNum: price.num,
    priceDen: price.den,
    top10Bps,
    poolCreatedAt,
    sellSharePct,
    gtScore,
    rawJson,
  });
  const signature = sign(null, message, signer.key);

  return {
    cluster: request.cluster,
    /** The mint inside the snapshot: the token the transaction may trade. */
    mint: attestedMint,
    /** The token the CoinGecko data belongs to. */
    dataMint: request.mint,
    pool: data.poolAddress,
    /** The key that signed. It must equal the attestor in the user's rules account. */
    attestor: signer.address,
    /** The 80-byte snapshot and its Ed25519 signature, base64. */
    message: message.toString('base64'),
    signature: signature.toString('base64'),
    /** The token's decimals, so that amounts in the snapshot's price can be shown. */
    decimals,
    fields: {
      slot,
      expirySlot,
      priceNum: price.num.toString(),
      priceDen: price.den.toString(),
      priceSol,
      top10Bps,
      poolCreatedAt,
      sellSharePct,
      gtScore,
      rawHash: rawHash(rawJson).toString('hex'),
    },
    /** The CoinGecko responses the figures came from. sha256(bodies joined by "\n") starts with rawHash. */
    raw,
    attribution: ATTRIBUTION,
  };
}

export type Attestation = Awaited<ReturnType<typeof attest>>;
