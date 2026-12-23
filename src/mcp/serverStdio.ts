import readline from 'node:readline';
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
  const server = createServer(rootPath, {
    notify: (payload) => {
      process.stdout.write(payload + '\n');
    },
    watch: runOptions.watch,
  });

  const watchSuffix = runOptions.watch ? ' [watch on]' : '';
  process.stderr.write(`[projscan-mcp] listening on stdio (root=${rootPath})${watchSuffix}\n`);

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  const inFlight = new Set<Promise<void>>();
  rl.on('line', (line) => {
    trackInFlight(inFlight, handleStdioLine(server, line));
  });

  await new Promise<void>((resolve) => {
    rl.once('close', resolve);
  });

  await Promise.allSettled(inFlight);
  await server.close();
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
