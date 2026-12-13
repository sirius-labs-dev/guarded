// Who wants an alarm for which token, and the alarms already raised.
//
// A registration is keyed by a random id the app makes up. It holds no wallet address.

import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { config, HttpError, type Cluster } from './config.js';

export type Watch = {
  cluster: Cluster;
  mint: string;
  symbol?: string;
  /** Devnet demo pools only: the pool's quote vault, watched on-chain. */
  quoteVault?: string;
};

export type Registration = { id: string; pushToken?: string; watches: Watch[]; updatedAt: number };

export type Alert = {
  at: number;
  cluster: Cluster;
  mint: string;
  symbol?: string;
  kind: 'liquidity_drop' | 'price_drop';
  dropPct: number;
  windowSec: number;
  from: number;
  to: number;
  title: string;
  body: string;
};

export interface Store {
  put(registration: Registration): Promise<void>;
  remove(id: string): Promise<void>;
  list(): Promise<Registration[]>;
  /** Is this installation registered? A store that lost its state answers no. */
  has(id: string): Promise<boolean>;
  addAlert(id: string, alert: Alert): Promise<void>;
  alerts(id: string, since: number): Promise<Alert[]>;
}

type State = { registrations: Record<string, Registration>; alerts: Record<string, Alert[]> };
const MAX_ALERTS = 50;

export class MemoryStore implements Store {
  protected state: State = { registrations: {}, alerts: {} };
  protected load() {}
  protected save() {}

  async put(registration: Registration) {
    this.load();
    this.state.registrations[registration.id] = registration;
    this.save();
  }
  async remove(id: string) {
    this.load();
    delete this.state.registrations[id];
    delete this.state.alerts[id];
    this.save();
  }
  async list() {
    this.load();
    return Object.values(this.state.registrations);
  }
  async has(id: string) {
    this.load();
    return id in this.state.registrations;
  }
  async addAlert(id: string, alert: Alert) {
    this.load();
    this.state.alerts[id] = [...(this.state.alerts[id] ?? []), alert].slice(-MAX_ALERTS);
    this.save();
  }
  async alerts(id: string, since: number) {
    this.load();
    return (this.state.alerts[id] ?? []).filter((a) => a.at > since);
  }
}

/**
 * One JSON file, shared by the API and the watcher (one process on the host, two on a
 * developer's machine). On a host without a persistent disk the file is gone after every
 * restart; the app then registers again (see `has`).
 */
export class FileStore extends MemoryStore {
  private writer = randomBytes(4).toString('hex');
  constructor(private path: string) {
    super();
  }
  protected load() {
    try {
      this.state = JSON.parse(readFileSync(this.path, 'utf8'));
    } catch {
      this.state = { registrations: {}, alerts: {} };
    }
  }
  protected save() {
    // Written to a file of this writer's own and moved into place, so a reader never sees
    // half a file and two processes never fight over one temporary file.
    const tmp = `${this.path}.${process.pid}.${this.writer}.tmp`;
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(tmp, JSON.stringify(this.state));
    renameSync(tmp, this.path);
  }
}

let store: Store | undefined;

export function getStore(): Store {
  if (!store) {
    // Serverless functions have no disk they share with the watcher; a hosted store has to
    // be configured there before alarm registration can be switched on.
    if (process.env.VERCEL && !process.env.WATCH_STORE_FILE) throw new HttpError(501, 'alarm registration is not enabled on this deployment');
    store = new FileStore(config.storePath());
  }
  return store;
}
