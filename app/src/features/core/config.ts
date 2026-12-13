/**
 * Where the Guarded backend lives. This is the only place the app learns the address:
 * set EXPO_PUBLIC_BACKEND_URL at build time to point the app at a deployed backend.
 *
 * The default is the Android emulator's address for the computer it runs on, where
 * `npm run dev` in `backend/` listens. No API key is, or ever needs to be, in the app:
 * the backend holds the CoinGecko key.
 */
export const BACKEND_URL = (process.env.EXPO_PUBLIC_BACKEND_URL ?? 'http://10.0.2.2:8787').replace(/\/+$/, '')

/** Shown wherever CoinGecko data is on screen. */
export const COINGECKO_URL = 'https://www.coingecko.com/en/api'
