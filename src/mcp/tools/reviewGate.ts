import { computeReviewGate } from '../../core/reviewGate.js';
import { loadConfig } from '../../utils/config.js';
import { resolveContainedReadPath } from '../../utils/containedPath.js';
import type { McpTool } from './_shared.js';

export const reviewGateTool: McpTool = {
  name: 'projscan_review_gate',
  description:
    'Run the local Review Gate for reviewer readiness. Returns the Review Gate status, allow-review decision, proof debt, recontract guidance, required reviewers, next commands, PR-comment Markdown, and embedded Proof Broker evidence without executing proof commands.',
  inputSchema: {
    type: 'object',
    properties: {
      intent: {
        type: 'string',
        description: 'Plain-language change intent to contract before or during work.',
      },
      contract_path: {
        type: 'string',
        description: 'Optional local Proof Contract JSON path for review-gate validation.',
      },
      save_contract_path: {
        type: 'string',
        description: 'Optional local path to write the generated Proof Contract in intent mode.',
      },
      output_passport_path: {
        type: 'string',
        description: 'Optional local passport JSON path under .projscan/passport.json.',
      },
      output_path: {
        type: 'string',
        description: 'Optional local Review Gate JSON path under .projscan/review-gate.json.',
      },
      max_files: {
        type: 'number',
        description: 'Maximum likely touched files to include. Default: 5, max: 25.',
      },
      feedback_path: {
        type: 'string',
        description: 'Optional local feedback artifact path to apply as trust memory.',
      },
      base_ref: {
        type: 'string',
        description: 'Optional git base ref for changed-file detection.',
      },
      ledger_path: {
        type: 'string',
        description: 'Optional local Proof Ledger JSONL path.',
      },
      max_tokens: {
        type: 'number',
        description: 'Cap the response to roughly this many tokens.',
      },
    },
  },
  handler: async (args, rootPath) => {
    const feedbackPath = stringArg(args.feedback_path, 'feedback_path');
    if (feedbackPath !== undefined) {
      await resolveContainedReadPath(rootPath, feedbackPath, {
        rejectAbsolute: true,
        label: 'feedback_path',
      });
    }
    const { config } = await loadConfig(rootPath);
    return {
      reviewGate: await computeReviewGate(rootPath, {
        intent: stringArg(args.intent, 'intent'),
        contractPath: stringArg(args.contract_path, 'contract_path'),
        saveContractPath: stringArg(args.save_contract_path, 'save_contract_path'),
        outputPassportPath: stringArg(args.output_passport_path, 'output_passport_path'),
        outputPath: stringArg(args.output_path, 'output_path'),
        maxFiles: finiteNumberArg(args.max_files),
        feedbackPath,
        baseRef: stringArg(args.base_ref, 'base_ref'),
        ledgerPath: stringArg(args.ledger_path, 'ledger_path'),
        proofRecipes: config.proofRecipes,
      }),
    };
  },
};

function stringArg(value: unknown, label: string): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (value.includes('\0')) {
    throw new Error(`${label} must not contain NUL bytes`);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function finiteNumberArg(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
