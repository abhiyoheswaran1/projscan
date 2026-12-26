import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createMcpServer } from '../../src/mcp/server.js';
import { getToolDefinitions } from '../../src/mcp/tools.js';
import { estimateTokens } from '../../src/mcp/tokenBudget.js';

const execFileAsync = promisify(execFile);

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-batch2-mcp-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

async function write(rel: string, content: string): Promise<void> {
  const full = path.join(tmp, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, 'utf-8');
}

async function callTool(
  server: ReturnType<typeof createMcpServer>,
  name: string,
  args: Record<string, unknown>,
  id = 1,
): Promise<{ isError: boolean; text: string; json?: Record<string, unknown> }> {
  const raw = await server.handleMessage(
    JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  );
  if (!raw) throw new Error('no response');
  const env = JSON.parse(raw) as {
    result: { isError: boolean; content: Array<{ text: string }> };
  };
  const text = env.result.content[0].text;
  let json: Record<string, unknown> | undefined;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = undefined;
  }
  return { isError: env.result.isError, text, json };
}

describe('batch 2 MCP tool schemas', () => {
  it('exposes cursor, page_size, and max_tokens on coverage, coupling, and dependencies', () => {
    const tools = new Map(getToolDefinitions().map((t) => [t.name, t]));

    for (const name of ['projscan_coverage', 'projscan_coupling', 'projscan_dependencies']) {
      const tool = tools.get(name);
      expect(tool, name).toBeDefined();
      const props = tool!.inputSchema.properties as Record<string, unknown>;
      expect(props).toHaveProperty('cursor');
      expect(props).toHaveProperty('page_size');
      expect(props).toHaveProperty('max_tokens');
    }

    const covLimit = (
      tools.get('projscan_coverage')!.inputSchema.properties as Record<
        string,
        { description?: string }
      >
    ).limit;
    expect(covLimit.description).toMatch(/default:\s*30/i);
    expect(covLimit.description).toMatch(/max:\s*200/i);
  });
});

describe('batch 2 MCP numeric & enum validation', () => {
  it('projscan_coupling rejects invalid direction enum values', async () => {
    await write('package.json', JSON.stringify({ name: 't' }));
    await write('src/a.ts', 'export const a = 1;\n');
    const server = createMcpServer(tmp);
    const res = await callTool(server, 'projscan_coupling', { direction: 'sideways' });
    expect(res.isError).toBe(true);
    expect(res.text).toMatch(/Invalid direction/i);
  });

  it('projscan_coupling falls back safely when limit is NaN', async () => {
    await write('package.json', JSON.stringify({ name: 't' }));
    await write('src/a.ts', 'export const a = 1;\n');
    await write('src/b.ts', 'import { a } from "./a.js";\nexport const b = a + 1;\n');
    const server = createMcpServer(tmp);
    const res = await callTool(server, 'projscan_coupling', { limit: Number.NaN });
    expect(res.isError).toBe(false);
    expect(Array.isArray(res.json?.files)).toBe(true);
    expect((res.json?.files as unknown[]).length).toBe(2);
  });

  it('projscan_coupling scopes crossPackageEdges by package and file and caps by limit', async () => {
    await write('package.json', JSON.stringify({ name: 'root', workspaces: ['packages/*'] }));
    await write('packages/a/package.json', JSON.stringify({ name: 'pkg-a' }));
    await write('packages/b/package.json', JSON.stringify({ name: 'pkg-b' }));
    await write('packages/c/package.json', JSON.stringify({ name: 'pkg-c' }));
    await write('packages/b/src/index.ts', 'export const b = 1;\n');
    await write('packages/c/src/index.ts', 'export const c = 2;\n');
    await write(
      'packages/a/src/index.ts',
      'import { b } from "../../b/src/index.js";\nimport { c } from "../../c/src/index.js";\nexport const a = b + c;\n',
    );
    await write(
      'packages/b/src/useC.ts',
      'import { c } from "../../c/src/index.js";\nexport const bc = c;\n',
    );

    const server = createMcpServer(tmp);
    const scoped = await callTool(server, 'projscan_coupling', { package: 'pkg-a', limit: 1 });
    expect(scoped.isError).toBe(false);
    const edges = scoped.json?.crossPackageEdges as Array<{
      from: { package: string };
      to: { package: string };
    }>;
    expect(edges.length).toBeLessThanOrEqual(1);
    for (const edge of edges) {
      expect(edge.from.package === 'pkg-a' || edge.to.package === 'pkg-a').toBe(true);
    }

    const byFile = await callTool(server, 'projscan_coupling', { file: 'packages/b/src/useC.ts' });
    expect(byFile.isError).toBe(false);
    const fileEdges = byFile.json?.crossPackageEdges as Array<{
      from: { file: string };
      to: { file: string };
    }>;
    expect(fileEdges).toHaveLength(1);
    expect(fileEdges[0].from.file).toBe('packages/b/src/useC.ts');
  });

  it('projscan_impact handles NaN/Infinity max_distance safely', async () => {
    await write('package.json', JSON.stringify({ name: 't' }));
    for (let i = 0; i < 12; i++) {
      const imp = i > 0 ? `import { v${i - 1} } from './f${i - 1}.js';\n` : '';
      const val = i > 0 ? `v${i - 1} + 1` : '1';
      await write(`src/f${i}.ts`, `${imp}export const v${i} = ${val};\n`);
    }
    const server = createMcpServer(tmp);
    const res = await callTool(server, 'projscan_impact', {
      file: 'src/f0.ts',
      max_distance: Number.NaN,
    });
    expect(res.isError).toBe(false);
    expect(res.json?.maxDistance).toBe(10);
    expect(res.json?.truncated).toBe(true);
    expect((res.json?.reachable as unknown[]).length).toBe(10);
  });

  it('projscan_claim rejects non-finite ttl_seconds without RangeError', async () => {
    await write('package.json', JSON.stringify({ name: 't' }));
    const server = createMcpServer(tmp);
    const resInf = await callTool(server, 'projscan_claim', {
      action: 'add',
      target: 'src/a.ts',
      agent: 'a',
      ttl_seconds: Number.POSITIVE_INFINITY,
    });
    expect(resInf.isError).toBe(true);
    expect(resInf.text).toMatch(/finite/i);
    expect(resInf.text).not.toMatch(/RangeError/i);

    const resNan = await callTool(server, 'projscan_claim', {
      action: 'add',
      target: 'src/a.ts',
      agent: 'a',
      ttl_seconds: Number.NaN,
    });
    expect(resNan.isError).toBe(true);
    expect(resNan.text).toMatch(/finite/i);
  });

  it('projscan_coverage honors default limit 30 and max 200', async () => {
    await execFileAsync('git', ['init', '-q', '-b', 'main'], { cwd: tmp });
    await execFileAsync('git', ['config', 'user.email', 't@t.t'], { cwd: tmp });
    await execFileAsync('git', ['config', 'user.name', 't'], { cwd: tmp });
    await write('package.json', JSON.stringify({ name: 't' }));
    const lcov: string[] = [];
    for (let i = 0; i < 35; i++) {
      await write(`src/m${i}.ts`, `export const m${i} = ${i};\n`);
      lcov.push(`SF:src/m${i}.ts`, 'LF:1', 'LH:0', 'end_of_record');
    }
    await write('coverage/lcov.info', lcov.join('\n') + '\n');
    await execFileAsync('git', ['add', '.'], { cwd: tmp });
    await execFileAsync('git', ['commit', '-q', '-m', 'init'], { cwd: tmp });

    const server = createMcpServer(tmp);
    const defRes = await callTool(server, 'projscan_coverage', {});
    expect(defRes.isError).toBe(false);
    expect(defRes.json?.total).toBe(30);

    const nanRes = await callTool(server, 'projscan_coverage', { limit: Number.NaN });
    expect(nanRes.isError).toBe(false);
    expect(nanRes.json?.total).toBe(30);
  });
});

describe('projscan_dependencies pagination and max_tokens budget', () => {
  it('paginates packages with cursor/page_size and trims output under max_tokens', async () => {
    const deps: Record<string, string> = {};
    for (let i = 0; i < 60; i++) {
      deps[`dep-${String(i).padStart(2, '0')}`] = '^1.0.0';
    }
    await write(
      'package.json',
      JSON.stringify({ name: 'big-app', dependencies: deps }),
    );

    const server = createMcpServer(tmp);

    const p1 = await callTool(server, 'projscan_dependencies', { page_size: 10 }, 1);
    expect(p1.isError).toBe(false);
    expect(p1.json?.total).toBe(60);
    expect(p1.json?.nextCursor).toBeTruthy();
    expect(Object.keys(p1.json?.dependencies as Record<string, string>)).toHaveLength(10);
    expect(
      ((p1.json?.licenses as { packages: unknown[] }).packages).length,
    ).toBe(10);
    expect(
      ((p1.json?.sizes as { packages: unknown[] }).packages).length,
    ).toBe(10);

    const p2 = await callTool(
      server,
      'projscan_dependencies',
      { page_size: 10, cursor: p1.json?.nextCursor },
      2,
    );
    expect(p2.isError).toBe(false);
    expect(Object.keys(p2.json?.dependencies as Record<string, string>)).toHaveLength(10);
    const p1Keys = Object.keys(p1.json?.dependencies as Record<string, string>);
    const p2Keys = Object.keys(p2.json?.dependencies as Record<string, string>);
    expect(p2Keys).not.toEqual(p1Keys);

    const budgeted = await callTool(server, 'projscan_dependencies', { max_tokens: 400 }, 3);
    expect(budgeted.isError).toBe(false);
    expect(budgeted.json?._budget).toBeDefined();
    expect((budgeted.json?._budget as { truncated: boolean }).truncated).toBe(true);
    const compactTokens = estimateTokens(JSON.stringify(budgeted.json));
    expect(compactTokens).toBeLessThanOrEqual(450);
  });
});
