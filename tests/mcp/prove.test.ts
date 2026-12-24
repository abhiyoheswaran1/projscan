import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { getToolDefinitions, getToolHandler } from '../../src/mcp/tools.js';
import type { ProveReport } from '../../src/types.js';

const execFileAsync = promisify(execFile);

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-mcp-prove-'));
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    JSON.stringify({
      name: 'fixture',
      version: '1.0.0',
      type: 'module',
      scripts: { test: 'vitest run' },
      devDependencies: { vitest: '^3.0.0' },
    }),
  );
  await fs.writeFile(path.join(tmp, '.gitignore'), '.env\n.projscan-memory/\n');
  await fs.mkdir(path.join(tmp, 'src/core'), { recursive: true });
  await fs.mkdir(path.join(tmp, 'tests/core'), { recursive: true });
  await fs.writeFile(
    path.join(tmp, 'src/core/bugHunt.ts'),
    "export function buildBugHuntReport(findings: string[]): string[] { return findings; }\n",
  );
  await fs.writeFile(
    path.join(tmp, 'tests/core/bugHunt.test.ts'),
    "test('builds report', () => undefined);\n",
  );
  await git(['init']);
  await git(['config', 'user.email', 'projscan@example.test']);
  await git(['config', 'user.name', 'Projscan Test']);
  await git(['add', '.']);
  await git(['commit', '-m', 'initial']);
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('lists projscan_prove MCP tool with contract inputs', () => {
  const tool = getToolDefinitions().find((entry) => entry.name === 'projscan_prove');

  expect(tool).toBeDefined();
  expect(tool?.description).toContain('Proof Contract');
  expect(tool?.description).toContain('Proof Receipt');
  expect(tool?.inputSchema.properties?.intent.description).toContain('change intent');
  expect(tool?.inputSchema.properties?.changed.description).toContain('working tree');
  expect(tool?.inputSchema.properties?.contract_path.description).toContain('contract');
  expect(tool?.inputSchema.properties?.record_command.description).toContain('Record');
  expect(tool?.inputSchema.properties?.exit_code.description).toContain('Exit code');
});

test('projscan_prove returns an intent Proof Contract', async () => {
  const handler = getToolHandler('projscan_prove');
  expect(handler).toBeDefined();

  const result = (await handler?.(
    {
      intent: 'split bugHunt.ts into ranking, evidence, and output modules',
      max_files: 3,
      save_contract_path: '.projscan/proof-contract.json',
    },
    tmp,
  )) as { prove: ProveReport };

  expect(result.prove.schemaVersion).toBe(1);
  expect(result.prove.mode).toBe('intent');
  expect(result.prove.contract?.allowedFiles).toContain('src/core/bugHunt.ts');
  expect(result.prove.contract?.proofCommands).toContain(
    'projscan assess --mode fix-first --format json',
  );
  expect((result.prove as any).verifiedWorkflow).toEqual(
    expect.objectContaining({
      phase: 'contract',
      nextCommand: result.prove.contract?.receiptCommand,
      staleProof: false,
      missingProof: true,
      failedProof: false,
    }),
  );
});

test('projscan_prove applies team proof recipes from project config', async () => {
  await fs.writeFile(
    path.join(tmp, '.projscanrc.json'),
    JSON.stringify({
      proofRecipes: [
        {
          id: 'core-critical',
          matches: ['src/core/**'],
          requiredCommands: ['npm test -- tests/core/bugHunt.test.ts -- --runInBand'],
          requiredReviewers: ['@platform'],
          forbiddenFiles: ['src/auth/**'],
        },
      ],
    }),
  );
  const handler = getToolHandler('projscan_prove');

  const result = (await handler?.(
    {
      intent: 'split bugHunt.ts into ranking, evidence, and output modules',
      max_files: 3,
    },
    tmp,
  )) as { prove: ProveReport };

  expect(result.prove.contract?.proofCommands).toContain(
    'npm test -- tests/core/bugHunt.test.ts -- --runInBand',
  );
  expect(result.prove.contract?.teamProofRecipes?.[0]?.requiredReviewers).toEqual(['@platform']);
});

test('projscan_prove records and replays proof ledger evidence', async () => {
  const handler = getToolHandler('projscan_prove');
  const contractResult = (await handler?.(
    {
      intent: 'split bugHunt.ts into ranking, evidence, and output modules',
      max_files: 3,
      save_contract_path: '.projscan/proof-contract.json',
    },
    tmp,
  )) as { prove: ProveReport };
  const command = contractResult.prove.contract?.proofCommands[0];
  expect(command).toBeDefined();

  await fs.writeFile(
    path.join(tmp, 'src/core/bugHunt.ts'),
    "export function buildBugHuntReport(findings: string[]): string[] { return findings.map(String); }\n",
  );
  const recordResult = (await handler?.(
    {
      record_command: command,
      exit_code: 0,
      duration_ms: 123,
      summary: 'passed with token=secret-value',
      log_path: '.projscan/proof-logs/mcp.log',
    },
    tmp,
  )) as { prove: ProveReport };

  expect(recordResult.prove.mode).toBe('record');
  expect(recordResult.prove.ledgerRecord?.outputSummary).toContain('token=[redacted]');

  const changedResult = (await handler?.(
    {
      changed: true,
      contract_path: '.projscan/proof-contract.json',
    },
    tmp,
  )) as { prove: ProveReport };

  expect(changedResult.prove.receipt?.proofStatus.commandsRun).toContain(command);
  expect(changedResult.prove.receipt?.proofSufficiency?.status).toBe('weak');
  expect(changedResult.prove.receipt?.reviewerDecision).toBe('needs-focused-review');
  expect((changedResult.prove as any).verifiedWorkflow).toEqual(
    expect.objectContaining({
      phase: 'receipt',
      scopeStatus: 'within-contract',
      reviewerDecision: changedResult.prove.receipt?.reviewerDecision,
    }),
  );
});

test('projscan_prove resolves repo-relative feedback_path against rootPath and rejects traversal, absolute, and escaping symlinks', async () => {
  const handler = getToolHandler('projscan_prove');
  expect(handler).toBeDefined();

  await fs.writeFile(
    path.join(tmp, '.projscan-feedback.json'),
    JSON.stringify({
      schemaVersion: 1,
      responses: [{ repo: 'fixture', pr: '7', useful: false, noisyFindings: ['scope'] }],
    }),
  );

  const ok = (await handler?.(
    {
      intent: 'split bugHunt.ts into modules',
      feedback_path: '.projscan-feedback.json',
    },
    tmp,
  )) as { prove: ProveReport };
  expect(ok.prove.contract?.trustMemory.status).toBe('needs-tuning');

  await expect(
    handler?.(
      { intent: 'split bugHunt.ts', feedback_path: '../outside-feedback.json' },
      tmp,
    ),
  ).rejects.toThrow(/project root/i);

  await expect(
    handler?.(
      {
        intent: 'split bugHunt.ts',
        feedback_path: path.join(tmp, '.projscan-feedback.json'),
      },
      tmp,
    ),
  ).rejects.toThrow(/repo-relative/i);

  const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-prove-outside-'));
  try {
    const outsideFile = path.join(outsideDir, 'secret.json');
    await fs.writeFile(outsideFile, JSON.stringify({ schemaVersion: 1, responses: [] }));
    await fs.symlink(outsideFile, path.join(tmp, 'escaped-feedback.json'));

    await expect(
      handler?.(
        { intent: 'split bugHunt.ts', feedback_path: 'escaped-feedback.json' },
        tmp,
      ),
    ).rejects.toThrow(/project root/i);
  } finally {
    await fs.rm(outsideDir, { recursive: true, force: true });
  }
});

async function git(args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd: tmp });
}
