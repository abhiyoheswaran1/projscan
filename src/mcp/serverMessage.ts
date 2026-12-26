import {
  fail,
  JSONRPC_ERROR,
  type JsonRpcId,
  type JsonRpcRequest,
  type JsonRpcResponse,
} from './serverDispatch.js';

export const MAX_JSONRPC_MESSAGE_BYTES = 4 * 1024 * 1024;

export type ParsedJsonRpcMessage =
  | { kind: 'empty' }
  | { kind: 'error'; response: JsonRpcResponse }
  | { kind: 'request'; request: JsonRpcRequest };

export function parseJsonRpcMessage(line: string): ParsedJsonRpcMessage {
  if (exceedsMaxMessageSize(line)) {
    return {
      kind: 'error',
      response: fail(null, JSONRPC_ERROR.InvalidRequest, 'Message exceeds maximum size'),
    };
  }

  const trimmed = line.trim();
  if (!trimmed) return { kind: 'empty' };

  const parsed = parseJson(trimmed);
  if (!parsed.ok) {
    return { kind: 'error', response: fail(null, JSONRPC_ERROR.ParseError, 'Invalid JSON') };
  }

  if (!isJsonRpcRequest(parsed.value)) {
    return {
      kind: 'error',
      response: fail(
        requestId(parsed.value),
        JSONRPC_ERROR.InvalidRequest,
        'Invalid JSON-RPC request',
      ),
    };
  }

  return { kind: 'request', request: parsed.value };
}

function exceedsMaxMessageSize(line: string): boolean {
  if (line.length > MAX_JSONRPC_MESSAGE_BYTES) return true;
  if (line.length * 3 <= MAX_JSONRPC_MESSAGE_BYTES) return false;
  return Buffer.byteLength(line, 'utf-8') > MAX_JSONRPC_MESSAGE_BYTES;
}

function parseJson(raw: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidJsonRpcId(value: unknown): value is JsonRpcId {
  return value === null || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));
}

function isJsonRpcRequest(value: unknown): value is JsonRpcRequest {
  if (!isPlainObject(value)) return false;
  if (value.jsonrpc !== '2.0' || typeof value.method !== 'string') return false;
  return !('id' in value) || value.id === undefined || isValidJsonRpcId(value.id);
}

function requestId(value: unknown): JsonRpcId {
  if (!isPlainObject(value) || !('id' in value)) return null;
  return isValidJsonRpcId(value.id) ? value.id : null;
}
