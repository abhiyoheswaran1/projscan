import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const ACTION_PATH = path.resolve(process.cwd(), 'gate/action.yml');
const README_PATH = path.resolve(process.cwd(), 'gate/README.md');
const REPORTS_DIR = path.resolve(process.cwd(), '.agentflight/reports');

function extractUploadArtifactPaths(actionYaml: string): string[] {
  const match = actionYaml.match(/uses:\s*actions\/upload-artifact@v4[\s\S]*?path:\s*\|\n([\s\S]*?)(?:\n\s*-\s+name:|\n*$)/);
  if (!match) return [];
  return match[1]
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
}

function assertPassportJsonHasNoSourceOrLogs(passport: unknown): void {
  const forbiddenKeys = new Set([
    'source',
    'sourceCode',
    'fileContents',
    'content',
    'contents',
    'diff',
    'patch',
    'stdout',
    'stderr',
    'failureExcerpt',
    'excerpt',
    'excerpts',
    'rawOutput',
    'output',
  ]);

  const walk = (node: unknown, trail: string): void => {
    if (Array.isArray(node)) {
      node.forEach((item, index) => walk(item, `${trail}[${index}]`));
      return;
    }
    if (node && typeof node === 'object') {
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        const nextTrail = trail ? `${trail}.${key}` : key;
        if (forbiddenKeys.has(key)) {
          throw new Error(`Forbidden field "${key}" found in uploaded Review Passport JSON at ${nextTrail}`);
        }
        walk(value, nextTrail);
      }
    }
  };

  walk(passport, '');
}

function assertPassportMarkdownHasNoSourceOrLogs(markdown: string): void {
  const forbiddenPatterns: Array<{ label: string; pattern: RegExp }> = [
    { label: 'unified diff header', pattern: /^diff --git /m },
    { label: 'unified diff hunk', pattern: /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m },
    { label: 'raw stdout/stderr section', pattern: /^#+\s*(?:stdout|stderr|failure excerpt|command output|raw diff)\b/im },
    { label: 'fenced source/diff block', pattern: /^```(?:diff|patch|ts|typescript|js|javascript|py|python|go|sh|bash)\b/im },
  ];

  for (const { label, pattern } of forbiddenPatterns) {
    if (pattern.test(markdown)) {
      throw new Error(`Forbidden ${label} found in uploaded Review Passport Markdown`);
    }
  }
}

describe('Baseframe Verify merge-gate Action (gate/action.yml)', () => {
  it('defines a composite GitHub Action running veris verify --github and agentflight guard --once', async () => {
    const content = await fs.readFile(ACTION_PATH, 'utf8');

    expect(content).toContain('using: composite');
    expect(content).toContain('veriskit@');
    expect(content).toContain('--github');
    expect(content).toContain('agentflight@');
    expect(content).toContain('"guard" "--once"');
    expect(content).toContain('actions/upload-artifact@v4');
    expect(content).toContain('include-hidden-files: true');
    expect(content).toContain('if [ "$INPUT_PUBLISH_GITHUB" = "true" ] && [ -n "${GITHUB_TOKEN:-}" ]; then');
    expect(content).toContain('*-review-passport.json');
    expect(content).toContain('*-review-passport.md');
    expect(content).toContain('GATE_STATUS="blocked"');
    expect(content).toContain('No Review Passport found');
    expect(content).toContain('exit 1');
  });

  it('narrows uploaded artifacts strictly to metadata-only Review Passports and .baseframe metadata', async () => {
    const content = await fs.readFile(ACTION_PATH, 'utf8');
    const paths = extractUploadArtifactPaths(content);

    expect(paths.length).toBeGreaterThanOrEqual(6);
    expect(paths).toContain('${{ inputs.working-directory }}/.agentflight/reports/*-review-passport.json');
    expect(paths).toContain('${{ inputs.working-directory }}/.agentflight/reports/*-review-passport.md');
    expect(paths).toContain('${{ inputs.working-directory }}/.baseframe/agent-workflow.json');
    expect(paths).toContain('${{ inputs.working-directory }}/.baseframe/evidence/**/*.json');

    // Must never upload full report bundles, handoffs, proofs, replays, or raw VerisKit run logs
    expect(paths.join('\n')).not.toContain('.agentflight/reports/**');
    expect(paths.join('\n')).not.toContain('handoff.md');
    expect(paths.join('\n')).not.toContain('proof.md');
    expect(paths.join('\n')).not.toContain('replay.html');
    expect(paths.join('\n')).not.toContain('resume.md');
    expect(paths.join('\n')).not.toContain('.veris/runs');
    expect(content).not.toMatch(/full-reports|upload-full-reports/i);
  });

  it('keeps partial-ok defaulting to false, fails partial verdicts by default, and flags partial-ok: true in job summary', async () => {
    const content = await fs.readFile(ACTION_PATH, 'utf8');

    expect(content).toMatch(/partial-ok:\s*\n\s*description:[^\n]*\n\s*required:\s*false\n\s*default:\s*'false'/);
    expect(content).toContain('if [ "$INPUT_PARTIAL_OK" = "true" ]; then');
    expect(content).toContain('VERIS_ARGS+=("--partial-ok")');
    expect(content).toContain('partial verdict accepted by configuration');

    // Execute the exact decision shell block for both partial-ok=false (exit 2) and partial-ok=true (exit 0)
    const decisionMatch = content.match(
      /- name: Evaluate Baseframe merge gate[\s\S]*?run:\s*\|\n([\s\S]*)$/,
    );
    expect(decisionMatch).not.toBeNull();
    const script = decisionMatch![1]
      .split('\n')
      .map((line) => line.replace(/^        /, ''))
      .join('\n');

    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-gate-eval-'));
    try {
      const out1 = path.join(tmp, 'out1');
      const sum1 = path.join(tmp, 'sum1');
      await fs.writeFile(out1, '');
      await fs.writeFile(sum1, '');

      await expect(
        execFileAsync('bash', ['-c', script], {
          env: {
            ...process.env,
            GITHUB_OUTPUT: out1,
            GITHUB_STEP_SUMMARY: sum1,
            VERIS_EXIT: '2',
            AF_EXIT: '0',
            PASSPORT_JSON: '.agentflight/reports/sample-review-passport.json',
            PASSPORT_MD: '.agentflight/reports/sample-review-passport.md',
            INPUT_PARTIAL_OK: 'false',
          },
        }),
      ).rejects.toThrow();
      const summary1 = await fs.readFile(sum1, 'utf8');
      expect(summary1).toContain('`blocked`');
      expect(summary1).toContain('VerisKit verification exited with code 2');
      expect(summary1).not.toContain('partial verdict accepted by configuration');

      const out2 = path.join(tmp, 'out2');
      const sum2 = path.join(tmp, 'sum2');
      await fs.writeFile(out2, '');
      await fs.writeFile(sum2, '');

      await execFileAsync('bash', ['-c', script], {
        env: {
          ...process.env,
          GITHUB_OUTPUT: out2,
          GITHUB_STEP_SUMMARY: sum2,
          VERIS_EXIT: '0',
          AF_EXIT: '0',
          PASSPORT_JSON: '.agentflight/reports/sample-review-passport.json',
          PASSPORT_MD: '.agentflight/reports/sample-review-passport.md',
          INPUT_PARTIAL_OK: 'true',
        },
      });
      const summary2 = await fs.readFile(sum2, 'utf8');
      expect(summary2).toContain('`passed`');
      expect(summary2).toContain('partial verdict accepted by configuration');
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });

  it('verifies both .json and .md Review Passports contain metadata only (no source, diffs, stdout, or stderr)', async () => {
    const entries = await fs.readdir(REPORTS_DIR);
    const jsonPassports = entries.filter((name) => name.endsWith('-review-passport.json'));
    const mdPassports = entries.filter((name) => name.endsWith('-review-passport.md'));

    expect(jsonPassports.length).toBeGreaterThan(0);
    expect(mdPassports.length).toBeGreaterThan(0);

    for (const file of jsonPassports) {
      const parsed = JSON.parse(await fs.readFile(path.join(REPORTS_DIR, file), 'utf8'));
      assertPassportJsonHasNoSourceOrLogs(parsed);
    }

    for (const file of mdPassports) {
      const markdown = await fs.readFile(path.join(REPORTS_DIR, file), 'utf8');
      assertPassportMarkdownHasNoSourceOrLogs(markdown);
    }

    // Negative assertions proving the guards fail if file contents or logs ever sneak in
    expect(() =>
      assertPassportJsonHasNoSourceOrLogs({
        schemaVersion: '1.0',
        verification: { runs: [{ command: 'npm test', stdout: 'secret output' }] },
      }),
    ).toThrow(/Forbidden field "stdout"/);

    expect(() =>
      assertPassportJsonHasNoSourceOrLogs({
        schemaVersion: '1.0',
        changedFiles: [{ path: 'src/auth.ts', fileContents: 'const secret = 1;' }],
      }),
    ).toThrow(/Forbidden field "fileContents"/);

    expect(() =>
      assertPassportMarkdownHasNoSourceOrLogs('# Review Passport\n\n```diff\n+secret()\n```\n'),
    ).toThrow(/Forbidden fenced source\/diff block/);

    expect(() =>
      assertPassportMarkdownHasNoSourceOrLogs('# Review Passport\n\n## Stdout\nsecret log\n'),
    ).toThrow(/Forbidden raw stdout\/stderr section/);
  });

  it('documents blocked and passing PR examples, metadata-only upload, and partial-ok behavior in gate/README.md', async () => {
    const readme = await fs.readFile(README_PATH, 'utf8');

    expect(readme).toContain('abhiyoheswaran1/projscan/gate@main');
    expect(readme).toContain('abhiyoheswaran1/baseframe-verify-demo');
    expect(readme).toContain('baseframe-verify-demo/pull/1');
    expect(readme).toContain('baseframe-verify-demo/pull/2');
    expect(readme).toContain('veris verify --github');
    expect(readme).toContain('agentflight guard --once');
    expect(readme).toContain('partial verdict accepted by configuration');
    expect(readme).toContain('`Partial` verdict fails the merge gate');
    expect(readme).toContain('assets/pr-blocked.svg');
    expect(readme).toContain('assets/pr-passing.svg');

    const blockedSvg = await fs.readFile(
      path.resolve(process.cwd(), 'gate/assets/pr-blocked.svg'),
      'utf8',
    );
    const passingSvg = await fs.readFile(
      path.resolve(process.cwd(), 'gate/assets/pr-passing.svg'),
      'utf8',
    );
    expect(blockedSvg).toContain('<svg');
    expect(passingSvg).toContain('<svg');
  });
});
