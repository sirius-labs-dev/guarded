//! Reads mints and token accounts straight from account data, for both SPL Token and
//! Token-2022. Parsed by hand (the layouts are fixed) to keep the program small and
//! cheap in compute units.

use anchor_lang::prelude::*;

use crate::errors::GuardError;

pub const TOKEN_PROGRAM: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const TOKEN_2022_PROGRAM: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

const MINT_LEN: usize = 82;
const ACCOUNT_LEN: usize = 165;
const MULTISIG_LEN: usize = 355;
/// Token-2022 accounts with extensions carry a type byte here, then TLV entries.
const ACCOUNT_TYPE_OFFSET: usize = 165;
const TLV_START: usize = 166;
const ACCOUNT_TYPE_MINT: u8 = 1;
const ACCOUNT_TYPE_ACCOUNT: u8 = 2;

// Token-2022 extension type ids that can hurt a holder.
const EXT_TRANSFER_FEE_CONFIG: u16 = 1;
const EXT_DEFAULT_ACCOUNT_STATE: u16 = 6;
const EXT_NON_TRANSFERABLE: u16 = 9;
const EXT_PERMANENT_DELEGATE: u16 = 12;
const EXT_TRANSFER_HOOK: u16 = 14;
const EXT_PAUSABLE: u16 = 26;

const ACCOUNT_STATE_INITIALIZED: u8 = 1;
const ACCOUNT_STATE_FROZEN: u8 = 2;

fn is_token_2022(owner: &Pubkey) -> Option<bool> {
    if *owner == TOKEN_PROGRAM {
        Some(false)
    } else if *owner == TOKEN_2022_PROGRAM {
        Some(true)
    } else {
        None
    }
}

fn option_is_some(tag: &[u8]) -> bool {
    u32::from_le_bytes(tag[0..4].try_into().unwrap()) != 0
}

fn is_zero(bytes: &[u8]) -> bool {
    bytes.iter().all(|b| *b == 0)
}

/// Rejects a mint whose creator can still hurt holders: live mint or freeze
/// authority, or a dangerous Token-2022 extension.
pub fn check_mint(mint: &AccountInfo) -> Result<()> {
    let token_2022 = is_token_2022(mint.owner).ok_or(GuardError::InvalidMint)?;
    let data = mint.try_borrow_data()?;

    let has_extensions =
        token_2022 && data.len() > ACCOUNT_TYPE_OFFSET && data.len() != MULTISIG_LEN && data[ACCOUNT_TYPE_OFFSET] == ACCOUNT_TYPE_MINT;
    require!(data.len() == MINT_LEN || has_extensions, GuardError::InvalidMint);
    // Mint layout: mint_authority (4+32), supply (8), decimals (1), is_initialized (1), freeze_authority (4+32).
    require!(data[45] == 1, GuardError::InvalidMint);
    require!(!option_is_some(&data[0..4]), GuardError::MintAuthorityActive);
    require!(!option_is_some(&data[46..50]), GuardError::FreezeAuthorityActive);

    if has_extensions {
        check_extensions(&data[TLV_START..])?;
    }
    Ok(())
}

fn check_extensions(mut tlv: &[u8]) -> Result<()> {
    while tlv.len() >= 4 {
        let kind = u16::from_le_bytes([tlv[0], tlv[1]]);
        let len = u16::from_le_bytes([tlv[2], tlv[3]]) as usize;
        if kind == 0 {
            break; // uninitialized: end of the list
        }
        let end = 4 + len;
        require!(tlv.len() >= end, GuardError::InvalidMint);
        let value = &tlv[4..end];
        match kind {
            // authority (32), withdraw authority (32), withheld (8), older fee (8+8+2), newer fee (8+8+2)
            EXT_TRANSFER_FEE_CONFIG => {
                let harmless = value.len() >= 108
                    && is_zero(&value[0..32])
                    && is_zero(&value[88..90])
                    && is_zero(&value[106..108]);
                require!(harmless, GuardError::TransferFeeExtension);
            }
            EXT_DEFAULT_ACCOUNT_STATE => {
                require!(value.first() != Some(&ACCOUNT_STATE_FROZEN), GuardError::DefaultFrozenExtension);
            }
            EXT_NON_TRANSFERABLE => return err!(GuardError::NonTransferableExtension),
            EXT_PERMANENT_DELEGATE => require!(is_zero(value), GuardError::PermanentDelegateExtension),
            // authority (32), hook program (32)
            EXT_TRANSFER_HOOK => require!(is_zero(value), GuardError::TransferHookExtension),
            // authority (32), paused (1)
            EXT_PAUSABLE => require!(is_zero(value), GuardError::PausableExtension),
            _ => {}
        }
        tlv = &tlv[end..];
    }
    Ok(())
}

pub struct TokenAccount {
    pub mint: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
}

/// Reads an initialized, unfrozen token account of either token program.
pub fn read_token_account(account: &AccountInfo) -> Result<TokenAccount> {
    let token_2022 = is_token_2022(account.owner).ok_or(GuardError::InvalidTokenAccount)?;
    let data = account.try_borrow_data()?;

    let has_extensions = token_2022
        && data.len() > ACCOUNT_TYPE_OFFSET
        && data.len() != MULTISIG_LEN
        && data[ACCOUNT_TYPE_OFFSET] == ACCOUNT_TYPE_ACCOUNT;
    require!(data.len() == ACCOUNT_LEN || has_extensions, GuardError::InvalidTokenAccount);
    // Account layout: mint (32), owner (32), amount (8), delegate (4+32), state (1), ...
    require!(data[108] == ACCOUNT_STATE_INITIALIZED, GuardError::InvalidTokenAccount);

    Ok(TokenAccount {
        mint: Pubkey::new_from_array(data[0..32].try_into().unwrap()),
        owner: Pubkey::new_from_array(data[32..64].try_into().unwrap()),
        amount: u64::from_le_bytes(data[64..72].try_into().unwrap()),
    })
}
