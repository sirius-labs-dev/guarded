// For running on a developer machine only. Loads .env.local and lets a secret be given
// as a file path (NAME_FILE=...) so that no secret has to be copied into an env file.

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const SECRETS = ['COINGECKO_API_KEY', 'ATTESTOR_SECRET_MAINNET', 'ATTESTOR_SECRET_DEVNET', 'JUDGE_OPERATOR_SECRET'];
const expand = (path: string) => (path.startsWith('~') ? homedir() + path.slice(1) : path);

export function loadLocalEnv(file = '.env.local') {
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2];
    }
  }
  for (const name of SECRETS) {
    const path = process.env[`${name}_FILE`];
    if (!process.env[name] && path && existsSync(expand(path))) process.env[name] = readFileSync(expand(path), 'utf8').trim();
  }
}
