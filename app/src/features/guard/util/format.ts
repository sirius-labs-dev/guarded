export function formatUsd(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '–'
  }
  if (value >= 1000) {
    return `$${Math.round(value).toLocaleString('en-US')}`
  }
  return `$${formatSmall(value)}`
}

/** Four significant digits without exponent notation, for prices far below one. */
export function formatSmall(value: number) {
  if (value === 0) {
    return '0'
  }
  if (value >= 1) {
    return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
  }
  const digits = Math.min(12, Math.max(2, 3 - Math.floor(Math.log10(Math.abs(value)))))
  return value.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '')
}

export function formatSol(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '–'
  }
  return `${value >= 100 ? Math.round(value).toLocaleString('en-US') : formatSmall(value)} SOL`
}

export function formatPercent(value: number, digits = 1) {
  const rounded = Math.round(value * 10 ** digits) / 10 ** digits
  return `${rounded}%`
}

function count(n: number, unit: string) {
  return `${n} ${unit}${n === 1 ? '' : 's'}`
}

export function formatDuration(seconds: number) {
  if (seconds < 3600) {
    return count(Math.max(1, Math.round(seconds / 60)), 'minute')
  }
  if (seconds < 2 * 86_400) {
    return count(Math.round(seconds / 3600), 'hour')
  }
  return count(Math.round(seconds / 86_400), 'day')
}

export function shortAddress(address: string, size = 4) {
  return `${address.slice(0, size)}…${address.slice(-size)}`
}

/** A token amount given in smallest units, as a readable number. */
export function formatUnits(units: bigint | string, decimals: number) {
  const value = Number(units) / 10 ** decimals
  if (!Number.isFinite(value)) {
    return '–'
  }
  if (value >= 1000) {
    return value.toLocaleString('en-US', { maximumFractionDigits: 0 })
  }
  return formatSmall(value)
}

export const explorerTxUrl = (signature: string, cluster: 'devnet' | 'mainnet' = 'devnet') =>
  `https://explorer.solana.com/tx/${signature}${cluster === 'devnet' ? '?cluster=devnet' : ''}`
