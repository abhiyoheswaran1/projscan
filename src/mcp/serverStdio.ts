import readline from 'node:readline';
import { Transform } from 'node:stream';
import { fail, JSONRPC_ERROR } from './serverDispatch.js';
import { MAX_JSONRPC_MESSAGE_BYTES } from './serverMessage.js';
import type { McpServerHandle, McpServerOptions } from './serverTypes.js';

export interface RunMcpServerOptions {
  /** 1.3+ - emit notifications/file_changed on source-file changes. */
  watch?: boolean;
}

export type McpServerFactory = (rootPath: string, options?: McpServerOptions) => McpServerHandle;

export async function runMcpServerStdio(
  rootPath: string,
  runOptions: RunMcpServerOptions,
  createServer: McpServerFactory,
): Promise<void> {
  let closed = false;
  const server = createServer(rootPath, {
    notify: (payload) => {
      if (!closed) process.stdout.write(payload + '\n');
    },
    watch: runOptions.watch,
  });

  const watchSuffix = runOptions.watch ? ' [watch on]' : '';
  process.stderr.write(`[projscan-mcp] listening on stdio (root=${rootPath})${watchSuffix}\n`);

  const boundedInput = createBoundedLineStream(MAX_JSONRPC_MESSAGE_BYTES, () => {
    writeOversizedError(() => closed);
  });
  process.stdin.pipe(boundedInput);
  const rl = readline.createInterface({
    input: boundedInput,
    crlfDelay: Infinity,
  });

  const inFlight = new Set<Promise<void>>();
  rl.on('line', (line) => {
    trackInFlight(inFlight, handleStdioLine(server, line));
  });

  try {
    await waitForReadlineClose(rl);
  } finally {
    process.stdin.unpipe(boundedInput);
    boundedInput.destroy();
  }

  await Promise.allSettled(inFlight);
  closed = true;
  await server.close();
}

export function createBoundedLineStream(
  maxBytes: number,
  onOversized: () => void,
): Transform {
  let lineBytes = 0;
  let dropping = false;

  return new Transform({
    transform(chunk: Buffer | string, encoding, callback) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding);
      let start = 0;
      while (start < buf.length) {
        const nlIdx = findLineBreak(buf, start);
        if (nlIdx === -1) {
          if (!dropping) {
            const remaining = buf.length - start;
            if (lineBytes + remaining > maxBytes) {
              dropping = true;
              onOversized();
            } else {
              lineBytes += remaining;
              this.push(buf.subarray(start));
            }
          }
          break;
        }

        if (dropping) {
          dropping = false;
          lineBytes = 0;
          start = nlIdx + 1;
          continue;
        }

        const segLen = nlIdx - start;
        if (lineBytes + segLen > maxBytes) {
          onOversized();
          lineBytes = 0;
          start = nlIdx + 1;
          continue;
        }

        this.push(buf.subarray(start, nlIdx + 1));
        lineBytes = 0;
        start = nlIdx + 1;
      }
      callback();
    },
  });
}

function findLineBreak(buf: Buffer, offset: number): number {
  const lf = buf.indexOf(0x0a, offset);
  const cr = buf.indexOf(0x0d, offset);
  if (lf === -1) return cr;
  if (cr === -1) return lf;
  return Math.min(lf, cr);
}

function writeOversizedError(isClosed: () => boolean): void {
  if (isClosed()) return;
  const response = fail(null, JSONRPC_ERROR.InvalidRequest, 'Message exceeds maximum size');
  process.stdout.write(JSON.stringify(response) + '\n');
}

async function waitForReadlineClose(rl: readline.Interface): Promise<void> {
  const onSignal = (): void => {
    rl.close();
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  try {
    await new Promise<void>((resolve) => {
      rl.once('close', resolve);
    });
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
}

function trackInFlight(inFlight: Set<Promise<void>>, task: Promise<void>): void {
  inFlight.add(task);
  void task.finally(() => {
    inFlight.delete(task);
  });
}

async function handleStdioLine(server: McpServerHandle, line: string): Promise<void> {
  try {
    const response = await server.handleMessage(line);
    if (response !== null) {
      process.stdout.write(response + '\n');
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`[projscan-mcp] error: ${message}\n`);
  }
}
