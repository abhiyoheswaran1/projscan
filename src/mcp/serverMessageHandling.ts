import {
  dispatchMcpRequest,
  fail,
  JSONRPC_ERROR,
  type JsonRpcResponse,
  type McpDispatchHandlers,
} from './serverDispatch.js';
import { parseJsonRpcMessage } from './serverMessage.js';
import type { McpServerHandle } from './serverTypes.js';

export function createMcpMessageHandler(
  dispatchHandlers: McpDispatchHandlers,
): McpServerHandle['handleMessage'] {
  return async function handleMessage(line: string): Promise<string | null> {
    const parsed = parseJsonRpcMessage(line);
    if (parsed.kind === 'empty') return null;
    if (parsed.kind === 'error') return serializeResponse(parsed.response);

    const response = await dispatchMcpRequest(parsed.request, dispatchHandlers);
    if (!response) return null;
    return serializeResponse(response);
  };
}

function serializeResponse(response: JsonRpcResponse): string {
  try {
    return JSON.stringify(response);
  } catch {
    return JSON.stringify(
      fail(response.id, JSONRPC_ERROR.InternalError, 'Failed to serialize response'),
    );
  }
}
