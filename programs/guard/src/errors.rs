use anchor_lang::prelude::*;

/// Every reason the guard can refuse a trade has its own code, so the app can
/// show exactly which rule the chain enforced. Codes start at 6000 in this order.
#[error_code]
pub enum GuardError {
    // ---- token safety, read live from the mint account ----
    #[msg("Mint authority is still active: the supply can be inflated")]
    MintAuthorityActive, // 6000
    #[msg("Freeze authority is still active: holders can be frozen")]
    FreezeAuthorityActive, // 6001
    #[msg("Token-2022 permanent delegate can move or burn any holder's tokens")]
    PermanentDelegateExtension, // 6002
    #[msg("Token-2022 transfer hook can block or tax transfers")]
    TransferHookExtension, // 6003
    #[msg("Token-2022 transfer fee is set or can still be changed")]
    TransferFeeExtension, // 6004
    #[msg("Token-2022 non-transferable token: it could never be sold")]
    NonTransferableExtension, // 6005
    #[msg("Token-2022 pausable token: transfers can be halted")]
    PausableExtension, // 6006
    #[msg("Token-2022 accounts are frozen by default")]
    DefaultFrozenExtension, // 6007

    // ---- pool liquidity, read live from the pool vaults ----
    #[msg("Pool liquidity is below your minimum")]
    LiquidityTooLow, // 6008
    #[msg("Pool vaults do not match the token, the quote mint or each other")]
    InvalidPoolVault, // 6009

    // ---- the signed CoinGecko snapshot (attestation) ----
    #[msg("No Ed25519 attestation instruction directly before guard_begin")]
    MissingEd25519Instruction, // 6010
    #[msg("Ed25519 instruction is not a single self-contained signature")]
    MalformedEd25519Instruction, // 6011
    #[msg("Attestation message is not in the 80-byte format")]
    BadAttestationFormat, // 6012
    #[msg("Attestation was not signed by the attestor in your rules")]
    BadAttestationSigner, // 6013
    #[msg("Attestation is for a different token")]
    AttestationMintMismatch, // 6014
    #[msg("Attestation has expired")]
    AttestationExpired, // 6015
    #[msg("Top-10 holders own more than your maximum")]
    HolderConcentrationTooHigh, // 6016
    #[msg("Pool is younger than your minimum age")]
    PoolTooYoung, // 6017

    // ---- execution, measured from balance changes ----
    #[msg("Executed price is too far from the attested CoinGecko price")]
    PriceGapTooWide, // 6018
    #[msg("Nothing was spent between guard_begin and guard_end")]
    NothingSpent, // 6019
    #[msg("No tokens were received between guard_begin and guard_end")]
    NothingReceived, // 6020

    // ---- call shape ----
    #[msg("No matching guard_end later in this transaction")]
    MissingGuardEnd, // 6021
    #[msg("guard_end was called without guard_begin in this transaction")]
    GuardNotActive, // 6022
    #[msg("A guard is already active for this rules account")]
    GuardAlreadyActive, // 6023
    #[msg("guard_begin must be a top-level instruction, not a CPI")]
    CpiNotAllowed, // 6024
    #[msg("Accounts differ from the ones recorded by guard_begin")]
    AccountMismatch, // 6025

    // ---- inputs ----
    #[msg("Account is not a valid token mint")]
    InvalidMint, // 6026
    #[msg("Account is not a valid token account for this user and mint")]
    InvalidTokenAccount, // 6027
    #[msg("Rule value is out of range")]
    InvalidRules, // 6028
    #[msg("Arithmetic overflow")]
    MathOverflow, // 6029

    // ---- added after the first build; appended so earlier codes keep their numbers ----
    #[msg("The swap did not go through the pool whose liquidity was checked")]
    SwapBypassedPool, // 6030
    #[msg("Exit price is too far below the attested CoinGecko price")]
    ExitPriceTooLow, // 6031
}
