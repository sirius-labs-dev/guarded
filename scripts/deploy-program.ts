// Deploys a program to DEVNET with the standard upgradeable loader instructions:
// create a buffer, write the program into it, then deploy from the buffer.
//
// Why not `solana program deploy`: devnet only accepts SBPF v3 programs (SIMD-0500), and
// Solana CLIs older than 4.x cannot read a v3 file in their local pre-check. This script
// sends the same instructions and leaves the verification to the cluster.
//
//   tsx scripts/deploy-program.ts --program target/deploy-v3/guard.so \
//     --program-keypair target/deploy/guard-keypair.json \
//     --payer ~/.config/solana/id.json --buffer-keypair .keys/guard-buffer-keypair.json
//
// The payer pays and becomes the upgrade authority. A run that stops half way can be
// started again with the same buffer keypair: it only writes what is missing.
// It refuses any cluster other than devnet.

import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  SYSVAR_CLOCK_PUBKEY,
  SYSVAR_RENT_PUBKEY,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js';
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname } from 'path';

const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const BUFFER_HEADER = 37; // enum tag (4) + Option<authority> (33)
const PROGRAMDATA_HEADER = 45; // enum tag (4) + slot (8) + Option<authority> (33)
const PROGRAM_ACCOUNT_LEN = 36; // enum tag (4) + programdata address (32)
const CHUNK = 1000;
const SEND_EVERY_MS = 320; // stay under the public RPC's rate limit

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const expand = (p: string) => (p.startsWith('~') ? homedir() + p.slice(1) : p);
const sol = (lamports: number) => (lamports / 1e9).toFixed(6);

function arg(name: string, fallback?: string): string {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  if (fallback !== undefined) return fallback;
  throw new Error(`missing --${name}`);
}

function loadKeypair(path: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(expand(path), 'utf8'))));
}

function loadOrCreateKeypair(path: string): Keypair {
  if (existsSync(path)) return loadKeypair(path);
  const kp = Keypair.generate();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  return kp;
}

function initializeBufferIx(buffer: PublicKey, authority: PublicKey): TransactionInstruction {
  const data = Buffer.alloc(4);
  data.writeUInt32LE(0, 0);
  return new TransactionInstruction({
    programId: LOADER,
    keys: [
      { pubkey: buffer, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: false, isWritable: false },
    ],
    data,
  });
}

function writeIx(buffer: PublicKey, authority: PublicKey, offset: number, bytes: Buffer): TransactionInstruction {
  const data = Buffer.alloc(16 + bytes.length);
  data.writeUInt32LE(1, 0);
  data.writeUInt32LE(offset, 4);
  data.writeBigUInt64LE(BigInt(bytes.length), 8);
  bytes.copy(data, 16);
  return new TransactionInstruction({
    programId: LOADER,
    keys: [
      { pubkey: buffer, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    data,
  });
}

function deployIx(
  payer: PublicKey,
  programData: PublicKey,
  program: PublicKey,
  buffer: PublicKey,
  authority: PublicKey,
  maxDataLen: number,
): TransactionInstruction {
  const data = Buffer.alloc(12);
  data.writeUInt32LE(2, 0);
  data.writeBigUInt64LE(BigInt(maxDataLen), 4);
  return new TransactionInstruction({
    programId: LOADER,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: programData, isSigner: false, isWritable: true },
      { pubkey: program, isSigner: false, isWritable: true },
      { pubkey: buffer, isSigner: false, isWritable: true },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    data,
  });
}

async function confirm(connection: Connection, signature: string, lastValidBlockHeight: number): Promise<void> {
  for (;;) {
    const status = (await connection.getSignatureStatuses([signature])).value[0];
    if (status?.err) throw new Error(`transaction ${signature} failed: ${JSON.stringify(status.err)}`);
    if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') return;
    if ((await connection.getBlockHeight('confirmed')) > lastValidBlockHeight) {
      throw new Error(`transaction ${signature} expired before it was confirmed`);
    }
    await sleep(1500);
  }
}

async function main() {
  const url = arg('url', 'https://api.devnet.solana.com');
  const elf = readFileSync(arg('program'));
  const programKeypair = loadKeypair(arg('program-keypair'));
  const payer = loadKeypair(arg('payer'));
  const bufferKeypair = loadOrCreateKeypair(arg('buffer-keypair'));
  const programId = programKeypair.publicKey;
  const buffer = bufferKeypair.publicKey;
  const [programData] = PublicKey.findProgramAddressSync([programId.toBuffer()], LOADER);

  const connection = new Connection(url, 'confirmed');
  const genesis = await connection.getGenesisHash();
  if (genesis !== DEVNET_GENESIS) throw new Error(`this script only deploys to devnet; ${url} is another cluster`);

  const sbpfVersion = elf.readUInt32LE(48);
  if (sbpfVersion !== 3) throw new Error(`the program is SBPF v${sbpfVersion}; devnet only deploys SBPF v3 (build with --arch v3)`);
  if (await connection.getAccountInfo(programId)) throw new Error(`program ${programId.toBase58()} already exists on devnet`);

  const startBalance = await connection.getBalance(payer.publicKey);
  const programDataRent = await connection.getMinimumBalanceForRentExemption(PROGRAMDATA_HEADER + elf.length);
  const programRent = await connection.getMinimumBalanceForRentExemption(PROGRAM_ACCOUNT_LEN);
  const sha = createHash('sha256').update(elf).digest('hex');
  console.log(`program    ${programId.toBase58()}`);
  console.log(`file       ${elf.length} bytes, SBPF v${sbpfVersion}, sha256 ${sha.slice(0, 16)}…`);
  console.log(`payer      ${payer.publicKey.toBase58()} (${sol(startBalance)} SOL)`);
  console.log(`rent       ${sol(programDataRent + programRent)} SOL`);
  if (startBalance < programDataRent + programRent + 10_000_000) throw new Error('the payer cannot cover the rent and fees');

  // 1. The buffer account. It holds the program data's rent, which the deploy step hands over.
  if (!(await connection.getAccountInfo(buffer))) {
    const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
    const tx = new Transaction({ feePayer: payer.publicKey, blockhash, lastValidBlockHeight }).add(
      SystemProgram.createAccount({
        fromPubkey: payer.publicKey,
        newAccountPubkey: buffer,
        lamports: programDataRent,
        space: BUFFER_HEADER + elf.length,
        programId: LOADER,
      }),
      initializeBufferIx(buffer, payer.publicKey),
    );
    tx.sign(payer, bufferKeypair);
    const signature = await connection.sendRawTransaction(tx.serialize());
    await confirm(connection, signature, lastValidBlockHeight);
    console.log(`buffer     ${buffer.toBase58()} created`);
  } else {
    console.log(`buffer     ${buffer.toBase58()} exists, resuming`);
  }

  // 2. Write the program into the buffer; repeat until the chain holds exactly the file.
  for (let round = 1; ; round++) {
    const account = await connection.getAccountInfo(buffer);
    if (!account || account.data.length !== BUFFER_HEADER + elf.length) throw new Error('the buffer has the wrong size for this file');
    const onChain = account.data.subarray(BUFFER_HEADER);
    const missing: number[] = [];
    for (let offset = 0; offset < elf.length; offset += CHUNK) {
      const end = Math.min(offset + CHUNK, elf.length);
      if (!onChain.subarray(offset, end).equals(elf.subarray(offset, end))) missing.push(offset);
    }
    if (missing.length === 0) break;
    if (round > 8) throw new Error(`${missing.length} chunks are still missing after ${round - 1} rounds`);
    console.log(`write      round ${round}: ${missing.length} chunks`);

    let { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
    let blockhashAt = Date.now();
    const signatures: string[] = [];
    for (const offset of missing) {
      if (Date.now() - blockhashAt > 20_000) {
        ({ blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash());
        blockhashAt = Date.now();
      }
      const tx = new Transaction({ feePayer: payer.publicKey, blockhash, lastValidBlockHeight }).add(
        writeIx(buffer, payer.publicKey, offset, elf.subarray(offset, Math.min(offset + CHUNK, elf.length))),
      );
      tx.sign(payer);
      signatures.push(await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 8 }));
      await sleep(SEND_EVERY_MS);
    }
    // Wait until every write is confirmed or the last blockhash has expired.
    for (;;) {
      let pending = 0;
      for (let i = 0; i < signatures.length; i += 200) {
        const statuses = (await connection.getSignatureStatuses(signatures.slice(i, i + 200))).value;
        pending += statuses.filter((s) => !s || (s.confirmationStatus !== 'confirmed' && s.confirmationStatus !== 'finalized')).length;
      }
      if (pending === 0 || (await connection.getBlockHeight('confirmed')) > lastValidBlockHeight) break;
      await sleep(2000);
    }
  }
  console.log('write      the buffer matches the file');

  // 3. Create the program account and deploy from the buffer. The cluster verifies the program here.
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  const tx = new Transaction({ feePayer: payer.publicKey, blockhash, lastValidBlockHeight }).add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: programId,
      lamports: programRent,
      space: PROGRAM_ACCOUNT_LEN,
      programId: LOADER,
    }),
    deployIx(payer.publicKey, programData, programId, buffer, payer.publicKey, elf.length),
  );
  tx.sign(payer, programKeypair);
  const simulation = await connection.simulateTransaction(tx);
  if (simulation.value.err) {
    console.error('deploy     REJECTED in simulation, nothing was sent. The buffer is still open.');
    console.error((simulation.value.logs ?? []).join('\n'));
    process.exit(2);
  }
  const signature = await connection.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 8 });
  await confirm(connection, signature, lastValidBlockHeight);

  const endBalance = await connection.getBalance(payer.publicKey);
  console.log(`deployed   ${programId.toBase58()}`);
  console.log(`data       ${programData.toBase58()}`);
  console.log(`authority  ${payer.publicKey.toBase58()}`);
  console.log(`signature  ${signature}`);
  console.log(`explorer   https://explorer.solana.com/address/${programId.toBase58()}?cluster=devnet`);
  console.log(`cost       ${sol(startBalance - endBalance)} SOL (payer now has ${sol(endBalance)} SOL)`);
}

main().catch((e) => {
  console.error(`deploy     FAILED: ${e.message ?? e}`);
  process.exit(1);
});
