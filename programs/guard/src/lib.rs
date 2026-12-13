//! Guarded: an on-chain guard around a token trade.
//!
//! One transaction, signed once in the wallet:
//!
//! ```text
//! [setup]  Ed25519 verify  guard_begin  <swap>  guard_end  [cleanup]     (buy)
//! [setup]  Ed25519 verify  exit_begin   <swap>  exit_end   [cleanup]     (sell)
//! ```
//!
//! `guard_begin` checks the user's own rules against live chain state and a signed
//! CoinGecko snapshot. `guard_end` checks the price the swap really executed at, and
//! that the swap went through the pool whose liquidity was checked.
//! `exit_begin` / `exit_end` guard a sell: no token-safety or liquidity rule may stop
//! a user from leaving, so only the executed price is checked.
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
use state::{Pending, Rules, RulesParams, BPS_DENOMINATOR, PENDING_BUY, PENDING_EXIT, PENDING_NONE, RULES_SEED};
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
        require!(rules.pending.kind == PENDING_NONE, GuardError::GuardAlreadyActive);
        apply_params(rules, &params)
    }

    /// Buy, step 1: runs every pre-trade check and records balances for `guard_end`.
    pub fn guard_begin(ctx: Context<GuardBegin>) -> Result<()> {
        let rules = &mut ctx.accounts.rules;
        let user = ctx.accounts.user.key();
        let mint = ctx.accounts.mint.key();

        // -- Call shape and the signed CoinGecko snapshot. --
        let sysvar = ctx.accounts.instructions.to_account_info();
        let att = verified_attestation(rules, &sysvar, &mint, instruction::GuardEnd::DISCRIMINATOR)?;
        require!(att.top10_bps <= rules.max_top10_bps, GuardError::HolderConcentrationTooHigh);
        // A creation time of 0 means CoinGecko did not report one. An unknown age must
        // never satisfy an age rule: fail closed.
        if rules.min_pool_age_secs > 0 {
            let pool_age = Clock::get()?.unix_timestamp.saturating_sub(att.pool_created_at as i64);
            require!(
                att.pool_created_at != 0 && pool_age >= rules.min_pool_age_secs as i64,
                GuardError::PoolTooYoung
            );
        }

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
            kind: PENDING_BUY,
            user_base_account: ctx.accounts.user_base_account.key(),
            user_quote_account: ctx.accounts.user_quote_account.key(),
            pool_base_vault: ctx.accounts.pool_base_vault.key(),
            pool_quote_vault: ctx.accounts.pool_quote_vault.key(),
            pre_base: user_base.amount,
            pre_quote: user_quote.amount,
            pre_vault_base: base_vault.amount,
            pre_vault_quote: quote_vault.amount,
            price_num: att.price_num,
            price_den: att.price_den,
        };
        Ok(())
    }

    /// Buy, step 2: checks the executed price against the attested CoinGecko price,
    /// and that the trade went through the pool whose liquidity was checked.
    pub fn guard_end(ctx: Context<GuardEnd>) -> Result<()> {
        let rules = &mut ctx.accounts.rules;
        let pending = rules.pending;
        require!(pending.kind == PENDING_BUY, GuardError::GuardNotActive);
        require!(
            ctx.accounts.user_base_account.key() == pending.user_base_account
                && ctx.accounts.user_quote_account.key() == pending.user_quote_account
                && ctx.accounts.pool_base_vault.key() == pending.pool_base_vault
                && ctx.accounts.pool_quote_vault.key() == pending.pool_quote_vault,
            GuardError::AccountMismatch
        );

        let post_base = read_token_account(&ctx.accounts.user_base_account)?.amount;
        let post_quote = read_token_account(&ctx.accounts.user_quote_account)?.amount;
        let spent = pending.pre_quote.saturating_sub(post_quote);
        let received = post_base.saturating_sub(pending.pre_base);
        require!(spent > 0, GuardError::NothingSpent);
        require!(received > 0, GuardError::NothingReceived);

        // The checked pool must be the one that traded: its base vault paid out at least
        // what the user received, and most of what the user paid arrived in its quote
        // vault ("most", because some pools send part of their fee to other accounts).
        let vault_base_out = pending
            .pre_vault_base
            .saturating_sub(read_token_account(&ctx.accounts.pool_base_vault)?.amount);
        let vault_quote_in = read_token_account(&ctx.accounts.pool_quote_vault)?
            .amount
            .saturating_sub(pending.pre_vault_quote);
        require!(
            vault_base_out >= received && (vault_quote_in as u128) * 2 >= spent as u128,
            GuardError::SwapBypassedPool
        );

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

    /// Sell, step 1: verifies the signed snapshot and records balances for `exit_end`.
    /// Token-safety and liquidity rules are deliberately not applied to an exit.
    pub fn exit_begin(ctx: Context<ExitBegin>) -> Result<()> {
        let rules = &mut ctx.accounts.rules;
        let user = ctx.accounts.user.key();

        let user_base = read_token_account(&ctx.accounts.user_base_account)?;
        let user_quote = read_token_account(&ctx.accounts.user_quote_account)?;
        require!(
            user_base.owner == user
                && user_quote.owner == user
                && user_quote.mint == rules.quote_mint
                && user_base.mint != rules.quote_mint,
            GuardError::InvalidTokenAccount
        );

        let sysvar = ctx.accounts.instructions.to_account_info();
        let att = verified_attestation(rules, &sysvar, &user_base.mint, instruction::ExitEnd::DISCRIMINATOR)?;

        rules.pending = Pending {
            kind: PENDING_EXIT,
            user_base_account: ctx.accounts.user_base_account.key(),
            user_quote_account: ctx.accounts.user_quote_account.key(),
            pre_base: user_base.amount,
            pre_quote: user_quote.amount,
            price_num: att.price_num,
            price_den: att.price_den,
            ..Pending::default()
        };
        Ok(())
    }

    /// Sell, step 2: rejects if the user got less than the attested price minus their
    /// exit tolerance. Getting more than the attested price is always fine.
    pub fn exit_end(ctx: Context<ExitEnd>) -> Result<()> {
        let rules = &mut ctx.accounts.rules;
        let pending = rules.pending;
        require!(pending.kind == PENDING_EXIT, GuardError::GuardNotActive);
        require!(
            ctx.accounts.user_base_account.key() == pending.user_base_account
                && ctx.accounts.user_quote_account.key() == pending.user_quote_account,
            GuardError::AccountMismatch
        );

        let post_base = read_token_account(&ctx.accounts.user_base_account)?.amount;
        let post_quote = read_token_account(&ctx.accounts.user_quote_account)?.amount;
        let sold = pending.pre_base.saturating_sub(post_base);
        let got = post_quote.saturating_sub(pending.pre_quote);
        require!(sold > 0, GuardError::NothingSpent);
        require!(got > 0, GuardError::NothingReceived);

        // fair proceeds = sold * price_num / price_den.
        // Require got >= fair * (1 - tolerance), cross-multiplied so nothing is rounded.
        let keep_bps = (BPS_DENOMINATOR - rules.max_exit_slippage_bps) as u128;
        let lhs = (got as u128)
            .checked_mul(pending.price_den as u128)
            .and_then(|v| v.checked_mul(BPS_DENOMINATOR as u128))
            .ok_or(GuardError::MathOverflow)?;
        let rhs = (sold as u128)
            .checked_mul(pending.price_num as u128)
            .and_then(|v| v.checked_mul(keep_bps))
            .ok_or(GuardError::MathOverflow)?;
        require!(lhs >= rhs, GuardError::ExitPriceTooLow);

        rules.pending = Pending::default();
        Ok(())
    }
}

fn apply_params(rules: &mut Rules, params: &RulesParams) -> Result<()> {
    require!(
        params.max_top10_bps <= BPS_DENOMINATOR
            && params.max_price_deviation_bps <= BPS_DENOMINATOR
            && params.max_exit_slippage_bps <= BPS_DENOMINATOR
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
    rules.max_exit_slippage_bps = params.max_exit_slippage_bps;
    Ok(())
}

/// Shared by `guard_begin` and `exit_begin`. Enforces the call shape (top level, no
/// guard already running, the matching end instruction later in the transaction, the
/// Ed25519 instruction directly before) and returns the attestation, verified to be
/// signed by this user's attestor, for this mint, and not expired.
fn verified_attestation(
    rules: &Account<Rules>,
    sysvar: &AccountInfo,
    mint: &Pubkey,
    end_discriminator: &[u8],
) -> Result<Attestation> {
    require!(rules.pending.kind == PENDING_NONE, GuardError::GuardAlreadyActive);
    require!(get_stack_height() == TRANSACTION_LEVEL_STACK_HEIGHT, GuardError::CpiNotAllowed);
    let current = load_current_index_checked(sysvar)? as usize;
    require!(
        end_follows(sysvar, current, &rules.key(), end_discriminator)?,
        GuardError::MissingGuardEnd
    );

    require!(current > 0, GuardError::MissingEd25519Instruction);
    let ed25519 = load_instruction_at_checked(current - 1, sysvar)?;
    require_keys_eq!(ed25519.program_id, ED25519_PROGRAM_ID, GuardError::MissingEd25519Instruction);

    let signed = read_ed25519_instruction(&ed25519.data)?;
    require_keys_eq!(signed.signer, rules.attestor, GuardError::BadAttestationSigner);
    let att = Attestation::parse(signed.message)?;
    require_keys_eq!(att.mint, *mint, GuardError::AttestationMintMismatch);
    require!(Clock::get()?.slot <= att.expiry_slot, GuardError::AttestationExpired);
    Ok(att)
}

/// True if a top-level end instruction (`guard_end` or `exit_end`, chosen by its
/// discriminator) for the same rules account comes later in this transaction. This is
/// what makes a begin instruction impossible to use on its own.
fn end_follows(sysvar: &AccountInfo, current: usize, rules: &Pubkey, end_discriminator: &[u8]) -> Result<bool> {
    let count = {
        let data = sysvar.try_borrow_data()?;
        u16::from_le_bytes([data[0], data[1]]) as usize
    };
    for index in (current + 1)..count {
        let ix = load_instruction_at_checked(index, sysvar)?;
        if ix.program_id == crate::ID
            && ix.data.starts_with(end_discriminator)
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
    /// No signer or seeds needed: `pending` can only be set inside a transaction
    /// where the owner's own `guard_begin` just ran.
    #[account(mut)]
    pub rules: Account<'info, Rules>,
    /// CHECK: must equal the account recorded by guard_begin; validated on read.
    pub user_base_account: UncheckedAccount<'info>,
    /// CHECK: must equal the account recorded by guard_begin; validated on read.
    pub user_quote_account: UncheckedAccount<'info>,
    /// CHECK: must equal the vault recorded by guard_begin; validated on read.
    pub pool_base_vault: UncheckedAccount<'info>,
    /// CHECK: must equal the vault recorded by guard_begin; validated on read.
    pub pool_quote_vault: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct ExitBegin<'info> {
    pub user: Signer<'info>,
    #[account(mut, seeds = [RULES_SEED, user.key().as_ref()], bump = rules.bump)]
    pub rules: Account<'info, Rules>,
    /// CHECK: validated in `token::read_token_account`, then matched to the user.
    pub user_base_account: UncheckedAccount<'info>,
    /// CHECK: validated in `token::read_token_account`, then matched to user and quote mint.
    pub user_quote_account: UncheckedAccount<'info>,
    /// CHECK: the instructions sysvar, checked by address.
    #[account(address = INSTRUCTIONS_SYSVAR_ID)]
    pub instructions: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct ExitEnd<'info> {
    /// No signer or seeds needed: `pending` can only be set inside a transaction
    /// where the owner's own `exit_begin` just ran.
    #[account(mut)]
    pub rules: Account<'info, Rules>,
    /// CHECK: must equal the account recorded by exit_begin; validated on read.
    pub user_base_account: UncheckedAccount<'info>,
    /// CHECK: must equal the account recorded by exit_begin; validated on read.
    pub user_quote_account: UncheckedAccount<'info>,
}
