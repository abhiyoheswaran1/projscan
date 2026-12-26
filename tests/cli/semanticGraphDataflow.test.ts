import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { spawnCli } from '../helpers/cli.js';

const repoRoot = path.resolve(__dirname, '..', '..');
const cliPath = path.join(repoRoot, 'dist', 'cli', 'index.js');

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-cli-graph-dataflow-'));
  await fs.writeFile(
    path.join(tmp, 'package.json'),
    JSON.stringify({ name: 'fixture', version: '0.0.0', type: 'module' }),
  );
  await fs.mkdir(path.join(tmp, 'src'), { recursive: true });
  await fs.writeFile(path.join(tmp, 'src', 'util.ts'), 'export const token = "safe";\n');
  await fs.writeFile(
    path.join(tmp, 'src', 'bridge.ts'),
    `import { exec } from 'child_process';
import { token } from './util';

export function readSecret() {
  return process.env.TOKEN ?? token;
}

export function runDangerous(value: string | undefined) {
  exec(value ?? 'echo ok');
}

export function bridge() {
  const value = readSecret();
  return runDangerous(value);
}
`,
  );
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('semantic-graph renders v3 graph JSON', async () => {
  const result = await runCli(['semantic-graph', '--format', 'json', '--quiet']);

  expect(result.exitCode).toBe(0);
  const payload = JSON.parse(result.stdout);
  expect(payload.schemaVersion).toBe(3);
  expect(payload.nodes.some((node: { id: string }) => node.id === 'file:src/bridge.ts')).toBe(true);
});

test('semantic-graph answers a targeted importer query from the CLI', async () => {
  const result = await runCli([
    'semantic-graph',
    '--query',
    'importers',
    '--file',
    'src/util.ts',
    '--format',
    'json',
    '--quiet',
  ]);

  expect(result.exitCode).toBe(0);
  const payload = JSON.parse(result.stdout);
  expect(payload).toEqual(
    expect.objectContaining({
      file: 'src/util.ts',
      importers: expect.arrayContaining(['src/bridge.ts']),
    }),
  );
});

test('semantic-graph --query emits parseable JSON without --format json or --quiet', async () => {
  const result = await runCli(['semantic-graph', '--query', 'importers', '--file', 'src/util.ts']);

  expect(result.exitCode).toBe(0);
  const payload = JSON.parse(result.stdout);
  expect(payload).toEqual(
    expect.objectContaining({
      file: 'src/util.ts',
      importers: expect.arrayContaining(['src/bridge.ts']),
    }),
  );
});

test('dataflow renders bridge risk JSON', async () => {
  const result = await runCli(['dataflow', '--format', 'json', '--quiet']);

  expect(result.exitCode).toBe(0);
  const payload = JSON.parse(result.stdout);
  expect(payload.available).toBe(true);
  expect(payload.risks).toEqual(
    expect.arrayContaining([expect.objectContaining({ kind: 'bridge', bridgeFn: 'bridge' })]),
  );
});

test('dataflow console output prints footer when risks are capped by --max-risks', async () => {
  await fs.writeFile(
    path.join(tmp, 'src', 'extra.ts'),
    `import { exec } from 'child_process';

export function directRisk() {
  exec(process.env.EXTRA ?? 'echo ok');
}
`,
  );
  const result = await runCli(['dataflow', '--max-risks', '1', '--quiet']);

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toMatch(/risk\(s\) detected:/);
  expect(result.stdout).toContain('more (raise --max-risks to see them).');
});

test('dataflow console output surfaces traversal truncation when riskCount is 0', async () => {
  await fs.rm(path.join(tmp, 'src', 'bridge.ts'));
  const hops = 14;
  const lines = [
    `import { exec } from 'child_process';`,
    `export function entry() { return step1(process.env.SECRET); }`,
  ];
  for (let i = 1; i < hops; i += 1) {
    lines.push(`function step${i}(v: unknown) { return step${i + 1}(v); }`);
  }
  lines.push(`function step${hops}(v: unknown) { exec(String(v)); }`);
  await fs.writeFile(path.join(tmp, 'src', 'deep.ts'), lines.join('\n') + '\n');

  const result = await runCli(['dataflow', '--quiet']);

  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain('No dataflow risks detected.');
  expect(result.stdout).toContain('Traversal truncated');
  expect(result.stdout).toContain('max depth 12');
  expect(result.stdout).toContain('entry');
});

test('dataflow forwards --include-tests, --include-broad-file-io, and --include-generated', async () => {
  await fs.mkdir(path.join(tmp, 'tests'), { recursive: true });
  await fs.writeFile(
    path.join(tmp, 'tests', 'sample.test.ts'),
    `import { exec } from 'child_process';
export function testRisk() {
  exec(process.env.TEST_SECRET ?? 'echo ok');
}
`,
  );
  await fs.writeFile(
    path.join(tmp, 'src', 'io.ts'),
    `import { readFileSync, writeFileSync } from 'node:fs';
export function ioRisk() {
  const data = readFileSync('/tmp/in', 'utf-8');
  writeFileSync('/tmp/out', data);
}
`,
  );
  await fs.mkdir(path.join(tmp, 'src', 'generated'), { recursive: true });
  await fs.writeFile(
    path.join(tmp, 'src', 'generated', 'gen.ts'),
    `import { exec } from 'child_process';
export function genRisk() {
  exec(process.env.GEN_SECRET ?? 'echo ok');
}
`,
  );

  const baseline = JSON.parse(
    (await runCli(['dataflow', '--format', 'json', '--quiet'])).stdout,
  );
  expect(baseline.risks.some((r: { files: string[] }) => r.files.includes('tests/sample.test.ts'))).toBe(false);
  expect(baseline.risks.some((r: { files: string[] }) => r.files.includes('src/io.ts'))).toBe(false);
  expect(baseline.risks.some((r: { files: string[] }) => r.files.includes('src/generated/gen.ts'))).toBe(false);

  const withTests = JSON.parse(
    (await runCli(['dataflow', '--include-tests', '--format', 'json', '--quiet'])).stdout,
  );
  expect(withTests.risks.some((r: { files: string[] }) => r.files.includes('tests/sample.test.ts'))).toBe(true);

  const withIo = JSON.parse(
    (await runCli(['dataflow', '--include-broad-file-io', '--format', 'json', '--quiet'])).stdout,
  );
  expect(withIo.risks.some((r: { files: string[] }) => r.files.includes('src/io.ts'))).toBe(true);

  const withGen = JSON.parse(
    (await runCli(['dataflow', '--include-generated', '--format', 'json', '--quiet'])).stdout,
  );
  expect(withGen.risks.some((r: { files: string[] }) => r.files.includes('src/generated/gen.ts'))).toBe(true);
});

async function runCli(
  args: string[],
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return spawnCli(cliPath, args, { cwd: tmp });
}
