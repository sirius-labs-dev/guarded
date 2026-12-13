// The 80-byte attestation, for the tests and scripts in this folder tree. The encoder
// itself lives with the attestor in backend/src/attestation.ts; this wrapper only lets
// callers pass a web3.js PublicKey.

import { PublicKey } from '@solana/web3.js';

import { ATTESTATION_LEN, encodeAttestation as encode, priceFraction, type AttestationFields as Fields } from '../backend/src/attestation';

export { ATTESTATION_LEN, priceFraction };

export type AttestationFields = Omit<Fields, 'mint'> & { mint: PublicKey };

export function encodeAttestation(f: AttestationFields): Buffer {
  return encode({ ...f, mint: f.mint.toBytes() });
}
