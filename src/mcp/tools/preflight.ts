import { computePreflight } from '../../core/preflight.js';
import type { PreflightMode } from '../../types.js';
import type { McpTool } from './_shared.js';

const PREFLIGHT_MODES: readonly PreflightMode[] = ['before_edit', 'before_commit', 'before_merge'];

export const preflightTool: McpTool = {
  name: 'projscan_preflight',
  description:
    'Answer whether an agent can safely proceed before edits, commit, or merge. Returns proceed, caution, or block with evidence and suggested next tool calls.',
  inputSchema: {
    type: 'object',
    properties: {
      mode: {
        type: 'string',
        enum: PREFLIGHT_MODES,
        description: 'before_edit, before_commit, or before_merge. Default: before_edit.',
      },
      base_ref: {
        type: 'string',
        description: 'Optional git base ref for before_commit/before_merge checks.',
      },
      head_ref: {
        type: 'string',
        description: 'Optional git head ref for before_merge review checks.',
      },
      max_changed_files: {
        type: 'number',
        description: 'Optional caution threshold for changed-file count. Default: 50.',
      },
    },
  },
  handler: async (args, rootPath) => {
    return {
      report: await computePreflight(rootPath, {
        mode: readMode(args.mode),
        baseRef: readOptionalRef(args.base_ref),
        headRef: readOptionalRef(args.head_ref),
        maxChangedFiles: readOptionalPositiveInt(args.max_changed_files, 'max_changed_files'),
      }),
    };
  },
};

function readMode(value: unknown): PreflightMode {
  if (value === undefined) return 'before_edit';
  if (typeof value === 'string' && (PREFLIGHT_MODES as readonly string[]).includes(value)) {
    return value as PreflightMode;
  }
  throw new Error(
    `Unsupported mode ${String(value)}. Supported modes: ${PREFLIGHT_MODES.join(', ')}`,
  );
}

function readOptionalPositiveInt(value: unknown, label: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new Error(`${label} must be a positive integer`);
  }
  return value;
}

function readOptionalRef(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}
