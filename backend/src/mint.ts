// Reads a token mint straight from the chain and applies the same tests the guard
// program applies inside the transaction (programs/guard/src/token.rs). The report shows
// the result; the program is what enforces it.

import type { Cluster } from './config.js';
import { getAccount } from './solana.js';

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

const MINT_LEN = 82;
const ACCOUNT_TYPE_OFFSET = 165;
const TLV_START = 166;

const NAMES: Record<number, string> = {
  1: 'Transfer fee',
  3: 'Mint close authority',
  4: 'Confidential transfers',
  6: 'Default account state',
  9: 'Non-transferable',
  10: 'Interest-bearing',
  12: 'Permanent delegate',
  14: 'Transfer hook',
  16: 'Confidential transfer fee',
  18: 'Metadata pointer',
  19: 'Metadata',
  20: 'Group pointer',
  21: 'Group',
  22: 'Group member pointer',
  23: 'Group member',
  24: 'Confidential mint and burn',
  25: 'Scaled UI amount',
  26: 'Pausable',
};

const isZero = (bytes: Buffer) => bytes.every((b) => b === 0);

/** Why the guard program refuses a mint with this extension, or null when it does not. */
function blockedBy(id: number, value: Buffer): { error: string; reason: string } | null {
  switch (id) {
    case 1: {
      // authority (32), withdraw authority (32), withheld (8), older fee (8+8+2), newer fee (8+8+2)
      const harmless = value.length >= 108 && isZero(value.subarray(0, 32)) && isZero(value.subarray(88, 90)) && isZero(value.subarray(106, 108));
      return harmless ? null : { error: 'TransferFeeExtension', reason: 'a fee is taken on every transfer, or can still be switched on' };
    }
    case 6:
      return value[0] === 2 ? { error: 'DefaultFrozenExtension', reason: 'new token accounts start frozen' } : null;
    case 9:
      return { error: 'NonTransferableExtension', reason: 'the token can never be sold or moved' };
    case 12:
      return isZero(value) ? null : { error: 'PermanentDelegateExtension', reason: "someone can move or burn any holder's tokens" };
    case 14:
      return isZero(value) ? null : { error: 'TransferHookExtension', reason: 'a program can block or tax every transfer' };
    case 26:
      return isZero(value) ? null : { error: 'PausableExtension', reason: 'all transfers can be halted' };
    default:
      return null;
  }
}

export type MintExtension = { id: number; name: string; blocked: { error: string; reason: string } | null };

export type MintFacts = {
  program: 'spl-token' | 'token-2022';
  decimals: number;
  mintAuthorityActive: boolean;
  freezeAuthorityActive: boolean;
  extensions: MintExtension[];
};

/** Parses mint account data. Returns null when the account is not a token mint. */
export function parseMint(owner: string, data: Buffer): MintFacts | null {
  const token2022 = owner === TOKEN_2022_PROGRAM;
  if (!token2022 && owner !== TOKEN_PROGRAM) return null;
  const hasExtensions = token2022 && data.length > ACCOUNT_TYPE_OFFSET && data.length !== 355 && data[ACCOUNT_TYPE_OFFSET] === 1;
  if ((data.length !== MINT_LEN && !hasExtensions) || data[45] !== 1) return null;

  const extensions: MintExtension[] = [];
  if (hasExtensions) {
    let at = TLV_START;
    while (at + 4 <= data.length) {
      const id = data.readUInt16LE(at);
      const length = data.readUInt16LE(at + 2);
      if (id === 0 || at + 4 + length > data.length) break;
      extensions.push({ id, name: NAMES[id] ?? `Extension ${id}`, blocked: blockedBy(id, data.subarray(at + 4, at + 4 + length)) });
      at += 4 + length;
    }
  }
  return {
    program: token2022 ? 'token-2022' : 'spl-token',
    decimals: data[44],
    mintAuthorityActive: data.readUInt32LE(0) !== 0,
    freezeAuthorityActive: data.readUInt32LE(46) !== 0,
    extensions,
  };
}

/** The mint as the chain has it now; null when it cannot be read (the report then says unknown). */
export async function readMint(cluster: Cluster, mint: string): Promise<MintFacts | null> {
  try {
    const account = await getAccount(cluster, mint);
    return account ? parseMint(account.owner, account.data) : null;
  } catch {
    return null;
  }
}
