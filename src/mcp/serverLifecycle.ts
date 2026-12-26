import { startWatcher, type WatchHandle } from '../core/watcher.js';
import type { ServerSessionRecorder } from './serverSession.js';

interface McpServerLifecycleOptions {
  rootPath: string;
  notify?: (payload: string) => void;
  watchEnabled: boolean;
  toolWatches: Map<string, () => void>;
  sessionRecorder: ServerSessionRecorder;
}

export interface McpServerLifecycle {
  ensureFileWatcherStarted(): Promise<void>;
  close(): Promise<void>;
}

export function createMcpServerLifecycle(options: McpServerLifecycleOptions): McpServerLifecycle {
  let watchHandle: WatchHandle | null = null;
  let watchStartPromise: Promise<void> | null = null;
  let closed = false;
  let closePromise: Promise<void> | null = null;

  async function ensureFileWatcherStarted(): Promise<void> {
    if (!options.watchEnabled || closed) return;
    if (!watchStartPromise) watchStartPromise = startFileWatcher();
    await watchStartPromise;
  }

  function startFileWatcher(): Promise<void> {
    if (closed || !options.notify) return Promise.resolve();
    return runFileWatcher(options.notify);
  }

  async function runFileWatcher(notify: (payload: string) => void): Promise<void> {
    watchHandle = startWatcher(options.rootPath, {
      onChange: async ({ paths, graph }) => {
        // The watcher fires once on startup with `paths: []` (the initial
        // graph build). Skip it; clients only care about deltas.
        if (closed || paths.length === 0) return;
        notify(
          JSON.stringify({
            jsonrpc: '2.0',
            method: 'notifications/file_changed',
            params: {
              paths,
              scannedFiles: graph.scannedFiles,
              timestampMs: Date.now(),
            },
          }),
        );
        await options.sessionRecorder.recordFileWatch(paths);
      },
    });
    try {
      await watchHandle.ready;
    } catch {
      // Initial scan failure should not take the server down.
    }
  }

  function close(): Promise<void> {
    closed = true;
    if (!closePromise) closePromise = runClose();
    return closePromise;
  }

  async function runClose(): Promise<void> {
    const handle = watchHandle;
    watchHandle = null;
    if (handle) handle.close();

    cancelToolWatches(options.toolWatches);

    if (watchStartPromise) {
      await watchStartPromise.catch(() => undefined);
      watchStartPromise = null;
    }
    if (handle) await handle.closed.catch(() => undefined);
    await options.sessionRecorder.flush().catch(() => undefined);
  }

  return { ensureFileWatcherStarted, close };
}

function cancelToolWatches(toolWatches: Map<string, () => void>): void {
  for (const cancel of toolWatches.values()) {
    try {
      cancel();
    } catch {
      // Best-effort: shutdown should continue after one bad cancel hook.
    }
  }
  toolWatches.clear();
}
