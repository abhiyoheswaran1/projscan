import { computeAssess } from '../../core/assess.js';
import { resolveContainedReadPath } from '../../utils/containedPath.js';
import type { AssessMode } from '../../types/assess.js';
import type { McpTool } from './_shared.js';

const ASSESS_MODE_LIST: readonly AssessMode[] = ['standard', 'fix-first', 'ship-readiness'];
const ASSESS_MODES = new Set<AssessMode>(ASSESS_MODE_LIST);

export const assessTool: McpTool = {
  name: 'projscan_assess',
  description:
    'Run a proof-first engineering assessment. Returns Proof Cards with local evidence, fix-first guidance, risk delta, verification commands, and ship-readiness wording.',
  inputSchema: {
    type: 'object',
    properties: {
      goal: {
        type: 'string',
        description: 'Plain-language assessment goal. Example: "make this repo safer to ship".',
      },
      mode: {
        type: 'string',
        enum: ASSESS_MODE_LIST,
        description:
          'Assessment mode: standard, fix-first, or ship-readiness. fix-first returns the shortest action queue.',
      },
      max_cards: {
        type: 'number',
        description: 'Maximum Proof Cards to return. Default: 5, max: 25.',
      },
      feedback_path: {
        type: 'string',
        description: 'Optional local feedback artifact path to apply as trust memory.',
      },
      max_tokens: {
        type: 'number',
        description: 'Cap the response to roughly this many tokens.',
      },
    },
  },
  handler: async (args, rootPath) => {
    const feedbackPath = typeof args.feedback_path === 'string' ? args.feedback_path : undefined;
    if (feedbackPath !== undefined) {
      await resolveContainedReadPath(rootPath, feedbackPath, {
        rejectAbsolute: true,
        label: 'feedback_path',
      });
    }
    return {
      assess: await computeAssess(rootPath, {
        goal: typeof args.goal === 'string' ? args.goal : undefined,
        mode: parseMode(args.mode),
        maxCards: parseMaxCards(args.max_cards),
        feedbackPath,
      }),
    };
  },
};

function parseMode(value: unknown): AssessMode | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string' && ASSESS_MODES.has(value as AssessMode)) {
    return value as AssessMode;
  }
  throw new Error(
    `Unsupported mode ${String(value)}. Supported modes: ${ASSESS_MODE_LIST.join(', ')}`,
  );
}

function parseMaxCards(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new Error('max_cards must be a positive integer');
  }
  return value;
}
