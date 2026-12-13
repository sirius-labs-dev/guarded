//! Guarded demo swap: the swap leg of the devnet judge mode.
//!
//! THIS IS NOT A DEX. Jupiter and the pools it routes through do not exist on devnet,
//! so on devnet this program stands in for them between `guard_begin` and `guard_end`.
//! It fills at the price the caller states (the app passes Jupiter's live mainnet
//! quote), against two token vaults that play the pool. The guard program around it is
//! the same one used on mainnet and checks this swap exactly as it checks a real one.
//! Demo pools hold devnet tokens with no value.
//!
//! A pool is a program address derived from its creator and the token mint. Its vaults
//! are the pool's associated token accounts. There is no other state.
//!
//! Instructions (first byte is the tag, numbers are little-endian):
//!
//! ```text
//! 0  swap      direction u8 (0 = buy with quote, 1 = sell for quote), amount_in u64,
//!              price_num u64, price_den u64   (price_num quote units buy price_den token units)
//!    accounts: user (signer), creator, pool, base mint, quote mint,
//!              pool base vault (w), pool quote vault (w), user base (w), user quote (w),
//!              base token program, quote token program
//!
//! 1  withdraw  amount u64      (creator only: removes liquidity, to demo a rug)
//!    accounts: creator (signer), base mint, pool, vault mint, vault (w), destination (w),
//!              token program
//! ```

use solana_account_info::{next_account_info, AccountInfo};
use solana_cpi::{invoke, invoke_signed};
use solana_instruction::{AccountMeta, Instruction};
use solana_msg::msg;
use solana_program_entrypoint::{entrypoint, ProgramResult};
use solana_program_error::ProgramError;
use solana_pubkey::{declare_id, pubkey, Pubkey};

declare_id!("4LjMBPSSdkjbfYdSXrasM2uUPzdqxQnvQLnMwjRgp3gs");

pub const POOL_SEED: &[u8] = b"pool";
const TOKEN_PROGRAM: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TOKEN_2022_PROGRAM: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

const BUY: u8 = 0;
const SELL: u8 = 1;

entrypoint!(process_instruction);

pub fn process_instruction(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    match data.split_first() {
        Some((0, rest)) => swap(program_id, accounts, rest),
        Some((1, rest)) => withdraw(program_id, accounts, rest),
        _ => Err(ProgramError::InvalidInstructionData),
    }
}

fn u64_at(data: &[u8], at: usize) -> Result<u64, ProgramError> {
    data.get(at..at + 8)
        .map(|b| u64::from_le_bytes(b.try_into().unwrap()))
        .ok_or(ProgramError::InvalidInstructionData)
}

fn check_token_program(program: &AccountInfo, mint: &AccountInfo) -> ProgramResult {
    if (*program.key == TOKEN_PROGRAM || *program.key == TOKEN_2022_PROGRAM) && mint.owner == program.key {
        Ok(())
    } else {
        Err(ProgramError::IncorrectProgramId)
    }
}

/// The pool's address and bump, checked against the account passed in.
fn pool_bump(program_id: &Pubkey, creator: &Pubkey, base_mint: &Pubkey, pool: &AccountInfo) -> Result<u8, ProgramError> {
    let (expected, bump) = Pubkey::find_program_address(&[POOL_SEED, creator.as_ref(), base_mint.as_ref()], program_id);
    if expected != *pool.key {
        return Err(ProgramError::InvalidSeeds);
    }
    Ok(bump)
}

/// A vault must be a token account of `mint` owned by the pool.
fn check_vault(vault: &AccountInfo, mint: &Pubkey, pool: &Pubkey) -> ProgramResult {
    let data = vault.try_borrow_data()?;
    if data.len() < 165 || data[0..32] != mint.to_bytes() || data[32..64] != pool.to_bytes() {
        return Err(ProgramError::InvalidAccountData);
    }
    Ok(())
}

fn decimals(mint: &AccountInfo) -> Result<u8, ProgramError> {
    mint.try_borrow_data()?.get(44).copied().ok_or(ProgramError::InvalidAccountData)
}

/// SPL Token `TransferChecked`, identical for both token programs.
fn transfer<'a>(
    token_program: &AccountInfo<'a>,
    source: &AccountInfo<'a>,
    mint: &AccountInfo<'a>,
    destination: &AccountInfo<'a>,
    authority: &AccountInfo<'a>,
    amount: u64,
    signer_seeds: &[&[&[u8]]],
) -> ProgramResult {
    let mut data = Vec::with_capacity(10);
    data.push(12);
    data.extend_from_slice(&amount.to_le_bytes());
    data.push(decimals(mint)?);
    let instruction = Instruction {
        program_id: *token_program.key,
        accounts: vec![
            AccountMeta::new(*source.key, false),
            AccountMeta::new_readonly(*mint.key, false),
            AccountMeta::new(*destination.key, false),
            AccountMeta::new_readonly(*authority.key, true),
        ],
        data,
    };
    let infos = [source.clone(), mint.clone(), destination.clone(), authority.clone()];
    if signer_seeds.is_empty() {
        invoke(&instruction, &infos)
    } else {
        invoke_signed(&instruction, &infos, signer_seeds)
    }
}

fn swap(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let iter = &mut accounts.iter();
    let user = next_account_info(iter)?;
    let creator = next_account_info(iter)?;
    let pool = next_account_info(iter)?;
    let base_mint = next_account_info(iter)?;
    let quote_mint = next_account_info(iter)?;
    let pool_base = next_account_info(iter)?;
    let pool_quote = next_account_info(iter)?;
    let user_base = next_account_info(iter)?;
    let user_quote = next_account_info(iter)?;
    let base_program = next_account_info(iter)?;
    let quote_program = next_account_info(iter)?;

    let direction = *data.first().ok_or(ProgramError::InvalidInstructionData)?;
    let amount_in = u64_at(data, 1)?;
    let price_num = u64_at(data, 9)?;
    let price_den = u64_at(data, 17)?;
    if amount_in == 0 || price_num == 0 || price_den == 0 {
        return Err(ProgramError::InvalidInstructionData);
    }
    if !user.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    check_token_program(base_program, base_mint)?;
    check_token_program(quote_program, quote_mint)?;
    let bump = pool_bump(program_id, creator.key, base_mint.key, pool)?;
    check_vault(pool_base, base_mint.key, pool.key)?;
    check_vault(pool_quote, quote_mint.key, pool.key)?;
    let seeds: &[&[u8]] = &[POOL_SEED, creator.key.as_ref(), base_mint.key.as_ref(), &[bump]];

    // price = price_num quote units per price_den token units.
    let (num, den) = match direction {
        BUY => (price_den, price_num),
        SELL => (price_num, price_den),
        _ => return Err(ProgramError::InvalidInstructionData),
    };
    let amount_out = u64::try_from((amount_in as u128) * (num as u128) / (den as u128))
        .map_err(|_| ProgramError::ArithmeticOverflow)?;
    if amount_out == 0 {
        return Err(ProgramError::InvalidInstructionData);
    }

    msg!("DEMO SWAP (devnet stand-in for a DEX, no real value): in {}, out {}", amount_in, amount_out);
    if direction == BUY {
        transfer(quote_program, user_quote, quote_mint, pool_quote, user, amount_in, &[])?;
        transfer(base_program, pool_base, base_mint, user_base, pool, amount_out, &[seeds])
    } else {
        transfer(base_program, user_base, base_mint, pool_base, user, amount_in, &[])?;
        transfer(quote_program, pool_quote, quote_mint, user_quote, pool, amount_out, &[seeds])
    }
}

fn withdraw(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let iter = &mut accounts.iter();
    let creator = next_account_info(iter)?;
    let base_mint = next_account_info(iter)?;
    let pool = next_account_info(iter)?;
    let mint = next_account_info(iter)?;
    let vault = next_account_info(iter)?;
    let destination = next_account_info(iter)?;
    let token_program = next_account_info(iter)?;

    let amount = u64_at(data, 0)?;
    if !creator.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    check_token_program(token_program, mint)?;
    let bump = pool_bump(program_id, creator.key, base_mint.key, pool)?;
    check_vault(vault, mint.key, pool.key)?;
    let seeds: &[&[u8]] = &[POOL_SEED, creator.key.as_ref(), base_mint.key.as_ref(), &[bump]];

    msg!("DEMO SWAP: creator withdraws {} from the pool", amount);
    transfer(token_program, vault, mint, destination, pool, amount, &[seeds])
}
