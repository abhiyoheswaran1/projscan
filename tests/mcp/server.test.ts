import { describe, it, expect, vi } from 'vitest';
import { createMcpServer } from '../../src/mcp/server.js';
import { createMcpMessageHandler } from '../../src/mcp/serverMessageHandling.js';
import { MAX_JSONRPC_MESSAGE_BYTES, parseJsonRpcMessage } from '../../src/mcp/serverMessage.js';
import { getToolDefinitions } from '../../src/mcp/tools.js';

async function send(
  server: ReturnType<typeof createMcpServer>,
  message: unknown,
): Promise<unknown> {
  const line = JSON.stringify(message);
  const raw = await server.handleMessage(line);
  return raw === null ? null : JSON.parse(raw);
}

describe('MCP server', () => {
  it('responds to initialize with protocol + server info', async () => {
    const server = createMcpServer(process.cwd());
    const response = (await send(server, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05' },
    })) as {
      id: number;
      result: { serverInfo: { name: string }; capabilities: { tools: unknown } };
    };

    expect(response.id).toBe(1);
    expect(response.result.serverInfo.name).toBe('projscan');
    expect(response.result.capabilities.tools).toBeDefined();
  });

  it('ignores notifications (no response)', async () => {
    const server = createMcpServer(process.cwd());
    const response = await send(server, {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(response).toBeNull();
  });

  it('ignores request notifications for known methods', async () => {
    const server = createMcpServer(process.cwd());

    await expect(
      send(server, {
        jsonrpc: '2.0',
        method: 'ping',
      }),
    ).resolves.toBeNull();
    await expect(
      send(server, {
        jsonrpc: '2.0',
        method: 'tools/list',
      }),
    ).resolves.toBeNull();
  });

  it('returns tool definitions on tools/list', async () => {
    const server = createMcpServer(process.cwd());
    const response = (await send(server, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    })) as { result: { tools: Array<{ name: string }> } };

    const names = response.result.tools.map((t) => t.name);
    expect(names).toContain('projscan_doctor');
    expect(names).toContain('projscan_hotspots');
    expect(names).toContain('projscan_file');
    expect(names).toContain('projscan_coupling');
    expect(names.length).toBe(getToolDefinitions().length);
  });

  it('returns MethodNotFound for unknown method', async () => {
    const server = createMcpServer(process.cwd());
    const response = (await send(server, {
      jsonrpc: '2.0',
      id: 3,
      method: 'does/not/exist',
    })) as { error: { code: number; message: string } };
    expect(response.error.code).toBe(-32601);
  });

  it('returns ParseError for invalid JSON', async () => {
    const server = createMcpServer(process.cwd());
    const raw = await server.handleMessage('{not json');
    expect(raw).not.toBeNull();
    const response = JSON.parse(raw as string) as { error: { code: number } };
    expect(response.error.code).toBe(-32700);
  });

  it('returns InvalidRequest when jsonrpc version is missing', async () => {
    const server = createMcpServer(process.cwd());
    const raw = await server.handleMessage(JSON.stringify({ id: 1, method: 'ping' }));
    expect(raw).not.toBeNull();
    const response = JSON.parse(raw as string) as { error: { code: number } };
    expect(response.error.code).toBe(-32600);
  });

  it('preserves message parser edge cases', async () => {
    const server = createMcpServer(process.cwd());

    await expect(server.handleMessage('   ')).resolves.toBeNull();

    const raw = await server.handleMessage(JSON.stringify({ id: 'bad-request', method: 'ping' }));
    expect(raw).not.toBeNull();
    const response = JSON.parse(raw as string) as { id: string; error: { code: number } };
    expect(response.id).toBe('bad-request');
    expect(response.error.code).toBe(-32600);
  });

  it('returns method-not-found for entirely unknown JSON-RPC method', async () => {
    const server = createMcpServer(process.cwd());
    const response = (await send(server, {
      jsonrpc: '2.0',
      id: 103,
      method: 'totally/made/up',
    })) as { error?: { code: number; message: string } };
    expect(response.error?.code).toBe(-32601);
  });

  it('returns MethodNotFound for Object.prototype property names', async () => {
    const server = createMcpServer(process.cwd());
    for (const method of ['toString', 'constructor', 'valueOf', 'hasOwnProperty']) {
      const response = (await send(server, {
        jsonrpc: '2.0',
        id: method,
        method,
      })) as { error?: { code: number; message: string } };
      expect(response.error?.code).toBe(-32601);
      expect(response.error?.message).toContain(`Method not found: ${method}`);
    }
  });

  it('rejects non-scalar ids and non-object requests without echoing invalid ids', async () => {
    const server = createMcpServer(process.cwd());

    for (const invalidId of [{ nested: 1 }, true, false, [1, 2]]) {
      const response = (await send(server, {
        jsonrpc: '2.0',
        id: invalidId,
        method: 'ping',
      })) as { id: unknown; error?: { code: number } };
      expect(response.id).toBeNull();
      expect(response.error?.code).toBe(-32600);

      const missingVersion = (await send(server, {
        id: invalidId,
        method: 'ping',
      })) as { id: unknown; error?: { code: number } };
      expect(missingVersion.id).toBeNull();
      expect(missingVersion.error?.code).toBe(-32600);
    }

    for (const nonObject of [[], 'ping', 42, true, null]) {
      const response = (await send(server, nonObject)) as {
        id: unknown;
        error?: { code: number };
      };
      expect(response.id).toBeNull();
      expect(response.error?.code).toBe(-32600);
    }
  });

  it('rejects oversized messages without invoking JSON.parse', async () => {
    const server = createMcpServer(process.cwd());
    const parseSpy = vi.spyOn(JSON, 'parse');
    const oversized = 'x'.repeat(MAX_JSONRPC_MESSAGE_BYTES + 1);

    const parsed = parseJsonRpcMessage(oversized);
    expect(parsed.kind).toBe('error');
    if (parsed.kind === 'error') {
      expect(parsed.response.id).toBeNull();
      expect(parsed.response.error?.code).toBe(-32600);
      expect(parsed.response.error?.message).toBe('Message exceeds maximum size');
    }

    const raw = await server.handleMessage(oversized);
    expect(raw).not.toBeNull();
    expect(parseSpy).not.toHaveBeenCalled();

    parseSpy.mockRestore();
    const response = JSON.parse(raw as string) as {
      id: unknown;
      error?: { code: number; message: string };
    };
    expect(response.id).toBeNull();
    expect(response.error?.code).toBe(-32600);
    expect(response.error?.message).toBe('Message exceeds maximum size');
  });

  it('returns an InternalError JSON-RPC response when serialization fails', async () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    const handleMessage = createMcpMessageHandler({
      initialize: (id) => ({ jsonrpc: '2.0', id, result: circular }),
      toolsList: (id) => ({ jsonrpc: '2.0', id, result: { value: BigInt(1) } }),
      toolsCall: (id) => ({ jsonrpc: '2.0', id, result: {} }),
      promptsList: (id) => ({ jsonrpc: '2.0', id, result: {} }),
      promptsGet: (id) => ({ jsonrpc: '2.0', id, result: {} }),
      resourcesList: (id) => ({ jsonrpc: '2.0', id, result: {} }),
      resourcesRead: (id) => ({ jsonrpc: '2.0', id, result: {} }),
    });

    const circularRaw = await handleMessage(
      JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'initialize' }),
    );
    expect(circularRaw).not.toBeNull();
    expect(JSON.parse(circularRaw as string)).toEqual({
      jsonrpc: '2.0',
      id: 7,
      error: { code: -32603, message: 'Failed to serialize response' },
    });

    const bigintRaw = await handleMessage(
      JSON.stringify({ jsonrpc: '2.0', id: 'big', method: 'tools/list' }),
    );
    expect(bigintRaw).not.toBeNull();
    expect(JSON.parse(bigintRaw as string)).toEqual({
      jsonrpc: '2.0',
      id: 'big',
      error: { code: -32603, message: 'Failed to serialize response' },
    });
  });

});
