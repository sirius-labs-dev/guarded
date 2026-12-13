import type { Href } from 'expo-router'

export const reportHref = (address: string) => `/report/${address}` as Href
export const SCAN_HREF = '/scan' as Href
export const HOME_HREF = '/' as Href
export const SHARE_HREF = '/expo-sharing' as Href
export const buyHref = (mint: string) => `/buy/${mint}` as Href
export const sellHref = (mint: string) => `/sell/${mint}` as Href
export const resultHref = (signature: string) => `/result/${signature}` as Href
export const ALARMS_HREF = '/alarms' as Href
export const RULES_HREF = '/rules' as Href
