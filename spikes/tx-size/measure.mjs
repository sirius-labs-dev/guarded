// Guarded day-one spike: does [Jupiter route + Ed25519 verify + guard_begin + guard_end]
// fit in one v0 transaction (1232 bytes)? Builds the message only. Nothing is signed or sent.
//
// Data sources (all public, no keys): Jupiter lite API (quote + swap-instructions),
// GeckoTerminal trending pools (long-tail mints), Solana mainnet RPC (ALT contents, read-only).

import {
  AddressLookupTableAccount, Ed25519Program, Keypair, PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY, TransactionInstruction, TransactionMessage, VersionedTransaction,
} from '@solana/web3.js';

const RPC = process.env.RPC_URL || 'https://api.mainnet-beta.solana.com';
const JUP = 'https://lite-api.jup.ag/swap/v1';
const SOL = 'So11111111111111111111111111111111111111112';
const TOKEN_PROGRAM = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const ATA_PROGRAM = new PublicKey('ATokenGPvbdGVxr1b2hvZbsAqzpZ4Yf8HDKtAj2NMm4E');
const LIMIT = 1232;
const AMOUNT_LAMPORTS = 10_000_000; // 0.01 SOL
const ATTESTATION_BYTES = Number(process.env.ATTESTATION_BYTES || 80);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const user = Keypair.generate().publicKey;        // dummy payer, never funded
const guardProgram = Keypair.generate().publicKey; // stand-in for the guard program id
const attestor = Keypair.generate().publicKey;
const [rulesPda] = PublicKey.findProgramAddressSync([Buffer.from('rules'), user.toBuffer()], guardProgram);

// ---------- helpers ----------
async function getJson(url, init) {
  for (let i = 0; i < 4; i++) {
    const res = await fetch(url, init);
    if (res.status === 429) { await sleep(2000 * (i + 1)); continue; }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${res.status} ${url.split('?')[0]}: ${JSON.stringify(body).slice(0, 200)}`);
    return body;
  }
  throw new Error(`rate limited: ${url}`);
}

const toIx = (ix) => new TransactionInstruction({
  programId: new PublicKey(ix.programId),
  keys: ix.accounts.map((a) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })),
  data: Buffer.from(ix.data, 'base64'),
});

const altCache = new Map();
async function loadAlts(addresses) {
  const missing = addresses.filter((a) => !altCache.has(a));
  if (missing.length) {
    const r = await getJson(RPC, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [missing, { encoding: 'base64' }] }),
    });
    r.result.value.forEach((acc, i) => {
      if (!acc) return;
      altCache.set(missing[i], new AddressLookupTableAccount({
        key: new PublicKey(missing[i]),
        state: AddressLookupTableAccount.deserialize(Buffer.from(acc.data[0], 'base64')),
      }));
    });
  }
  return addresses.map((a) => altCache.get(a)).filter(Boolean);
}

const shortvecLen = (n) => (n < 0x80 ? 1 : n < 0x4000 ? 2 : 3);

// Exact v0 wire size, computed by hand so oversize messages can still be measured
// (web3.js serialize() throws past the packet limit).
function v0Size(msg) {
  const nSig = msg.header.numRequiredSignatures;
  let s = shortvecLen(nSig) + 64 * nSig;
  s += 1 + 3; // version prefix + header
  s += shortvecLen(msg.staticAccountKeys.length) + 32 * msg.staticAccountKeys.length;
  s += 32; // blockhash
  s += shortvecLen(msg.compiledInstructions.length);
  for (const ix of msg.compiledInstructions) {
    s += 1 + shortvecLen(ix.accountKeyIndexes.length) + ix.accountKeyIndexes.length;
    s += shortvecLen(ix.data.length) + ix.data.length;
  }
  s += shortvecLen(msg.addressTableLookups.length);
  for (const l of msg.addressTableLookups) {
    s += 32 + shortvecLen(l.writableIndexes.length) + l.writableIndexes.length
      + shortvecLen(l.readonlyIndexes.length) + l.readonlyIndexes.length;
  }
  return s;
}

// ---------- the guard instructions (layout stand-ins with realistic sizes) ----------
function ed25519Ix() {
  // attestation message: mint(32) + slot expiry(8) + price(8) + top10/poolAge/sellBuy/gtScore(~16) + raw-JSON hash prefix(16) = 80
  return Ed25519Program.createInstructionWithPublicKey({
    publicKey: attestor.toBytes(),
    message: Buffer.alloc(ATTESTATION_BYTES, 7),
    signature: Buffer.alloc(64, 9),
  });
}

function guardBeginIx(mint, vaults) {
  return new TransactionInstruction({
    programId: guardProgram,
    keys: [
      { pubkey: user, isSigner: true, isWritable: false },
      { pubkey: rulesPda, isSigner: false, isWritable: true }, // records pre-balances for guard_end
      { pubkey: mint, isSigner: false, isWritable: false },
      ...vaults.map((v) => ({ pubkey: v, isSigner: false, isWritable: false })),
      { pubkey: SYSVAR_INSTRUCTIONS_PUBKEY, isSigner: false, isWritable: false },
    ],
    data: Buffer.alloc(8 + 1), // discriminator + ed25519 ix index
  });
}

function guardEndIx(userOutAta) {
  return new TransactionInstruction({
    programId: guardProgram,
    keys: [
      { pubkey: user, isSigner: false, isWritable: false },
      { pubkey: rulesPda, isSigner: false, isWritable: true },
      { pubkey: userOutAta, isSigner: false, isWritable: false },
    ],
    data: Buffer.alloc(8), // discriminator; price + tolerance come from rules PDA / attestation
  });
}

const ata = (owner, mint) => PublicKey.findProgramAddressSync(
  [owner.toBuffer(), TOKEN_PROGRAM.toBuffer(), mint.toBuffer()], ATA_PROGRAM)[0];

// ---------- one measurement ----------
async function measure(mint, cfg) {
  const q = new URLSearchParams({
    inputMint: SOL, outputMint: mint, amount: String(AMOUNT_LAMPORTS), slippageBps: '300',
    onlyDirectRoutes: String(cfg.direct), restrictIntermediateTokens: 'true',
  });
  if (cfg.maxAccounts) q.set('maxAccounts', String(cfg.maxAccounts));
  const quote = await getJson(`${JUP}/quote?${q}`);
  await sleep(1100);
  const si = await getJson(`${JUP}/swap-instructions`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ quoteResponse: quote, userPublicKey: user.toBase58(), wrapAndUnwrapSol: true }),
  });
  await sleep(1100);

  const swapIx = toIx(si.swapInstruction);
  const vaults = swapIx.keys.filter((k) => k.isWritable && !k.isSigner).slice(-2).map((k) => k.pubkey);
  const alts = await loadAlts(si.addressLookupTableAddresses || []);
  const mintPk = new PublicKey(mint);

  const jupIxs = [
    ...(si.computeBudgetInstructions || []).map(toIx),
    ...(si.setupInstructions || []).map(toIx),
    swapIx,
    ...(si.cleanupInstruction ? [toIx(si.cleanupInstruction)] : []),
  ];
  const guarded = [
    ...(si.computeBudgetInstructions || []).map(toIx),
    ed25519Ix(),
    guardBeginIx(mintPk, vaults),
    ...(si.setupInstructions || []).map(toIx),
    swapIx,
    ...(si.cleanupInstruction ? [toIx(si.cleanupInstruction)] : []),
    guardEndIx(ata(user, mintPk)),
  ];

  const compile = (ixs) => new TransactionMessage({
    payerKey: user, recentBlockhash: PublicKey.default.toBase58(), instructions: ixs,
  }).compileToV0Message(alts);

  const base = compile(jupIxs);
  const full = compile(guarded);
  const size = v0Size(full);
  if (size <= LIMIT) { // cross-check the hand count against web3.js
    const real = new VersionedTransaction(full).serialize().length;
    if (real !== size) throw new Error(`size mismatch ${real} vs ${size}`);
  }
  return {
    hops: quote.routePlan.length,
    dexes: [...new Set(quote.routePlan.map((r) => r.swapInfo.label))].join('+'),
    alts: alts.length,
    jupOnly: v0Size(base),
    guarded: size,
    headroom: LIMIT - size,
    staticKeys: full.staticAccountKeys.length,
  };
}

// ---------- token set ----------
async function longTailMints(n) {
  const r = await getJson('https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=1');
  const skip = new Set([SOL, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
  const out = [];
  for (const p of r.data) {
    for (const rel of ['base_token', 'quote_token']) {
      const m = p.relationships[rel].data.id.replace(/^solana_/, '');
      if (!skip.has(m) && !out.some((o) => o.mint === m)) out.push({ mint: m, name: `${p.attributes.name} [${rel === 'base_token' ? 'base' : 'quote'} ${m.slice(0, 4)}]` });
    }
    if (out.length >= n) break;
  }
  return out.slice(0, n);
}

const CONFIGS = [
  { label: 'any route', direct: false },
  { label: 'any, maxAcc 32', direct: false, maxAccounts: 32 },
  { label: 'any, maxAcc 24', direct: false, maxAccounts: 24 },
  { label: 'direct only', direct: true },
];

const tokens = [
  { mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', name: 'BONK (control)' },
  ...(await longTailMints(Number(process.env.N_TOKENS || 5))),
];

const rows = [];
for (const t of tokens) {
  for (const cfg of CONFIGS) {
    try {
      const r = await measure(t.mint, cfg);
      rows.push({ token: t.name.slice(0, 24), cfg: cfg.label, ...r, fits: r.guarded <= LIMIT ? 'YES' : 'NO' });
    } catch (e) {
      rows.push({ token: t.name.slice(0, 24), cfg: cfg.label, error: e.message.slice(0, 90) });
    }
    console.error(`done: ${t.name} / ${cfg.label}`);
  }
}
console.table(rows);
console.log(JSON.stringify({ attestationBytes: ATTESTATION_BYTES, tokens, rows }, null, 2));
