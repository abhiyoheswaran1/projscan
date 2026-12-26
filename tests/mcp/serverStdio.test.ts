import readline from 'node:readline';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBoundedLineStream, runMcpServerStdio } from '../../src/mcp/serverStdio.js';

describe('runMcpServerStdio', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('awaits in-flight handleMessage promises before closing the server on stdin EOF', async () => {
    const input = new PassThrough();
    const realCreateInterface = readline.createInterface.bind(readline);
    vi.spyOn(readline, 'createInterface').mockImplementationOnce(() =>
      realCreateInterface({ input, crlfDelay: Infinity }),
    );

    const stdoutChunks: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      stdoutChunks.push(String(chunk));
      return true;
    }) as typeof process.stdout.write);
    vi.spyOn(process.stderr, 'write').mockImplementation((() => true) as typeof process.stderr.write);

    const events: string[] = [];
    let resolveFirst!: (value: string) => void;
    const firstResponse = new Promise<string>((resolve) => {
      resolveFirst = resolve;
    });

    const handleMessage = vi.fn(async (line: string) => {
      events.push(`start:${line}`);
      if (line === 'req-1') {
        const result = await firstResponse;
        events.push(`done:${line}`);
        return result;
      }
      events.push(`done:${line}`);
      return `resp:${line}`;
    });
    const close = vi.fn(async () => {
      events.push('close');
    });

    const runPromise = runMcpServerStdio('/tmp/repo', {}, () => ({
      handleMessage,
      close,
    }));

    input.write('req-1\nreq-2');
    input.end();

    // Give readline a tick to emit both lines and close before resolving req-1.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(close).not.toHaveBeenCalled();

    resolveFirst('resp:req-1');
    await runPromise;

    expect(close).toHaveBeenCalledTimes(1);
    expect(events.indexOf('done:req-1')).toBeGreaterThanOrEqual(0);
    expect(events.indexOf('done:req-2')).toBeGreaterThanOrEqual(0);
    expect(events.indexOf('close')).toBeGreaterThan(events.indexOf('done:req-1'));
    expect(events.indexOf('close')).toBeGreaterThan(events.indexOf('done:req-2'));
    expect(stdoutChunks).toContain('resp:req-1\n');
    expect(stdoutChunks).toContain('resp:req-2\n');
  });

  it('logs handler errors and still awaits completion before closing', async () => {
    const input = new PassThrough();
    const realCreateInterface = readline.createInterface.bind(readline);
    vi.spyOn(readline, 'createInterface').mockImplementationOnce(() =>
      realCreateInterface({ input, crlfDelay: Infinity }),
    );

    const stderrChunks: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((() => true) as typeof process.stdout.write);
    vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      stderrChunks.push(String(chunk));
      return true;
    }) as typeof process.stderr.write);

    const events: string[] = [];
    const close = vi.fn(async () => {
      events.push('close');
    });

    const runPromise = runMcpServerStdio('/tmp/repo', {}, () => ({
      handleMessage: async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
        events.push('reject');
        throw new Error('boom');
      },
      close,
    }));

    input.end('failing-request\n');
    await runPromise;

    expect(events).toEqual(['reject', 'close']);
    expect(stderrChunks.some((chunk) => chunk.includes('[projscan-mcp] error: boom'))).toBe(true);
  });

  it.each(['SIGINT', 'SIGTERM'] as const)(
    'drains in-flight requests, suppresses post-close notify, and closes on %s',
    async (signal) => {
      const input = new PassThrough();
      const realCreateInterface = readline.createInterface.bind(readline);
      vi.spyOn(readline, 'createInterface').mockImplementationOnce(() =>
        realCreateInterface({ input, crlfDelay: Infinity }),
      );

      const stdoutChunks: string[] = [];
      vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string | Uint8Array) => {
        stdoutChunks.push(String(chunk));
        return true;
      }) as typeof process.stdout.write);
      vi.spyOn(process.stderr, 'write').mockImplementation((() => true) as typeof process.stderr.write);

      const initialSigintCount = process.listenerCount('SIGINT');
      const initialSigtermCount = process.listenerCount('SIGTERM');
      const events: string[] = [];
      let resolveInFlight!: (value: string) => void;
      const inFlightPromise = new Promise<string>((resolve) => {
        resolveInFlight = resolve;
      });
      let capturedNotify: ((payload: string) => void) | undefined;

      const runPromise = runMcpServerStdio('/tmp/repo', {}, (_rootPath, options) => {
        capturedNotify = options?.notify;
        return {
          handleMessage: async (line: string) => {
            events.push(`start:${line}`);
            const result = await inFlightPromise;
            events.push(`done:${line}`);
            return result;
          },
          close: async () => {
            events.push('close');
            capturedNotify?.('{"jsonrpc":"2.0","method":"notifications/late"}');
          },
        };
      });

      input.write('req-signal\n');
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(events).toEqual(['start:req-signal']);

      process.emit(signal, signal);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(events).toEqual(['start:req-signal']);

      resolveInFlight('resp:req-signal');
      await runPromise;

      expect(events).toEqual(['start:req-signal', 'done:req-signal', 'close']);
      expect(stdoutChunks).toContain('resp:req-signal\n');
      expect(stdoutChunks.some((chunk) => chunk.includes('notifications/late'))).toBe(false);
      expect(process.listenerCount('SIGINT')).toBe(initialSigintCount);
      expect(process.listenerCount('SIGTERM')).toBe(initialSigtermCount);
    },
  );

  it('drops oversized lines without buffering and resumes for subsequent valid lines', async () => {
    const oversized = vi.fn();
    const bounded = createBoundedLineStream(16, oversized);
    const lines: string[] = [];
    const rl = readline.createInterface({ input: bounded, crlfDelay: Infinity });
    rl.on('line', (line) => {
      lines.push(line);
    });

    bounded.write('a'.repeat(40));
    bounded.write('b'.repeat(20) + '\n{"ok":1}\n');
    bounded.write('c'.repeat(17) + '\n');
    bounded.write('{"ok":2}\n');
    bounded.end();

    await new Promise<void>((resolve) => {
      rl.once('close', resolve);
    });

    expect(oversized).toHaveBeenCalledTimes(2);
    expect(lines).toEqual(['{"ok":1}', '{"ok":2}']);
  });
});
