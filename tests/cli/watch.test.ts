import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Command } from 'commander';

const state = vi.hoisted(() => ({
  program: null as Command | null,
  capturedOptions: null as null | {
    onChange: (evt: { paths: string[]; graph: unknown }) => Promise<void>;
    onError?: (err: Error) => void;
  },
  config: {
    ignore: ['generated/**'],
    disableRules: ['disabled-rule'],
  },
  scanRepository: vi.fn(async () => ({
    files: [{ relativePath: 'src/a.ts', absolutePath: '/repo/src/a.ts' }],
    scanDurationMs: 1,
  })),
  collectIssues: vi.fn(async () => [
    {
      id: 'disabled-rule',
      title: 'Disabled',
      description: 'Should be removed by applyConfigToIssues',
      severity: 'error',
      category: 'quality',
    },
  ]),
  applyConfigToIssues: vi.fn((issues: unknown[]) => issues.slice(1)),
  close: vi.fn(),
  ready: Promise.resolve(),
  resolveClosed: (() => undefined) as () => void,
  closedPromise: Promise.resolve(),
  reset() {
    this.capturedOptions = null;
    this.scanRepository.mockClear();
    this.collectIssues.mockClear();
    this.applyConfigToIssues.mockClear();
    this.close.mockClear();
    this.ready = Promise.resolve();
    this.closedPromise = new Promise<void>((resolve) => {
      this.resolveClosed = resolve;
    });
  },
}));

vi.mock('../../src/cli/_shared.js', async () => {
  const { Command } = await import('commander');
  state.program = new Command();
  return {
    program: state.program,
    getRootPath: () => '/repo',
    loadProjectConfig: vi.fn(async () => state.config),
    setupLogLevel: vi.fn(),
    maybeCompactBanner: vi.fn(),
    assertFormatSupported: vi.fn(() => 'console'),
  };
});

vi.mock('../../src/core/watcher.js', () => ({
  startWatcher: vi.fn((_root: string, options: typeof state.capturedOptions) => {
    state.capturedOptions = options;
    return {
      close: state.close,
      ready: state.ready,
      get closed() {
        return state.closedPromise;
      },
    };
  }),
}));

vi.mock('../../src/core/repositoryScanner.js', () => ({
  scanRepository: state.scanRepository,
}));

vi.mock('../../src/core/issueEngine.js', () => ({
  collectIssues: state.collectIssues,
}));

vi.mock('../../src/utils/config.js', () => ({
  applyConfigToIssues: state.applyConfigToIssues,
}));

import { registerWatch } from '../../src/cli/commands/watch.js';

describe('watch command', () => {
  const originalOn = process.on.bind(process);
  let signalHandlers: Map<string, () => void>;
  let exitSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    state.reset();
    signalHandlers = new Map();
    vi.spyOn(process, 'on').mockImplementation(((event: string, listener: () => void) => {
      if (event === 'SIGINT' || event === 'SIGTERM') {
        signalHandlers.set(event, listener);
        return process;
      }
      return originalOn(event, listener);
    }) as typeof process.on);
    exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads project config for scans/issues and awaits handle.closed before exiting on shutdown', async () => {
    registerWatch();
    const parsePromise = state.program!.parseAsync(['node', 'projscan', 'watch']);

    // Wait for registration of SIGINT/SIGTERM after handle.ready resolves.
    for (let i = 0; i < 20 && !signalHandlers.has('SIGINT'); i += 1) {
      await Promise.resolve();
    }

    expect(state.capturedOptions).not.toBeNull();
    await state.capturedOptions?.onChange({ paths: ['src/a.ts'], graph: {} });

    expect(state.scanRepository).toHaveBeenCalledWith('/repo', { ignore: ['generated/**'] });
    expect(state.collectIssues).toHaveBeenCalledWith(
      '/repo',
      [{ relativePath: 'src/a.ts', absolutePath: '/repo/src/a.ts' }],
      { disableRules: ['disabled-rule'] },
    );
    expect(state.applyConfigToIssues).toHaveBeenCalledTimes(1);
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('100/100'));

    const onSigint = signalHandlers.get('SIGINT');
    expect(onSigint).toBeDefined();
    onSigint?.();
    // Re-entrant signal must be ignored.
    signalHandlers.get('SIGTERM')?.();

    expect(state.close).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(exitSpy).not.toHaveBeenCalled();

    state.resolveClosed();
    for (let i = 0; i < 20 && exitSpy.mock.calls.length === 0; i += 1) {
      await Promise.resolve();
    }
    expect(exitSpy).toHaveBeenCalledWith(0);

    // parsePromise intentionally never resolves in watch mode.
    void parsePromise;
  });
});
