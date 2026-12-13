/**
 * Where the Guarded backend lives. This is the only place the app learns the address.
 *
 * The default is the public backend. It runs on a free host that goes to sleep after 15
 * minutes without traffic, so the first request after a pause is slow; the app waits for
 * it and says so (`guard/data-access/backend.ts`).
 *
 * To use your own backend, set EXPO_PUBLIC_BACKEND_URL at build time, for example
 * `http://10.0.2.2:8787`: an Android emulator's address for the computer it runs on,
 * where `npm run dev` in `backend/` listens (see `.env.example`).
 *
 * No API key is, or ever needs to be, in the app: the backend holds the CoinGecko key.
 */
export const BACKEND_URL = (process.env.EXPO_PUBLIC_BACKEND_URL ?? 'https://guarded-api.onrender.com').replace(
  /\/+$/,
  '',
)

/** Shown wherever CoinGecko data is on screen. */
export const COINGECKO_URL = 'https://www.coingecko.com/en/api'
