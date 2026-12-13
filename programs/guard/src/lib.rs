//! Guarded: an on-chain guard around a token buy.
//!
//! One transaction, signed once in the wallet:
//!
//! ```text
//! [setup]  Ed25519 verify  guard_begin  <swap>  guard_end  [cleanup]
//! ```
//!
//! `guard_begin` checks the user's own rules against live chain state and a signed
//! CoinGecko snapshot. `guard_end` checks the price the swap really executed at.
//! If any check fails, the whole transaction reverts and no funds move.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::{get_stack_height, TRANSACTION_LEVEL_STACK_HEIGHT},
    sysvar::instructions::{load_current_index_checked, load_instruction_at_checked, ID as INSTRUCTIONS_SYSVAR_ID},
};
use anchor_lang::Discriminator;

pub mod attestation;
pub mod errors;
pub mod state;
pub mod token;

use attestation::{read_ed25519_instruction, Attestation};
use errors::GuardError;
use state::{Pending, Rules, RulesParams, BPS_DENOMINATOR, RULES_SEED};
use token::{check_mint, read_token_account};

declare_id!("A4LaXFyrQQ8pLhQN4WtfqD3A93izk8wxar34fC2x2TCQ");

/// Solana's native Ed25519 signature verification program.
pub const ED25519_PROGRAM_ID: Pubkey = pubkey!("Ed25519SigVerify111111111111111111111111111");

#[program]
pub mod guard {
    use super::*;

    /// Creates the caller's rules account.
    pub fn init_rules(ctx: Context<InitRules>, params: RulesParams) -> Result<()> {
        let rules = &mut ctx.accounts.rules;
        rules.owner = ctx.accounts.user.key();
        rules.bump = ctx.bumps.rules;
        rules.pending = Pending::default();
        apply_params(rules, &params)
    }

    /// Changes the caller's rules. Not allowed while a guard is in progress.
    pub fn update_rules(ctx: Context<UpdateRules>, params: RulesParams) -> Result<()> {
        let rules = &mut ctx.accounts.rules;
        require!(!rules.pending.active, GuardError::GuardAlreadyActive);
        apply_params(rules, &params)
    }

    /// Runs every pre-trade check and records the user's balances for `guard_end`.
    pub fn guard_begin(ctx: Context<GuardBegin>) -> Result<()> {
        let rules = &mut ctx.accounts.rules;
        let user = ctx.accounts.user.key();
        let mint = ctx.accounts.mint.key();
        require!(!rules.pending.active, GuardError::GuardAlreadyActive);

        // -- Call shape: top level, attestation directly before, guard_end somewhere after. --
        require!(get_stack_height() == TRANSACTION_LEVEL_STACK_HEIGHT, GuardError::CpiNotAllowed);
        let sysvar = ctx.accounts.instructions.to_account_info();
        let current = load_current_index_checked(&sysvar)? as usize;
        require!(guard_end_follows(&sysvar, current, &rules.key())?, GuardError::MissingGuardEnd);

        require!(current > 0, GuardError::MissingEd25519Instruction);
        let ed25519 = load_instruction_at_checked(current - 1, &sysvar)?;
        require_keys_eq!(ed25519.program_id, ED25519_PROGRAM_ID, GuardError::MissingEd25519Instruction);

        // -- The signed CoinGecko snapshot. --
        let signed = read_ed25519_instruction(&ed25519.data)?;
        require_keys_eq!(signed.signer, rules.attestor, GuardError::BadAttestationSigner);
        let att = Attestation::parse(signed.message)?;
        require_keys_eq!(att.mint, mint, GuardError::AttestationMintMismatch);
        let clock = Clock::get()?;
        require!(clock.slot <= att.expiry_slot, GuardError::AttestationExpired);
        require!(att.top10_bps <= rules.max_top10_bps, GuardError::HolderConcentrationTooHigh);
        let pool_age = clock.unix_timestamp.saturating_sub(att.pool_created_at as i64);
        require!(pool_age >= rules.min_pool_age_secs as i64, GuardError::PoolTooYoung);

        // -- The token itself, read live. --
        require_keys_neq!(mint, rules.quote_mint, GuardError::InvalidMint);
        check_mint(&ctx.accounts.mint)?;

        // -- Pool liquidity, read live from the two vaults. --
        let base_vault = read_token_account(&ctx.accounts.pool_base_vault).map_err(|_| GuardError::InvalidPoolVault)?;
        let quote_vault = read_token_account(&ctx.accounts.pool_quote_vault).map_err(|_| GuardError::InvalidPoolVault)?;
        require!(
            base_vault.mint == mint
                && quote_vault.mint == rules.quote_mint
                && base_vault.owner == quote_vault.owner
                && base_vault.owner != user,
            GuardError::InvalidPoolVault
        );
        require!(quote_vault.amount >= rules.min_liquidity, GuardError::LiquidityTooLow);

        // -- Balances before the swap. --
        let user_base = read_token_account(&ctx.accounts.user_base_account)?;
        let user_quote = read_token_account(&ctx.accounts.user_quote_account)?;
        require!(
            user_base.mint == mint
                && user_base.owner == user
                && user_quote.mint == rules.quote_mint
                && user_quote.owner == user,
            GuardError::InvalidTokenAccount
        );

        rules.pending = Pending {
            active: true,
            user_base_account: ctx.accounts.user_base_account.key(),
            user_quote_account: ctx.accounts.user_quote_account.key(),
            pre_base: user_base.amount,
            pre_quote: user_quote.amount,
            price_num: att.price_num,
            price_den: att.price_den,
        };
        Ok(())
    }

    /// Compares the price the swap executed at with the attested CoinGecko price.
    pub fn guard_end(ctx: Context<GuardEnd>) -> Result<()> {
        let rules = &mut ctx.accounts.rules;
        let pending = rules.pending;
        require!(pending.active, GuardError::GuardNotActive);
        require!(
            ctx.accounts.user_base_account.key() == pending.user_base_account
                && ctx.accounts.user_quote_account.key() == pending.user_quote_account,
            GuardError::AccountMismatch
        );

        let post_base = read_token_account(&ctx.accounts.user_base_account)?.amount;
        let post_quote = read_token_account(&ctx.accounts.user_quote_account)?.amount;
        let spent = pending.pre_quote.saturating_sub(post_quote);
        let received = post_base.saturating_sub(pending.pre_base);
        require!(spent > 0, GuardError::NothingSpent);
        require!(received > 0, GuardError::NothingReceived);

        // executed price = spent / received, attested price = price_num / price_den.
        // Compare by cross-multiplying, so nothing is rounded.
        let executed = (spent as u128) * (pending.price_den as u128);
        let attested = (pending.price_num as u128) * (received as u128);
        let gap = executed.abs_diff(attested);
        let lhs = gap.checked_mul(BPS_DENOMINATOR as u128).ok_or(GuardError::MathOverflow)?;
        let rhs = attested
            .checked_mul(rules.max_price_deviation_bps as u128)
            .ok_or(GuardError::MathOverflow)?;
        require!(lhs <= rhs, GuardError::PriceGapTooWide);

        rules.pending = Pending::default();
        Ok(())
    }
}

fn apply_params(rules: &mut Rules, params: &RulesParams) -> Result<()> {
    require!(
        params.max_top10_bps <= BPS_DENOMINATOR
            && params.max_price_deviation_bps <= BPS_DENOMINATOR
            && params.attestor != Pubkey::default()
            && params.quote_mint != Pubkey::default(),
        GuardError::InvalidRules
    );
    rules.attestor = params.attestor;
    rules.quote_mint = params.quote_mint;
    rules.min_liquidity = params.min_liquidity;
    rules.min_pool_age_secs = params.min_pool_age_secs;
    rules.max_top10_bps = params.max_top10_bps;
    rules.max_price_deviation_bps = params.max_price_deviation_bps;
    Ok(())
}

/// True if a top-level `guard_end` for the same rules account comes later in this
/// transaction. This is what makes `guard_begin` impossible to use on its own.
fn guard_end_follows(sysvar: &AccountInfo, current: usize, rules: &Pubkey) -> Result<bool> {
    let count = {
        let data = sysvar.try_borrow_data()?;
        u16::from_le_bytes([data[0], data[1]]) as usize
    };
    for index in (current + 1)..count {
        let ix = load_instruction_at_checked(index, sysvar)?;
        if ix.program_id == crate::ID
            && ix.data.starts_with(instruction::GuardEnd::DISCRIMINATOR)
            && ix.accounts.first().map(|meta| meta.pubkey) == Some(*rules)
        {
            return Ok(true);
        }
    }
    Ok(false)
}

#[derive(Accounts)]
pub struct InitRules<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(
        init,
        payer = user,
        space = 8 + Rules::INIT_SPACE,
        seeds = [RULES_SEED, user.key().as_ref()],
        bump
    )]
    pub rules: Account<'info, Rules>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateRules<'info> {
    pub user: Signer<'info>,
    #[account(mut, seeds = [RULES_SEED, user.key().as_ref()], bump = rules.bump)]
    pub rules: Account<'info, Rules>,
}

#[derive(Accounts)]
pub struct GuardBegin<'info> {
    pub user: Signer<'info>,
    #[account(mut, seeds = [RULES_SEED, user.key().as_ref()], bump = rules.bump)]
    pub rules: Account<'info, Rules>,
    /// CHECK: owner program and layout are validated in `token::check_mint`.
    pub mint: UncheckedAccount<'info>,
    /// CHECK: validated in `token::read_token_account`, then matched to the mint.
    pub pool_base_vault: UncheckedAccount<'info>,
    /// CHECK: validated in `token::read_token_account`, then matched to the quote mint.
    pub pool_quote_vault: UncheckedAccount<'info>,
    /// CHECK: validated in `token::read_token_account`, then matched to user and mint.
    pub user_base_account: UncheckedAccount<'info>,
    /// CHECK: validated in `token::read_token_account`, then matched to user and quote mint.
    pub user_quote_account: UncheckedAccount<'info>,
    /// CHECK: the instructions sysvar, checked by address.
    #[account(address = INSTRUCTIONS_SYSVAR_ID)]
    pub instructions: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct GuardEnd<'info> {
    /// No signer or seeds needed: `pending.active` can only be true inside a
    /// transaction where the owner's own `guard_begin` just ran.
    #[account(mut)]
    pub rules: Account<'info, Rules>,
    /// CHECK: must equal the account recorded by guard_begin; validated on read.
    pub user_base_account: UncheckedAccount<'info>,
    /// CHECK: must equal the account recorded by guard_begin; validated on read.
    pub user_quote_account: UncheckedAccount<'info>,
}
