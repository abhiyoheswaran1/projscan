import readline from 'node:readline';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runMcpServerStdio } from '../../src/mcp/serverStdio.js';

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
});
