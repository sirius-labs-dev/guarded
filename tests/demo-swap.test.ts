// Localnet tests for the devnet demo swap leg, used together with the guard program:
//
//   Ed25519 verify · guard_begin · demo swap · guard_end
//
// The demo swap fills at the price the caller states. The guard around it is the real
// program and has to catch a bad fill or pulled liquidity exactly as it would on mainnet.

import * as anchor from '@coral-xyz/anchor';
import { BN, Program } from '@coral-xyz/anchor';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  AuthorityType,
  NATIVE_MINT,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createMint,
  createSyncNativeInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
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

import { encodeAttestation } from '../lib/attestation';
import type { Guard } from '../target/types/guard';

const DEMO_SWAP = new PublicKey('4LjMBPSSdkjbfYdSXrasM2uUPzdqxQnvQLnMwjRgp3gs');
const BUY = 0;
const SELL = 1;

const provider = anchor.AnchorProvider.env();
const connection = new Connection(provider.connection.rpcEndpoint, 'confirmed');
const program = new Program<Guard>(
  (anchor.workspace.guard as Program<Guard>).idl,
  new anchor.AnchorProvider(connection, provider.wallet, { commitment: 'confirmed' }),
);
const payer = (provider.wallet as anchor.Wallet).payer;

const SOL = BigInt(LAMPORTS_PER_SOL);
const DECIMALS = 6;
// 1,000,000 lamports buy 1,000,000,000 token units.
const PRICE = { num: 1_000_000n, den: 1_000_000_000n };
const SPEND = 10_000_000n;
const FAIR_TOKENS = (SPEND * PRICE.den) / PRICE.num;

const user = Keypair.generate();
const creator = Keypair.generate(); // creates the demo pool; on devnet this is the backend
const attestor = Keypair.generate();
const rules = PublicKey.findProgramAddressSync([Buffer.from('rules'), user.publicKey.toBuffer()], program.programId)[0];

let mint: PublicKey;
let pool: PublicKey;
let poolBase: PublicKey;
let poolQuote: PublicKey;
let userBase: PublicKey;
let userQuote: PublicKey;
let creatorQuote: PublicKey;

// ---------------------------------------------------------------- demo swap client

function demoSwapIx(direction: number, amountIn: bigint, price = PRICE, signer = user.publicKey): TransactionInstruction {
  const data = Buffer.alloc(26);
  data.writeUInt8(0, 0); // swap
  data.writeUInt8(direction, 1);
  data.writeBigUInt64LE(amountIn, 2);
  data.writeBigUInt64LE(price.num, 10);
  data.writeBigUInt64LE(price.den, 18);
  const w = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: true });
  const r = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: false });
  return new TransactionInstruction({
    programId: DEMO_SWAP,
    keys: [
      { pubkey: signer, isSigner: true, isWritable: false },
      r(creator.publicKey),
      r(pool),
      r(mint),
      r(NATIVE_MINT),
      w(poolBase),
      w(poolQuote),
      w(userBase),
      w(userQuote),
      r(TOKEN_PROGRAM_ID),
      r(TOKEN_PROGRAM_ID),
    ],
    data,
  });
}

function withdrawIx(amount: bigint, signer: PublicKey, destination: PublicKey): TransactionInstruction {
  const data = Buffer.alloc(9);
  data.writeUInt8(1, 0); // withdraw
  data.writeBigUInt64LE(amount, 1);
  return new TransactionInstruction({
    programId: DEMO_SWAP,
    keys: [
      { pubkey: signer, isSigner: true, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: pool, isSigner: false, isWritable: false },
      { pubkey: NATIVE_MINT, isSigner: false, isWritable: false },
      { pubkey: poolQuote, isSigner: false, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data,
  });
}

// ---------------------------------------------------------------- guarded transactions

async function attestationIx() {
  const slot = await connection.getSlot('confirmed');
  return Ed25519Program.createInstructionWithPrivateKey({
    privateKey: attestor.secretKey,
    message: encodeAttestation({
      mint,
      expirySlot: slot + 150,
      priceNum: PRICE.num,
      priceDen: PRICE.den,
      top10Bps: 2_500,
      poolCreatedAt: Math.floor(Date.now() / 1000) - 30 * 86_400,
    }),
  });
}

/** Ed25519 verify · guard_begin · demo swap · guard_end */
async function guardedBuy(fill = PRICE): Promise<string> {
  const begin = await program.methods
    .guardBegin()
    .accountsStrict({
      user: user.publicKey,
      rules,
      mint,
      poolBaseVault: poolBase,
      poolQuoteVault: poolQuote,
      userBaseAccount: userBase,
      userQuoteAccount: userQuote,
      instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
    })
    .instruction();
  const end = await program.methods
    .guardEnd()
    .accountsStrict({ rules, userBaseAccount: userBase, userQuoteAccount: userQuote, poolBaseVault: poolBase, poolQuoteVault: poolQuote })
    .instruction();
  const tx = new Transaction().add(await attestationIx(), begin, demoSwapIx(BUY, SPEND, fill), end);
  return sendAndConfirmTransaction(connection, tx, [user]);
}

/** Ed25519 verify · exit_begin · demo swap · exit_end */
async function guardedExit(amount: bigint, fill = PRICE): Promise<string> {
  const begin = await program.methods
    .exitBegin()
    .accountsStrict({ user: user.publicKey, rules, userBaseAccount: userBase, userQuoteAccount: userQuote, instructions: SYSVAR_INSTRUCTIONS_PUBKEY })
    .instruction();
  const end = await program.methods.exitEnd().accountsStrict({ rules, userBaseAccount: userBase, userQuoteAccount: userQuote }).instruction();
  const tx = new Transaction().add(await attestationIx(), begin, demoSwapIx(SELL, amount, fill), end);
  return sendAndConfirmTransaction(connection, tx, [user]);
}

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (e: any) {
    let logs: string[] = e.logs ?? e.transactionLogs ?? [];
    if (!logs.length && typeof e.getLogs === 'function') logs = (await e.getLogs(connection).catch(() => [])) ?? [];
    return [String(e.message), ...logs].join('\n');
  }
  return '';
}

async function expectGuardError(promise: Promise<unknown>, name: string) {
  const text = await failure(promise);
  assert.isNotEmpty(text, `expected ${name}, but the transaction succeeded`);
  assert.include(text, `Error Code: ${name}.`, `expected ${name}, got:\n${text}`);
}

const amount = async (address: PublicKey) => (await getAccount(connection, address, 'confirmed')).amount;
const withWorsePrice = (percent: bigint) => ({ num: (PRICE.num * (100n + percent)) / 100n, den: PRICE.den });

// ---------------------------------------------------------------- tests

describe('demo swap leg (devnet stand-in for the DEX)', () => {
  before(async () => {
    const fund = new Transaction();
    for (const key of [user.publicKey, creator.publicKey]) {
      fund.add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: key, lamports: 5n * SOL }));
    }
    await sendAndConfirmTransaction(connection, fund, [payer]);

    // A demo token with no mint or freeze authority, and its pool.
    mint = await createMint(connection, payer, payer.publicKey, null, DECIMALS);
    pool = PublicKey.findProgramAddressSync([Buffer.from('pool'), creator.publicKey.toBuffer(), mint.toBuffer()], DEMO_SWAP)[0];
    poolBase = getAssociatedTokenAddressSync(mint, pool, true);
    poolQuote = getAssociatedTokenAddressSync(NATIVE_MINT, pool, true);
    userBase = getAssociatedTokenAddressSync(mint, user.publicKey);
    userQuote = getAssociatedTokenAddressSync(NATIVE_MINT, user.publicKey);
    creatorQuote = getAssociatedTokenAddressSync(NATIVE_MINT, creator.publicKey);

    const ata = (account: PublicKey, owner: PublicKey, tokenMint: PublicKey) =>
      createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, account, owner, tokenMint, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID);
    const setup = new Transaction().add(
      ata(poolBase, pool, mint),
      ata(poolQuote, pool, NATIVE_MINT),
      ata(userBase, user.publicKey, mint),
      ata(userQuote, user.publicKey, NATIVE_MINT),
      ata(creatorQuote, creator.publicKey, NATIVE_MINT),
      // 20 SOL of pool liquidity and 2 SOL for the user, wrapped.
      SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: poolQuote, lamports: 20n * SOL }),
      SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: userQuote, lamports: 2n * SOL }),
      createSyncNativeInstruction(poolQuote),
      createSyncNativeInstruction(userQuote),
    );
    await sendAndConfirmTransaction(connection, setup, [payer]);
    await mintTo(connection, payer, mint, poolBase, payer, 1_000_000_000_000_000n);
    await setAuthority(connection, payer, mint, payer, AuthorityType.MintTokens, null);

    await program.methods
      .initRules({
        attestor: attestor.publicKey,
        quoteMint: NATIVE_MINT,
        minLiquidity: new BN((10n * SOL).toString()),
        minPoolAgeSecs: 86_400,
        maxTop10Bps: 5_000,
        maxPriceDeviationBps: 500,
        maxExitSlippageBps: 1_500,
      })
      .accountsStrict({ user: user.publicKey, rules, systemProgram: SystemProgram.programId })
      .signers([user])
      .rpc();
  });

  it('guarded buy through the demo swap passes at the attested price', async () => {
    const signature = await guardedBuy();
    assert.equal(await amount(userBase), FAIR_TOKENS);
    assert.equal(await amount(poolQuote), 20n * SOL + SPEND);
    const tx = await connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    const logs = tx?.meta?.logMessages ?? [];
    assert.isTrue(logs.some((l) => l.includes('DEMO SWAP')), 'the demo leg labels itself in the transaction log');
    const used = logs.find((l) => l.startsWith(`Program ${DEMO_SWAP.toBase58()} consumed `))?.split(' ')[3];
    console.log(`      compute units: demo swap ${used}, whole transaction ${tx?.meta?.computeUnitsConsumed}`);
  });

  it('PriceGapTooWide: the demo swap fills 12% worse than the attested price', async () => {
    const before = await amount(userQuote);
    await expectGuardError(guardedBuy(withWorsePrice(12n)), 'PriceGapTooWide');
    assert.equal(await amount(userQuote), before, 'a rejected transaction must move no funds');
  });

  it('guarded exit through the demo swap passes at the attested price', async () => {
    const before = await amount(userQuote);
    await guardedExit(FAIR_TOKENS / 2n);
    assert.equal((await amount(userQuote)) - before, SPEND / 2n);
  });

  it('ExitPriceTooLow: the demo swap pays 40% less than the attested price', async () => {
    const low = { num: (PRICE.num * 60n) / 100n, den: PRICE.den };
    await expectGuardError(guardedExit(FAIR_TOKENS / 4n, low), 'ExitPriceTooLow');
  });

  it('only the pool creator can withdraw liquidity', async () => {
    const strangerQuote = userQuote;
    const text = await failure(
      sendAndConfirmTransaction(connection, new Transaction().add(withdrawIx(SOL, user.publicKey, strangerQuote)), [user]),
    );
    assert.include(text, 'seeds', `expected a seeds error, got:\n${text}`);
    assert.equal(await amount(poolQuote), 20n * SOL + SPEND - SPEND / 2n);
  });

  it('LiquidityTooLow: the creator pulls liquidity, the next guarded buy is rejected', async () => {
    await sendAndConfirmTransaction(connection, new Transaction().add(withdrawIx(15n * SOL, creator.publicKey, creatorQuote)), [creator]);
    assert.isBelow(Number(await amount(poolQuote)), Number(10n * SOL));
    await expectGuardError(guardedBuy(), 'LiquidityTooLow');
  });

  it('refuses vaults that do not belong to the pool', async () => {
    const ix = demoSwapIx(BUY, SPEND);
    ix.keys[6].pubkey = userQuote; // "pool quote vault" swapped for the user's own account
    const text = await failure(sendAndConfirmTransaction(connection, new Transaction().add(ix), [user]));
    assert.include(text, 'invalid account data', `expected an account error, got:\n${text}`);
  });
});
