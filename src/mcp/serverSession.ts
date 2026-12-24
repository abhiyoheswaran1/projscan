import {
  loadSession,
  recordEvent,
  recordTouch,
  saveSession,
  type Session,
} from '../core/session.js';
import { extractTouchedPaths } from './sessionTouchScanner.js';

export interface ServerSessionRecorder {
  recordToolCall(name: string, result: unknown, estimatedTokens?: number): Promise<void>;
  recordFileWatch(paths: string[]): Promise<void>;
  flush(): Promise<void>;
}

const SESSION_READ_TOOLS = new Set(['projscan_session', 'projscan_cost_summary']);

export function createServerSessionRecorder(rootPath: string): ServerSessionRecorder {
  let pending: Promise<void> = Promise.resolve();

  function enqueueMutation(mutate: (sess: Session) => void): Promise<void> {
    const run = pending.then(async () => {
      try {
        const { session: sess } = await loadSession(rootPath);
        mutate(sess);
        await saveSession(rootPath, sess);
      } catch {
        // Session recording is best-effort.
      }
    });
    pending = run.catch(() => {});
    return run;
  }

  async function recordToolCall(
    name: string,
    result: unknown,
    estimatedTokens?: number,
  ): Promise<void> {
    if (SESSION_READ_TOOLS.has(name)) return;
    await enqueueMutation((sess) => {
      const data = eventCostData(estimatedTokens);
      recordEvent(sess, `tool-call:${name}`, data);
      for (const touchedPath of extractTouchedPaths(result)) {
        recordTouch(sess, touchedPath, 'tool-result');
      }
    });
  }

  async function recordFileWatch(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    await enqueueMutation((sess) => {
      for (const touchedPath of paths) recordTouch(sess, touchedPath, 'fs-watch');
      recordEvent(sess, 'fs-watch:batch', { count: paths.length });
    });
  }

  async function flush(): Promise<void> {
    await pending;
  }

  return {
    recordToolCall,
    recordFileWatch,
    flush,
  };
}

function eventCostData(estimatedTokens: number | undefined): Record<string, unknown> | undefined {
  return typeof estimatedTokens === 'number' && Number.isFinite(estimatedTokens)
    ? { estimatedTokens }
    : undefined;
}
