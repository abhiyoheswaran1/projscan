import { getToolDefinitions, getToolHandler } from './tools.js';
import { getPromptDefinitions, getPrompt } from './prompts.js';
import { getResourceDefinitions, readResource } from './resources.js';
import { applyToolBudgetAndCost, formatToolContent } from './serverPayload.js';
import {
  fail,
  JSONRPC_ERROR,
  ok,
  type JsonRpcId,
  type JsonRpcResponse,
  type McpDispatchHandlers,
} from './serverDispatch.js';
import { withProgress } from './progress.js';
import { buildProgressEmitter, createToolContext } from './serverContext.js';
import type { McpServerLifecycle } from './serverLifecycle.js';
import type { ServerSessionRecorder } from './serverSession.js';

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'];
const PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

type NotifyTransport = (payload: string) => void;

export interface CreateMcpDispatchHandlersOptions {
  rootPath: string;
  serverVersion: string;
  watchEnabled: boolean;
  notify?: NotifyTransport;
  toolWatches: Map<string, () => void>;
  lifecycle: McpServerLifecycle;
  sessionRecorder: ServerSessionRecorder;
}

export function createMcpDispatchHandlers(
  options: CreateMcpDispatchHandlersOptions,
): McpDispatchHandlers {
  return {
    initialize: (id, params) => handleInitialize(id, params, options),
    toolsList: (id) => ok(id, { tools: getToolDefinitions() }),
    toolsCall: (id, params) => handleToolsCall(id, params, options),
    promptsList: (id) => ok(id, { prompts: getPromptDefinitions() }),
    promptsGet: (id, params) => handlePromptsGet(id, params, options.rootPath),
    resourcesList: (id) => ok(id, { resources: getResourceDefinitions() }),
    resourcesRead: (id, params) => handleResourcesRead(id, params, options.rootPath),
  };
}

async function handleInitialize(
  id: JsonRpcId,
  rawParams: unknown,
  options: CreateMcpDispatchHandlersOptions,
): Promise<JsonRpcResponse> {
  const params = asParamsObject(rawParams);
  if (!params) return fail(id, JSONRPC_ERROR.InvalidParams, 'Invalid initialize params');
  const negotiated = negotiateProtocolVersion(params.protocolVersion);
  await options.lifecycle.ensureFileWatcherStarted();
  return ok(id, {
    protocolVersion: negotiated,
    serverInfo: { name: 'projscan', version: options.serverVersion },
    capabilities: {
      tools: { listChanged: false },
      prompts: { listChanged: false },
      resources: { listChanged: false, subscribe: false },
      logging: {},
      ...(options.watchEnabled
        ? { experimental: { fileChanged: { method: 'notifications/file_changed' } } }
        : {}),
    },
  });
}

async function handleToolsCall(
  id: JsonRpcId,
  rawParams: unknown,
  options: CreateMcpDispatchHandlersOptions,
): Promise<JsonRpcResponse> {
  const parsed = validateToolCallParams(rawParams);
  if (!parsed.ok) return fail(id, JSONRPC_ERROR.InvalidParams, parsed.message);
  const { name, args, progressToken } = parsed;
  const handler = getToolHandler(name);
  if (!handler) return fail(id, JSONRPC_ERROR.MethodNotFound, `Unknown tool: ${name}`);

  try {
    const emit = buildProgressEmitter(options.notify, progressToken);
    const ctx = createToolContext(options.notify, options.toolWatches);
    const result = await withProgress(emit, () => handler(args, options.rootPath, ctx));
    const { payload, estimatedTokens } = applyToolBudgetAndCost(result, args);
    // Record AFTER budgeting so the cost we log is the cost the
    // agent actually pays, not the pre-truncation payload size.
    await options.sessionRecorder.recordToolCall(name, result, estimatedTokens);
    const content = formatToolContent(payload, args.stream === true);
    return ok(id, { content, isError: false });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return ok(id, {
      content: [{ type: 'text', text: `Error: ${message}` }],
      isError: true,
    });
  }
}

async function handlePromptsGet(
  id: JsonRpcId,
  rawParams: unknown,
  rootPath: string,
): Promise<JsonRpcResponse> {
  const parsed = validatePromptGetParams(rawParams);
  if (!parsed.ok) return fail(id, JSONRPC_ERROR.InvalidParams, parsed.message);
  try {
    const result = await getPrompt(parsed.name, parsed.args, rootPath);
    return ok(id, result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return fail(id, JSONRPC_ERROR.InvalidParams, message);
  }
}

async function handleResourcesRead(
  id: JsonRpcId,
  rawParams: unknown,
  rootPath: string,
): Promise<JsonRpcResponse> {
  const parsed = validateResourceReadParams(rawParams);
  if (!parsed.ok) return fail(id, JSONRPC_ERROR.InvalidParams, parsed.message);
  try {
    const content = await readResource(parsed.uri, rootPath);
    return ok(id, { contents: [content] });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return fail(id, JSONRPC_ERROR.InvalidParams, message);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asParamsObject(rawParams: unknown): Record<string, unknown> | null {
  if (rawParams === undefined) return {};
  return isPlainObject(rawParams) ? rawParams : null;
}

function asArgumentsObject(rawArgs: unknown): Record<string, unknown> | null {
  if (rawArgs === undefined) return {};
  return isPlainObject(rawArgs) ? rawArgs : null;
}

function negotiateProtocolVersion(requested: unknown): string {
  return typeof requested === 'string' && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
    ? requested
    : PROTOCOL_VERSION;
}

function validateRequiredString(
  value: unknown,
  missingMessage: string,
  invalidMessage: string,
): { ok: true; value: string } | { ok: false; message: string } {
  if (value === undefined || value === '') return { ok: false, message: missingMessage };
  if (typeof value !== 'string') return { ok: false, message: invalidMessage };
  return { ok: true, value };
}

function validateToolCallParams(
  rawParams: unknown,
):
  | { ok: true; name: string; args: Record<string, unknown>; progressToken: unknown }
  | { ok: false; message: string } {
  const params = asParamsObject(rawParams);
  if (!params) return { ok: false, message: 'Invalid tools/call params' };
  const nameCheck = validateRequiredString(
    params.name,
    'Missing tool name',
    'Tool name must be a non-empty string',
  );
  if (!nameCheck.ok) return nameCheck;
  const args = asArgumentsObject(params.arguments);
  if (!args) return { ok: false, message: 'Tool arguments must be an object' };
  const meta = isPlainObject(params._meta) ? params._meta : undefined;
  return { ok: true, name: nameCheck.value, args, progressToken: meta?.progressToken };
}

function validatePromptGetParams(
  rawParams: unknown,
): { ok: true; name: string; args: Record<string, unknown> } | { ok: false; message: string } {
  const params = asParamsObject(rawParams);
  if (!params) return { ok: false, message: 'Invalid prompts/get params' };
  const nameCheck = validateRequiredString(
    params.name,
    'Missing prompt name',
    'Prompt name must be a non-empty string',
  );
  if (!nameCheck.ok) return nameCheck;
  const args = asArgumentsObject(params.arguments);
  if (!args) return { ok: false, message: 'Prompt arguments must be an object' };
  return { ok: true, name: nameCheck.value, args };
}

function validateResourceReadParams(
  rawParams: unknown,
): { ok: true; uri: string } | { ok: false; message: string } {
  const params = asParamsObject(rawParams);
  if (!params) return { ok: false, message: 'Invalid resources/read params' };
  const uriCheck = validateRequiredString(
    params.uri,
    'Missing resource uri',
    'Resource uri must be a non-empty string',
  );
  if (!uriCheck.ok) return uriCheck;
  return { ok: true, uri: uriCheck.value };
}
