// Pulls liquidity out of a judge-mode demo pool on DEVNET, the way a rug does, so that the
// rug alarm can be shown; and puts it back afterwards.
//
//   npm run judge:rug -- --scenario healthy --percent 60     pull 60% of the pool's quote side
//   npm run judge:rug -- --scenario healthy --restore        put back what was pulled
//
// The demo swap program lets only a pool's creator withdraw. The creator is the judge-mode
// operator key (.keys/devnet-faucet.json, never in git), which also pays the network fee.
// The withdrawn tokens wait in the operator's own token account; what was pulled is
// remembered in target/judge-rug.json. Devnet only: any other cluster is refused.
//
// While liquidity is out, a guarded buy of that token is rejected on-chain with
// LiquidityTooLow once the pool holds less than the buyer's minimum. Restore it after a demo.

import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, sendAndConfirmTransaction } from '@solana/web3.js';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';

const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const OPERATOR_KEY = '.keys/devnet-faucet.json';
const REGISTRY = 'backend/judge-mode.devnet.json';
const RECORD = 'target/judge-rug.json';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const flag = (name: string) => process.argv.includes(`--${name}`);
const explorer = (signature: string) => `https://explorer.solana.com/tx/${signature}?cluster=devnet`;

const registry = JSON.parse(readFileSync(REGISTRY, 'utf8'));
const scenario = registry.scenarios.find((s: any) => s.id === arg('scenario'));
if (!scenario) {
  console.error(`--scenario must be one of: ${registry.scenarios.map((s: any) => s.id).join(', ')}`);
  process.exit(1);
}
const restore = flag('restore');
const percent = Number(arg('percent') ?? 60);
if (!restore && !(percent > 0 && percent <= 100)) {
  console.error('--percent must be between 1 and 100');
  process.exit(1);
}
if (!existsSync(OPERATOR_KEY)) {
  console.error(`${OPERATOR_KEY} is missing: only the pool creator can withdraw.`);
  process.exit(1);
}

const operator = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(OPERATOR_KEY, 'utf8'))));
if (operator.publicKey.toBase58() !== registry.operator) {
  console.error('The operator key is not the creator of these pools.');
  process.exit(1);
}

async function main() {
  const connection = new Connection(process.env.SOLANA_RPC_DEVNET ?? 'https://api.devnet.solana.com', 'confirmed');
  if ((await connection.getGenesisHash()) !== DEVNET_GENESIS) {
    console.error('This is not devnet. Nothing was sent.');
    process.exit(1);
  }

  const demoSwap = new PublicKey(registry.demoSwapProgram);
  const quoteMint = new PublicKey(registry.quote.mint);
  const mirrorMint = new PublicKey(scenario.mirrorMint);
  const pool = new PublicKey(scenario.pool);
  const vault = new PublicKey(scenario.poolQuoteVault);
  const operatorQuote = getAssociatedTokenAddressSync(quoteMint, operator.publicKey);
  const units = (amount: bigint) => (Number(amount) / 10 ** registry.quote.decimals).toLocaleString('en-US', { maximumFractionDigits: 3 });

  const record: Record<string, string> = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : {};
  const before = (await getAccount(connection, vault)).amount;
  const instructions: TransactionInstruction[] = [];
  let moved: bigint;

  if (restore) {
    moved = BigInt(record[scenario.id] ?? '0');
    if (moved === 0n) {
      console.log(`Nothing is recorded as pulled from the ${scenario.id} pool.`);
      process.exit(0);
    }
    instructions.push(createTransferInstruction(operatorQuote, vault, operator.publicKey, moved));
  } else {
    moved = (before * BigInt(Math.round(percent * 100))) / 10_000n;
    const data = Buffer.alloc(9);
    data.writeUInt8(1, 0); // withdraw
    data.writeBigUInt64LE(moved, 1);
    instructions.push(
      createAssociatedTokenAccountIdempotentInstruction(operator.publicKey, operatorQuote, operator.publicKey, quoteMint),
      new TransactionInstruction({
        programId: demoSwap,
        keys: [
          { pubkey: operator.publicKey, isSigner: true, isWritable: false },
          { pubkey: mirrorMint, isSigner: false, isWritable: false },
          { pubkey: pool, isSigner: false, isWritable: false },
          { pubkey: quoteMint, isSigner: false, isWritable: false },
          { pubkey: vault, isSigner: false, isWritable: true },
          { pubkey: operatorQuote, isSigner: false, isWritable: true },
          { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        ],
        data,
      }),
    );
  }

  const signature = await sendAndConfirmTransaction(connection, new Transaction().add(...instructions), [operator], { commitment: 'confirmed' });
  const after = (await getAccount(connection, vault)).amount;

  const pulled = BigInt(record[scenario.id] ?? '0') + (restore ? -moved : moved);
  if (pulled > 0n) record[scenario.id] = pulled.toString();
  else delete record[scenario.id];
  mkdirSync('target', { recursive: true });
  writeFileSync(RECORD, JSON.stringify(record, null, 2) + '\n');

  console.log(`${scenario.symbol} demo pool (${scenario.id}), quote side: ${units(before)} → ${units(after)} ${registry.quote.symbol}`);
  console.log(restore ? `Put back ${units(moved)} ${registry.quote.symbol}.` : `Pulled ${units(moved)} ${registry.quote.symbol} (${percent}%). Put it back with --restore.`);
  console.log(explorer(signature));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
