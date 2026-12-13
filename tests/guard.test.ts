// Localnet tests for the guard program. Run with `npm run program:test`.
//
// The swap between guard_begin and guard_end is a stand-in: two plain token transfers
// (the user pays wrapped SOL into the pool's quote vault, the pool pays tokens out).
// The guard never looks at the swap itself, only at vault state before it and at the
// user's balance changes after it, so any swap program is equivalent for these tests.

import * as anchor from '@coral-xyz/anchor';
import { BN, Program } from '@coral-xyz/anchor';
import {
  AuthorityType,
  ExtensionType,
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAccount,
  createInitializeMintInstruction,
  createInitializePermanentDelegateInstruction,
  createInitializeTransferFeeConfigInstruction,
  createInitializeTransferHookInstruction,
  createMint,
  createTransferCheckedInstruction,
  createWrappedNativeAccount,
  getAccount,
  getMintLen,
  mintTo,
  setAuthority,
} from '@solana/spl-token';
import {
  Connection,
  Ed25519Program,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from '@solana/web3.js';
import { assert } from 'chai';
import { createHash } from 'crypto';
import { mkdirSync, writeFileSync } from 'fs';

import type { Guard } from '../target/types/guard';

const provider = anchor.AnchorProvider.env();
const connection = new Connection(provider.connection.rpcEndpoint, 'confirmed');
anchor.setProvider(new anchor.AnchorProvider(connection, provider.wallet, { commitment: 'confirmed' }));
const program = anchor.workspace.guard as Program<Guard>;
const payer = (provider.wallet as anchor.Wallet).payer;

const TOKEN_DECIMALS = 6;
const SOL = BigInt(LAMPORTS_PER_SOL);
const DAY = 86_400;

// Attested price used throughout: 1,000,000 lamports buy 1,000,000,000 token units.
const PRICE_NUM = 1_000_000n;
const PRICE_DEN = 1_000_000_000n;
const SPEND = 10_000_000n; // 0.01 SOL
const FAIR_RECEIVE = (SPEND * PRICE_DEN) / PRICE_NUM;

const DEFAULT_RULES = {
  minLiquidity: new BN((10n * SOL).toString()), // 10 SOL on the quote side
  minPoolAgeSecs: DAY,
  maxTop10Bps: 5_000,
  maxPriceDeviationBps: 500,
  maxExitSlippageBps: 1_500,
};

type Token = {
  mint: PublicKey;
  programId: PublicKey;
  poolAuthority: Keypair;
  baseVault: PublicKey;
  quoteVault: PublicKey;
  userBase: PublicKey;
};

const user = Keypair.generate();
const attestor = Keypair.generate();
let userQuote: PublicKey;
let rules: PublicKey;
let good: Token;

const report: { computeUnits: Record<string, number>; passed: string[] } = { computeUnits: {}, passed: [] };

// ---------------------------------------------------------------- helpers

function rulesPda(owner: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from('rules'), owner.toBuffer()], program.programId)[0];
}

function rulesParams(overrides: Partial<typeof DEFAULT_RULES & { attestor: PublicKey; quoteMint: PublicKey }> = {}) {
  return { attestor: attestor.publicKey, quoteMint: NATIVE_MINT, ...DEFAULT_RULES, ...overrides };
}

async function setRules(overrides: Parameters<typeof rulesParams>[0] = {}) {
  await program.methods
    .updateRules(rulesParams(overrides))
    .accountsStrict({ user: user.publicKey, rules })
    .signers([user])
    .rpc();
}

/** A token with its own pool: a base vault holding supply and a quote vault holding wrapped SOL. */
async function createToken(
  opts: { programId?: PublicKey; keepMintAuthority?: boolean; freezeAuthority?: boolean; quoteReserveSol?: bigint } = {},
): Promise<Token> {
  const programId = opts.programId ?? TOKEN_PROGRAM_ID;
  const mint = await createMint(
    connection,
    payer,
    payer.publicKey,
    opts.freezeAuthority ? payer.publicKey : null,
    TOKEN_DECIMALS,
    undefined,
    undefined,
    programId,
  );
  const poolAuthority = Keypair.generate();
  const baseVault = await createAccount(connection, payer, mint, poolAuthority.publicKey, Keypair.generate(), undefined, programId);
  await mintTo(connection, payer, mint, baseVault, payer, 1_000_000_000_000n, [], undefined, programId);
  const userBase = await createAccount(connection, payer, mint, user.publicKey, Keypair.generate(), undefined, programId);
  if (!opts.keepMintAuthority) {
    await setAuthority(connection, payer, mint, payer, AuthorityType.MintTokens, null, [], undefined, programId);
  }
  const quoteVault = await createWrappedNativeAccount(
    connection,
    payer,
    poolAuthority.publicKey,
    (opts.quoteReserveSol ?? 20n) * SOL,
    Keypair.generate(),
  );
  return { mint, programId, poolAuthority, baseVault, quoteVault, userBase };
}

/** Two token accounts that pass every vault check but are not the pool the swap uses. */
async function createDecoyVaults(token: Token, quoteSol: bigint, baseAmount = 0n) {
  const authority = Keypair.generate();
  const baseVault = await createAccount(connection, payer, token.mint, authority.publicKey, Keypair.generate(), undefined, token.programId);
  if (baseAmount > 0n) {
    await sendAndConfirmTransaction(
      connection,
      new Transaction().add(
        createTransferCheckedInstruction(token.baseVault, token.mint, baseVault, token.poolAuthority.publicKey, baseAmount, TOKEN_DECIMALS, [], token.programId),
      ),
      [payer, token.poolAuthority],
    );
  }
  const quoteVault = await createWrappedNativeAccount(connection, payer, authority.publicKey, quoteSol * SOL, Keypair.generate());
  return { authority, baseVault, quoteVault };
}

/** A Token-2022 mint with one extension and no mint or freeze authority. It has no pool. */
async function createToken2022WithExtension(kind: 'permanentDelegate' | 'transferHook' | 'transferFee'): Promise<PublicKey> {
  const mint = Keypair.generate();
  const extension = {
    permanentDelegate: ExtensionType.PermanentDelegate,
    transferHook: ExtensionType.TransferHook,
    transferFee: ExtensionType.TransferFeeConfig,
  }[kind];
  const space = getMintLen([extension]);
  const extensionIx = {
    permanentDelegate: () =>
      createInitializePermanentDelegateInstruction(mint.publicKey, Keypair.generate().publicKey, TOKEN_2022_PROGRAM_ID),
    transferHook: () =>
      createInitializeTransferHookInstruction(mint.publicKey, payer.publicKey, Keypair.generate().publicKey, TOKEN_2022_PROGRAM_ID),
    transferFee: () =>
      createInitializeTransferFeeConfigInstruction(mint.publicKey, payer.publicKey, payer.publicKey, 500, 1_000_000_000n, TOKEN_2022_PROGRAM_ID),
  }[kind]();
  const tx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: mint.publicKey,
      space,
      lamports: await connection.getMinimumBalanceForRentExemption(space),
      programId: TOKEN_2022_PROGRAM_ID,
    }),
    extensionIx,
    createInitializeMintInstruction(mint.publicKey, TOKEN_DECIMALS, payer.publicKey, null, TOKEN_2022_PROGRAM_ID),
  );
  await sendAndConfirmTransaction(connection, tx, [payer, mint]);
  await setAuthority(connection, payer, mint.publicKey, payer, AuthorityType.MintTokens, null, [], undefined, TOKEN_2022_PROGRAM_ID);
  return mint.publicKey;
}

type AttestationFields = {
  mint: PublicKey;
  expirySlot: number;
  priceNum?: bigint;
  priceDen?: bigint;
  top10Bps?: number;
  poolCreatedAt?: number;
};

/** The 80-byte message. Layout is documented in programs/guard/src/attestation.rs. */
function buildAttestation(f: AttestationFields): Buffer {
  const b = Buffer.alloc(80);
  f.mint.toBuffer().copy(b, 0);
  b.writeBigUInt64LE(BigInt(f.expirySlot), 32);
  b.writeBigUInt64LE(f.priceNum ?? PRICE_NUM, 40);
  b.writeBigUInt64LE(f.priceDen ?? PRICE_DEN, 48);
  b.writeUInt16LE(f.top10Bps ?? 2_500, 56);
  b.writeUInt32LE(f.poolCreatedAt ?? Math.floor(Date.now() / 1000) - 30 * DAY, 58);
  b.writeUInt8(40, 62); // sell share of recent trades, percent
  b.writeUInt8(72, 63); // GeckoTerminal score
  createHash('sha256').update('raw CoinGecko JSON would go here').digest().copy(b, 64, 0, 16);
  return b;
}

type BuyOptions = {
  token: Token;
  /** Overrides for the attestation fields. */
  attest?: Partial<AttestationFields>;
  /** Slots until the attestation expires; negative means already expired. */
  expiresIn?: number;
  signer?: Keypair;
  /** Replaces the single Ed25519 instruction placed directly before guard_begin. */
  before?: TransactionInstruction[];
  receive?: bigint;
  spend?: bigint;
  /** Replaces the two stand-in swap transfers. */
  swap?: TransactionInstruction[];
  withoutGuardEnd?: boolean;
  beginAccounts?: Partial<Record<'mint' | 'poolBaseVault' | 'poolQuoteVault' | 'userBaseAccount' | 'userQuoteAccount', PublicKey>>;
  endAccounts?: Partial<Record<'userBaseAccount' | 'userQuoteAccount' | 'poolBaseVault' | 'poolQuoteVault', PublicKey>>;
  extraSigners?: Keypair[];
};

async function attestationIx(o: Pick<BuyOptions, 'token' | 'attest' | 'expiresIn' | 'signer'>, message?: Buffer) {
  const slot = await connection.getSlot('confirmed');
  return Ed25519Program.createInstructionWithPrivateKey({
    privateKey: (o.signer ?? attestor).secretKey,
    message: message ?? buildAttestation({ mint: o.token.mint, expirySlot: slot + (o.expiresIn ?? 150), ...o.attest }),
  });
}

function swapLeg(token: Token, spend: bigint, receive: bigint): TransactionInstruction[] {
  return [
    createTransferCheckedInstruction(userQuote, NATIVE_MINT, token.quoteVault, user.publicKey, spend, 9),
    createTransferCheckedInstruction(
      token.baseVault,
      token.mint,
      token.userBase,
      token.poolAuthority.publicKey,
      receive,
      TOKEN_DECIMALS,
      [],
      token.programId,
    ),
  ];
}

async function guardBeginIx(token: Token, overrides: BuyOptions['beginAccounts'] = {}) {
  return program.methods
    .guardBegin()
    .accountsStrict({
      user: user.publicKey,
      rules,
      mint: token.mint,
      poolBaseVault: token.baseVault,
      poolQuoteVault: token.quoteVault,
      userBaseAccount: token.userBase,
      userQuoteAccount: userQuote,
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
      ...overrides,
    })
    .instruction();
}

async function guardEndIx(token: Token, overrides: BuyOptions['endAccounts'] = {}) {
  return program.methods
    .guardEnd()
    .accountsStrict({
      rules,
      userBaseAccount: token.userBase,
      userQuoteAccount: userQuote,
      poolBaseVault: token.baseVault,
      poolQuoteVault: token.quoteVault,
      ...overrides,
    })
    .instruction();
}

// ---- guarded exit (sell) ----

type ExitOptions = Pick<BuyOptions, 'token' | 'attest' | 'expiresIn' | 'signer' | 'before'> & {
  sell?: bigint;
  proceeds?: bigint;
  /** Replaces exit_end, to test mismatched begin/end pairs. */
  closeWith?: TransactionInstruction[];
};

const SELL = 1_000_000_000n; // token units
const FAIR_PROCEEDS = (SELL * PRICE_NUM) / PRICE_DEN;

/** Stand-in for a sell: the user pays tokens into the pool, the pool pays wrapped SOL out. */
function exitLeg(token: Token, sell: bigint, proceeds: bigint): TransactionInstruction[] {
  return [
    createTransferCheckedInstruction(token.userBase, token.mint, token.baseVault, user.publicKey, sell, TOKEN_DECIMALS, [], token.programId),
    createTransferCheckedInstruction(token.quoteVault, NATIVE_MINT, userQuote, token.poolAuthority.publicKey, proceeds, 9),
  ];
}

async function exitBeginIx(token: Token) {
  return program.methods
    .exitBegin()
    .accountsStrict({
      user: user.publicKey,
      rules,
      userBaseAccount: token.userBase,
      userQuoteAccount: userQuote,
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
    })
    .instruction();
}

async function exitEndIx(token: Token) {
  return program.methods
    .exitEnd()
    .accountsStrict({ rules, userBaseAccount: token.userBase, userQuoteAccount: userQuote })
    .instruction();
}

/** One transaction: [Ed25519 verify] exit_begin [swap] exit_end. Returns the signature. */
async function guardedExit(o: ExitOptions): Promise<string> {
  const instructions = [
    ...(o.before ?? [await attestationIx(o)]),
    await exitBeginIx(o.token),
    ...exitLeg(o.token, o.sell ?? SELL, o.proceeds ?? FAIR_PROCEEDS),
    ...(o.closeWith ?? [await exitEndIx(o.token)]),
  ];
  return sendAndConfirmTransaction(connection, new Transaction().add(...instructions), [user, o.token.poolAuthority]);
}

/** One transaction: [Ed25519 verify] guard_begin [swap] guard_end. Returns the signature. */
async function guardedBuy(o: BuyOptions): Promise<string> {
  const swap = o.swap ?? swapLeg(o.token, o.spend ?? SPEND, o.receive ?? FAIR_RECEIVE);
  const instructions = [
    ...(o.before ?? [await attestationIx(o)]),
    await guardBeginIx(o.token, o.beginAccounts),
    ...swap,
    ...(o.withoutGuardEnd ? [] : [await guardEndIx(o.token, o.endAccounts)]),
  ];
  const tx = new Transaction().add(...instructions);
  const signers = [user, ...(o.swap ? [] : [o.token.poolAuthority]), ...(o.extraSigners ?? [])];
  return sendAndConfirmTransaction(connection, tx, signers);
}

async function failureText(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (e: any) {
    let logs: string[] = e.logs ?? e.transactionLogs ?? [];
    if (!logs.length && typeof e.getLogs === 'function') logs = (await e.getLogs(connection).catch(() => [])) ?? [];
    return [String(e.message), ...logs].join('\n');
  }
  return '';
}

/** Asserts the transaction is refused on-chain with exactly this guard error. */
async function expectReject(promise: Promise<unknown>, errorName: string) {
  const text = await failureText(promise);
  assert.isNotEmpty(text, `expected ${errorName}, but the transaction succeeded`);
  assert.include(text, `Error Code: ${errorName}.`, `expected ${errorName}, got:\n${text}`);
  const code = program.idl.errors.find((e) => e.name.toLowerCase() === errorName.toLowerCase())?.code;
  assert.include(text, `Error Number: ${code}.`);
  report.passed.push(errorName);
}

async function balances(token: Token) {
  const amount = async (address: PublicKey, programId = TOKEN_PROGRAM_ID) =>
    (await getAccount(connection, address, 'confirmed', programId)).amount;
  return {
    userBase: await amount(token.userBase, token.programId),
    userQuote: await amount(userQuote),
    vaultBase: await amount(token.baseVault, token.programId),
    vaultQuote: await amount(token.quoteVault),
  };
}

async function guardComputeUnits(signature: string): Promise<number[]> {
  const tx = await connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
  const marker = `Program ${program.programId.toBase58()} consumed `;
  return (tx?.meta?.logMessages ?? []).filter((l) => l.startsWith(marker)).map((l) => Number(l.slice(marker.length).split(' ')[0]));
}

// ---------------------------------------------------------------- tests

describe('guard program', () => {
  before(async () => {
    await sendAndConfirmTransaction(
      connection,
      new Transaction().add(
        SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: user.publicKey, lamports: 10n * SOL }),
      ),
      [payer],
    );
    userQuote = await createWrappedNativeAccount(connection, payer, user.publicKey, 2n * SOL, Keypair.generate());
    rules = rulesPda(user.publicKey);
    good = await createToken();
  });

  after(() => {
    mkdirSync('target', { recursive: true });
    writeFileSync('target/guard-test-report.json', JSON.stringify(report, null, 2));
    console.log('\n    compute units:', JSON.stringify(report.computeUnits));
  });

  describe('rules account', () => {
    it('creates the rules account for the user', async () => {
      await program.methods
        .initRules(rulesParams())
        .accountsStrict({ user: user.publicKey, rules, systemProgram: SystemProgram.programId })
        .signers([user])
        .rpc();
      const account = await program.account.rules.fetch(rules);
      assert.isTrue(account.owner.equals(user.publicKey));
      assert.isTrue(account.attestor.equals(attestor.publicKey));
      assert.isTrue(account.quoteMint.equals(NATIVE_MINT));
      assert.equal(account.minLiquidity.toString(), (10n * SOL).toString());
      assert.equal(account.minPoolAgeSecs, DAY);
      assert.equal(account.maxTop10Bps, 5_000);
      assert.equal(account.maxPriceDeviationBps, 500);
      assert.equal(account.maxExitSlippageBps, 1_500);
      assert.equal(account.pending.kind, 0);
      const info = await connection.getAccountInfo(rules);
      report.computeUnits['rules account bytes'] = info!.data.length;
    });

    it('cannot be created twice', async () => {
      const text = await failureText(
        program.methods
          .initRules(rulesParams())
          .accountsStrict({ user: user.publicKey, rules, systemProgram: SystemProgram.programId })
          .signers([user])
          .rpc(),
      );
      assert.include(text, 'already in use');
    });

    it('lets the owner update every limit', async () => {
      const newAttestor = Keypair.generate().publicKey;
      await setRules({
        attestor: newAttestor,
        minLiquidity: new BN(123),
        minPoolAgeSecs: 7,
        maxTop10Bps: 1_234,
        maxPriceDeviationBps: 42,
        maxExitSlippageBps: 77,
      });
      const account = await program.account.rules.fetch(rules);
      assert.isTrue(account.attestor.equals(newAttestor));
      assert.equal(account.minLiquidity.toNumber(), 123);
      assert.equal(account.minPoolAgeSecs, 7);
      assert.equal(account.maxTop10Bps, 1_234);
      assert.equal(account.maxPriceDeviationBps, 42);
      assert.equal(account.maxExitSlippageBps, 77);
      await setRules();
    });

    it("refuses an update signed by someone else", async () => {
      const stranger = Keypair.generate();
      await sendAndConfirmTransaction(
        connection,
        new Transaction().add(
          SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: stranger.publicKey, lamports: SOL }),
        ),
        [payer],
      );
      const text = await failureText(
        program.methods
          .updateRules(rulesParams({ maxPriceDeviationBps: 10_000 }))
          .accountsStrict({ user: stranger.publicKey, rules })
          .signers([stranger])
          .rpc(),
      );
      assert.include(text, 'ConstraintSeeds');
      assert.equal((await program.account.rules.fetch(rules)).maxPriceDeviationBps, 500);
    });

    it('refuses out-of-range limits', async () => {
      await expectReject(setRules({ maxTop10Bps: 10_001 }), 'InvalidRules');
      await expectReject(setRules({ maxExitSlippageBps: 10_001 }), 'InvalidRules');
    });
  });

  describe('guarded buy: pass', () => {
    it('lets a healthy token through at the attested price', async () => {
      const before = await balances(good);
      const signature = await guardedBuy({ token: good });
      const after = await balances(good);
      assert.equal(before.userQuote - after.userQuote, SPEND);
      assert.equal(after.userBase - before.userBase, FAIR_RECEIVE);
      assert.equal((await program.account.rules.fetch(rules)).pending.kind, 0);
      const [begin, end] = await guardComputeUnits(signature);
      report.computeUnits['guard_begin'] = begin;
      report.computeUnits['guard_end'] = end;
    });

    it('lets a price inside the tolerance through (3.1% worse, limit 5%)', async () => {
      await guardedBuy({ token: good, receive: (FAIR_RECEIVE * 97n) / 100n });
    });

    it('supports Token-2022 mints', async () => {
      const token2022 = await createToken({ programId: TOKEN_2022_PROGRAM_ID });
      const signature = await guardedBuy({ token: token2022 });
      const [begin, end] = await guardComputeUnits(signature);
      report.computeUnits['guard_begin (Token-2022)'] = begin;
      report.computeUnits['guard_end (Token-2022)'] = end;
      assert.equal((await balances(token2022)).userBase, FAIR_RECEIVE);
    });
  });

  describe('reject: token safety, read live from the mint', () => {
    it('MintAuthorityActive', async () => {
      const token = await createToken({ keepMintAuthority: true });
      const before = await balances(token);
      await expectReject(guardedBuy({ token }), 'MintAuthorityActive');
      assert.deepEqual(await balances(token), before, 'a rejected transaction must move no funds');
    });

    it('FreezeAuthorityActive', async () => {
      const token = await createToken({ freezeAuthority: true });
      await expectReject(guardedBuy({ token }), 'FreezeAuthorityActive');
    });

    for (const [kind, error] of [
      ['permanentDelegate', 'PermanentDelegateExtension'],
      ['transferHook', 'TransferHookExtension'],
      ['transferFee', 'TransferFeeExtension'],
    ] as const) {
      it(`${error} (Token-2022)`, async () => {
        const mint = await createToken2022WithExtension(kind);
        // The mint check fails before any vault is read, so the healthy token's accounts stand in.
        await expectReject(
          guardedBuy({ token: good, attest: { mint }, beginAccounts: { mint }, swap: [] }),
          error,
        );
      });
    }
  });

  describe('reject: liquidity, read live from the pool vaults', () => {
    it('LiquidityTooLow: liquidity pulled after the report was signed', async () => {
      const token = await createToken({ quoteReserveSol: 20n });
      const attestation = await attestationIx({ token }); // signed while the pool still held 20 SOL
      const elsewhere = await createWrappedNativeAccount(connection, payer, payer.publicKey, 0, Keypair.generate());
      await sendAndConfirmTransaction(
        connection,
        new Transaction().add(
          createTransferCheckedInstruction(token.quoteVault, NATIVE_MINT, elsewhere, token.poolAuthority.publicKey, 15n * SOL, 9),
        ),
        [payer, token.poolAuthority],
      );
      const before = await balances(token);
      await expectReject(guardedBuy({ token, before: [attestation] }), 'LiquidityTooLow');
      assert.deepEqual(await balances(token), before, 'a rejected transaction must move no funds');
    });

    it('InvalidPoolVault: vaults that belong to two different pools', async () => {
      const other = await createToken();
      await expectReject(guardedBuy({ token: good, beginAccounts: { poolQuoteVault: other.quoteVault } }), 'InvalidPoolVault');
    });

    it('SwapBypassedPool: liquidity checked on a deep pool, swap done in a shallow one', async () => {
      const shallow = await createToken({ quoteReserveSol: 1n }); // below the 10 SOL minimum
      const decoy = await createDecoyVaults(shallow, 20n);
      const vaults = { poolBaseVault: decoy.baseVault, poolQuoteVault: decoy.quoteVault };
      const before = await balances(shallow);
      await expectReject(guardedBuy({ token: shallow, beginAccounts: vaults, endAccounts: vaults }), 'SwapBypassedPool');
      assert.deepEqual(await balances(shallow), before, 'a rejected transaction must move no funds');
    });

    it('SwapBypassedPool: dust sent through the checked vaults does not count', async () => {
      const shallow = await createToken({ quoteReserveSol: 1n });
      const decoy = await createDecoyVaults(shallow, 20n, 1_000n);
      const vaults = { poolBaseVault: decoy.baseVault, poolQuoteVault: decoy.quoteVault };
      const dust = [
        createTransferCheckedInstruction(userQuote, NATIVE_MINT, decoy.quoteVault, user.publicKey, 1_000n, 9),
        createTransferCheckedInstruction(decoy.baseVault, shallow.mint, shallow.userBase, decoy.authority.publicKey, 1n, TOKEN_DECIMALS),
      ];
      await expectReject(
        guardedBuy({
          token: shallow,
          beginAccounts: vaults,
          endAccounts: vaults,
          swap: [...swapLeg(shallow, SPEND, FAIR_RECEIVE), ...dust],
          extraSigners: [shallow.poolAuthority, decoy.authority],
        }),
        'SwapBypassedPool',
      );
    });

    it("InvalidPoolVault: the user's own accounts passed as vaults", async () => {
      await expectReject(
        guardedBuy({ token: good, beginAccounts: { poolBaseVault: good.userBase, poolQuoteVault: userQuote } }),
        'InvalidPoolVault',
      );
    });
  });

  describe('reject: attestation', () => {
    it('MissingEd25519Instruction: guard_begin called with no Ed25519 instruction', async () => {
      await expectReject(guardedBuy({ token: good, before: [] }), 'MissingEd25519Instruction');
    });

    it('MissingEd25519Instruction: Ed25519 instruction is not directly before guard_begin', async () => {
      const spacer = SystemProgram.transfer({ fromPubkey: user.publicKey, toPubkey: user.publicKey, lamports: 0 });
      await expectReject(
        guardedBuy({ token: good, before: [await attestationIx({ token: good }), spacer] }),
        'MissingEd25519Instruction',
      );
    });

    it('BadAttestationSigner: forged attestation signed by another key', async () => {
      const forger = Keypair.generate();
      await expectReject(guardedBuy({ token: good, signer: forger }), 'BadAttestationSigner');
    });

    it('corrupted signature: the transaction is refused by the Ed25519 program itself', async () => {
      const ix = await attestationIx({ token: good });
      ix.data[48] ^= 0xff; // first byte of the signature
      const text = await failureText(guardedBuy({ token: good, before: [ix] }));
      assert.isNotEmpty(text, 'a corrupted signature must not go through');
      assert.notInclude(text, 'Error Code:', 'it should fail before the guard program runs');
      report.passed.push('CorruptedSignature');
    });

    it('MalformedEd25519Instruction: decoy bytes, real signature check pointed at another instruction', async () => {
      // The forger signs their own message in instruction 0. Instruction 1 is a second
      // Ed25519 instruction whose offsets all point into instruction 0, so the runtime
      // verifies the forger's signature, while its own bytes display the real attestor's
      // public key. A guard that read fixed positions would accept this.
      const forger = Keypair.generate();
      const slot = await connection.getSlot('confirmed');
      const message = buildAttestation({ mint: good.mint, expirySlot: slot + 150 });
      const carrier = Ed25519Program.createInstructionWithPrivateKey({ privateKey: forger.secretKey, message });
      const data = Buffer.alloc(16 + 32 + 64 + 80);
      data.writeUInt8(1, 0); // one signature
      [48, 0, 16, 0, 112, 80, 0].forEach((v, i) => data.writeUInt16LE(v, 2 + i * 2)); // all three parts in instruction 0
      attestor.publicKey.toBuffer().copy(data, 16);
      message.copy(data, 112);
      const decoy = new TransactionInstruction({ programId: Ed25519Program.programId, keys: [], data });
      await expectReject(guardedBuy({ token: good, before: [carrier, decoy] }), 'MalformedEd25519Instruction');
    });

    it('BadAttestationFormat: message is not 80 bytes', async () => {
      const short = buildAttestation({ mint: good.mint, expirySlot: (await connection.getSlot()) + 150 }).subarray(0, 79);
      await expectReject(
        guardedBuy({ token: good, before: [await attestationIx({ token: good }, short)] }),
        'BadAttestationFormat',
      );
    });

    it('AttestationExpired', async () => {
      await expectReject(guardedBuy({ token: good, expiresIn: -1 }), 'AttestationExpired');
    });

    it('AttestationMintMismatch: attestation for a different token', async () => {
      const other = await createToken();
      await expectReject(guardedBuy({ token: good, attest: { mint: other.mint } }), 'AttestationMintMismatch');
    });

    it('HolderConcentrationTooHigh: top 10 hold 90%, limit 50%', async () => {
      await expectReject(guardedBuy({ token: good, attest: { top10Bps: 9_000 } }), 'HolderConcentrationTooHigh');
    });

    it('PoolTooYoung: pool is 10 minutes old, minimum 1 day', async () => {
      const tenMinutesAgo = Math.floor(Date.now() / 1000) - 600;
      await expectReject(guardedBuy({ token: good, attest: { poolCreatedAt: tenMinutesAgo } }), 'PoolTooYoung');
    });
  });

  describe('reject: execution and call shape', () => {
    it('PriceGapTooWide: executed 25% above the attested price', async () => {
      const before = await balances(good);
      await expectReject(guardedBuy({ token: good, receive: (FAIR_RECEIVE * 80n) / 100n }), 'PriceGapTooWide');
      assert.deepEqual(await balances(good), before, 'a rejected transaction must move no funds');
    });

    it('PriceGapTooWide: executed 23% below the attested price (the price moved either way)', async () => {
      await expectReject(guardedBuy({ token: good, receive: (FAIR_RECEIVE * 130n) / 100n }), 'PriceGapTooWide');
    });

    it('NothingReceived: the swap took the payment and returned no tokens', async () => {
      const takeOnly = [createTransferCheckedInstruction(userQuote, NATIVE_MINT, good.quoteVault, user.publicKey, SPEND, 9)];
      await expectReject(guardedBuy({ token: good, swap: takeOnly }), 'NothingReceived');
    });

    it('MissingGuardEnd: guard_begin without guard_end', async () => {
      await expectReject(guardedBuy({ token: good, withoutGuardEnd: true }), 'MissingGuardEnd');
    });

    it('GuardNotActive: guard_end without guard_begin', async () => {
      const tx = new Transaction().add(await guardEndIx(good));
      await expectReject(sendAndConfirmTransaction(connection, tx, [user]), 'GuardNotActive');
    });

    it('AccountMismatch: guard_end given a different account than guard_begin recorded', async () => {
      await expectReject(
        guardedBuy({ token: good, endAccounts: { userBaseAccount: good.baseVault } }),
        'AccountMismatch',
      );
    });

    it('leaves no guard state behind after rejects', async () => {
      assert.equal((await program.account.rules.fetch(rules)).pending.kind, 0);
      await guardedBuy({ token: good }); // and a normal buy still works
    });
  });

  describe('guarded exit (sell)', () => {
    it('lets the user sell at the attested price', async () => {
      const before = await balances(good);
      const signature = await guardedExit({ token: good });
      const after = await balances(good);
      assert.equal(before.userBase - after.userBase, SELL);
      assert.equal(after.userQuote - before.userQuote, FAIR_PROCEEDS);
      assert.equal((await program.account.rules.fetch(rules)).pending.kind, 0);
      const [begin, end] = await guardComputeUnits(signature);
      report.computeUnits['exit_begin'] = begin;
      report.computeUnits['exit_end'] = end;
    });

    it('lets a sell 10% below the attested price through (limit 15%)', async () => {
      await guardedExit({ token: good, proceeds: (FAIR_PROCEEDS * 90n) / 100n });
    });

    it('never rejects a sell for being better than the attested price', async () => {
      await guardedExit({ token: good, proceeds: FAIR_PROCEEDS * 2n });
    });

    it('ExitPriceTooLow: sell executed 40% below the attested price', async () => {
      const before = await balances(good);
      await expectReject(guardedExit({ token: good, proceeds: (FAIR_PROCEEDS * 60n) / 100n }), 'ExitPriceTooLow');
      assert.deepEqual(await balances(good), before, 'a rejected transaction must move no funds');
    });

    it('does not block leaving a token that would fail the buy rules', async () => {
      // Live mint authority and a pool far below the liquidity minimum: buying is
      // rejected, but the user must always be able to get out.
      const risky = await createToken({ keepMintAuthority: true, quoteReserveSol: 1n });
      await mintTo(connection, payer, risky.mint, risky.userBase, payer, SELL);
      await expectReject(guardedBuy({ token: risky }), 'MintAuthorityActive');
      await guardedExit({ token: risky });
      assert.equal((await balances(risky)).userBase, 0n);
    });

    it('BadAttestationSigner on exit', async () => {
      await expectReject(guardedExit({ token: good, signer: Keypair.generate() }), 'BadAttestationSigner');
    });

    it('AttestationExpired on exit', async () => {
      await expectReject(guardedExit({ token: good, expiresIn: -1 }), 'AttestationExpired');
    });

    it('AttestationMintMismatch on exit: attestation for a different token', async () => {
      const other = await createToken();
      await expectReject(guardedExit({ token: good, attest: { mint: other.mint } }), 'AttestationMintMismatch');
    });

    it('MissingEd25519Instruction on exit', async () => {
      await expectReject(guardedExit({ token: good, before: [] }), 'MissingEd25519Instruction');
    });

    it('MissingGuardEnd: exit_begin without exit_end', async () => {
      await expectReject(guardedExit({ token: good, closeWith: [] }), 'MissingGuardEnd');
    });

    it('MissingGuardEnd: exit_begin closed with guard_end instead of exit_end', async () => {
      await expectReject(guardedExit({ token: good, closeWith: [await guardEndIx(good)] }), 'MissingGuardEnd');
    });

    it('GuardNotActive: exit_end without exit_begin', async () => {
      const tx = new Transaction().add(await exitEndIx(good));
      await expectReject(sendAndConfirmTransaction(connection, tx, [user]), 'GuardNotActive');
    });
  });
});
