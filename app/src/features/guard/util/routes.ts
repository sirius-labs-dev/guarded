import type { Href } from 'expo-router'

export const reportHref = (address: string) => `/report/${address}` as Href
export const SCAN_HREF = '/scan' as Href
export const HOME_HREF = '/' as Href
export const SHARE_HREF = '/expo-sharing' as Href
