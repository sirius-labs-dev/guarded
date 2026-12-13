// What this process is doing, for /api/health. Public facts only.

export const status = {
  startedAt: Date.now(),
  /** True once the rug-alarm watcher runs inside this process. */
  watcher: false,
};
