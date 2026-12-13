//! The attestation is a receipt, not an oracle: it binds the CoinGecko figures the
//! user saw in the report to the transaction that executes. It is an 80-byte message
//! signed with Ed25519 by the attestor named in the user's own rules account. The
//! signature is checked by Solana's native Ed25519 program in the instruction directly
//! before `guard_begin`; this module reads that instruction and proves it covers
//! exactly the bytes we use.

use anchor_lang::prelude::*;

use crate::errors::GuardError;

pub const ATTESTATION_LEN: usize = 80;

/// 80-byte layout, little-endian:
///
/// | bytes  | field                                                              |
/// |--------|--------------------------------------------------------------------|
/// | 0..32  | token mint                                                         |
/// | 32..40 | expiry slot (u64): invalid once the current slot is past it        |
/// | 40..48 | price numerator (u64): quote units ...                             |
/// | 48..56 | price denominator (u64): ... per this many token units             |
/// | 56..58 | top-10 holder share in basis points (u16); send 10000 if unknown   |
/// | 58..62 | pool creation time, unix seconds (u32); 0 means unknown            |
/// | 62     | sell share of recent trades, percent (u8, informational)           |
/// | 63     | GeckoTerminal score, 0-100 (u8, informational)                     |
/// | 64..80 | first 16 bytes of sha256(raw CoinGecko JSON) for off-chain audit   |
pub struct Attestation {
    pub mint: Pubkey,
    pub expiry_slot: u64,
    pub price_num: u64,
    pub price_den: u64,
    pub top10_bps: u16,
    pub pool_created_at: u32,
}

impl Attestation {
    pub fn parse(msg: &[u8]) -> Result<Self> {
        require!(msg.len() == ATTESTATION_LEN, GuardError::BadAttestationFormat);
        let att = Self {
            mint: Pubkey::new_from_array(msg[0..32].try_into().unwrap()),
            expiry_slot: u64::from_le_bytes(msg[32..40].try_into().unwrap()),
            price_num: u64::from_le_bytes(msg[40..48].try_into().unwrap()),
            price_den: u64::from_le_bytes(msg[48..56].try_into().unwrap()),
            top10_bps: u16::from_le_bytes(msg[56..58].try_into().unwrap()),
            pool_created_at: u32::from_le_bytes(msg[58..62].try_into().unwrap()),
        };
        require!(
            att.price_num > 0 && att.price_den > 0 && att.top10_bps <= 10_000,
            GuardError::BadAttestationFormat
        );
        Ok(att)
    }
}

pub struct SignedMessage<'a> {
    pub signer: Pubkey,
    pub message: &'a [u8],
}

const HEADER_LEN: usize = 2;
const OFFSETS_LEN: usize = 14;
const PUBKEY_LEN: usize = 32;
const SIGNATURE_LEN: usize = 64;
/// In an Ed25519 instruction, this index means "the bytes are in this same instruction".
const THIS_INSTRUCTION: u16 = u16::MAX;

/// Reads the data of a native Ed25519 instruction and returns the (signer, message)
/// pair the runtime verified.
///
/// The Ed25519 program lets each of signature, public key and message live in any
/// instruction of the transaction, addressed by offsets. A verifier that reads fixed
/// positions can be shown decoy bytes while the runtime checks something else. So:
/// exactly one signature, all three parts inside this same instruction, and the
/// public key and message are read through the same offsets the runtime used.
pub fn read_ed25519_instruction(data: &[u8]) -> Result<SignedMessage<'_>> {
    require!(
        data.len() >= HEADER_LEN + OFFSETS_LEN && data[0] == 1,
        GuardError::MalformedEd25519Instruction
    );
    let u16_at = |i: usize| u16::from_le_bytes([data[i], data[i + 1]]);
    let signature_offset = u16_at(2) as usize;
    let signature_ix = u16_at(4);
    let pubkey_offset = u16_at(6) as usize;
    let pubkey_ix = u16_at(8);
    let message_offset = u16_at(10) as usize;
    let message_len = u16_at(12) as usize;
    let message_ix = u16_at(14);

    require!(
        signature_ix == THIS_INSTRUCTION && pubkey_ix == THIS_INSTRUCTION && message_ix == THIS_INSTRUCTION,
        GuardError::MalformedEd25519Instruction
    );
    require!(
        signature_offset + SIGNATURE_LEN <= data.len()
            && pubkey_offset + PUBKEY_LEN <= data.len()
            && message_offset + message_len <= data.len(),
        GuardError::MalformedEd25519Instruction
    );
    require!(message_len == ATTESTATION_LEN, GuardError::BadAttestationFormat);

    Ok(SignedMessage {
        signer: Pubkey::new_from_array(data[pubkey_offset..pubkey_offset + PUBKEY_LEN].try_into().unwrap()),
        message: &data[message_offset..message_offset + message_len],
    })
}
