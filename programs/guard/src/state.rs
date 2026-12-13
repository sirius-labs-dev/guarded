use anchor_lang::prelude::*;

pub const RULES_SEED: &[u8] = b"rules";
pub const BPS_DENOMINATOR: u16 = 10_000;

/// One per user, at PDA ["rules", user]. The user's own safety limits, plus the
/// public key of the attestor they chose to trust for CoinGecko snapshots.
#[account]
#[derive(InitSpace)]
pub struct Rules {
    /// The wallet these rules belong to.
    pub owner: Pubkey,
    /// Ed25519 key whose signed snapshots this user accepts.
    pub attestor: Pubkey,
    /// Mint the user pays with (wrapped SOL in the app). Liquidity is measured in it.
    pub quote_mint: Pubkey,
    /// Minimum quote-side pool reserve, in the quote mint's smallest unit.
    pub min_liquidity: u64,
    /// Minimum pool age in seconds.
    pub min_pool_age_secs: u32,
    /// Maximum share held by the top 10 holders, in basis points.
    pub max_top10_bps: u16,
    /// Maximum gap between executed and attested price on a buy, in basis points.
    pub max_price_deviation_bps: u16,
    /// Guarded exit: how far below the attested price a sell may execute, in basis points.
    pub max_exit_slippage_bps: u16,
    pub bump: u8,
    /// Set by guard_begin or exit_begin, cleared by the matching end instruction. It
    /// never outlives a transaction: a begin refuses to run unless its end follows
    /// in the same transaction.
    pub pending: Pending,
}

pub const PENDING_NONE: u8 = 0;
pub const PENDING_BUY: u8 = 1;
pub const PENDING_EXIT: u8 = 2;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace)]
pub struct Pending {
    /// PENDING_NONE, PENDING_BUY or PENDING_EXIT.
    pub kind: u8,
    pub user_base_account: Pubkey,
    pub user_quote_account: Pubkey,
    /// The pool whose liquidity guard_begin checked. Unused for an exit.
    pub pool_base_vault: Pubkey,
    pub pool_quote_vault: Pubkey,
    /// Balances before the swap.
    pub pre_base: u64,
    pub pre_quote: u64,
    pub pre_vault_base: u64,
    pub pre_vault_quote: u64,
    /// Attested CoinGecko price as a fraction: `price_num` quote units buy `price_den` token units.
    pub price_num: u64,
    pub price_den: u64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy)]
pub struct RulesParams {
    pub attestor: Pubkey,
    pub quote_mint: Pubkey,
    pub min_liquidity: u64,
    pub min_pool_age_secs: u32,
    pub max_top10_bps: u16,
    pub max_price_deviation_bps: u16,
    pub max_exit_slippage_bps: u16,
}
