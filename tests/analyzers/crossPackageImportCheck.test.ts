import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { check } from '../../src/analyzers/crossPackageImportCheck.js';
import { scanRepository } from '../../src/core/repositoryScanner.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-crosspkg-'));
});

afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

async function write(rel: string, content: string): Promise<void> {
  const full = path.join(tmp, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, 'utf-8');
}

async function setupMonorepo(): Promise<void> {
  await write('package.json', JSON.stringify({ name: 'root', workspaces: ['packages/*'] }));
  await write('packages/a/package.json', JSON.stringify({ name: 'a' }));
  await write('packages/b/package.json', JSON.stringify({ name: 'b' }));
  // a imports from b
  await write(
    'packages/a/src/index.ts',
    `import { thing } from '../../b/src/index.js';\nexport const useA = thing;\n`,
  );
  await write('packages/b/src/index.ts', `export const thing = 1;\n`);
}

describe('crossPackageImportCheck', () => {
  it('is a no-op when no .projscanrc importPolicy is configured', async () => {
    await setupMonorepo();
    const scan = await scanRepository(tmp);
    const issues = await check(tmp, scan.files);
    expect(issues).toEqual([]);
  });

  it('flags edges that violate a deny rule', async () => {
    await setupMonorepo();
    await write(
      '.projscanrc.json',
      JSON.stringify({
        monorepo: {
          importPolicy: [{ from: 'a', deny: ['b'] }],
        },
      }),
    );
    const scan = await scanRepository(tmp);
    const issues = await check(tmp, scan.files);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0].id).toMatch(/^cross-package-violation-/);
    expect(issues[0].title).toMatch(/from "a" to "b"/);
    expect(issues[0].locations?.[0].file).toBe('packages/a/src/index.ts');
  });

  it('allows edges that match an allow-list', async () => {
    await setupMonorepo();
    await write(
      '.projscanrc.json',
      JSON.stringify({
        monorepo: {
          importPolicy: [{ from: 'a', allow: ['b'] }],
        },
      }),
    );
    const scan = await scanRepository(tmp);
    const issues = await check(tmp, scan.files);
    expect(issues).toEqual([]);
  });

  it('denies edges not in the allow-list (allow-list semantics)', async () => {
    await setupMonorepo();
    await write(
      '.projscanrc.json',
      JSON.stringify({
        monorepo: {
          importPolicy: [{ from: 'a', allow: ['c', 'd'] }],
        },
      }),
    );
    const scan = await scanRepository(tmp);
    const issues = await check(tmp, scan.files);
    expect(issues.length).toBeGreaterThan(0);
  });

  it('is a no-op for single-package repos', async () => {
    await write('package.json', JSON.stringify({ name: 'single' }));
    await write('src/a.ts', `export const a = 1;`);
    await write('src/b.ts', `import { a } from './a.js';\nexport const b = a;`);
    await write(
      '.projscanrc.json',
      JSON.stringify({ monorepo: { importPolicy: [{ from: 'a', deny: ['b'] }] } }),
    );
    const scan = await scanRepository(tmp);
    const issues = await check(tmp, scan.files);
    expect(issues).toEqual([]);
  });

  it('supports wildcard from: "*" and prefix glob from: "packages/*" rules', async () => {
    await write('package.json', JSON.stringify({ name: 'root', workspaces: ['packages/*'] }));
    await write('packages/app/package.json', JSON.stringify({ name: 'packages/app' }));
    await write('packages/secret/package.json', JSON.stringify({ name: 'packages/secret' }));
    await write(
      'packages/app/src/index.ts',
      `import { s } from '../../secret/src/index.js';\nexport const out = s;\n`,
    );
    await write('packages/secret/src/index.ts', `export const s = 1;\n`);

    await write(
      '.projscanrc.json',
      JSON.stringify({
        monorepo: { importPolicy: [{ from: '*', deny: ['packages/secret'] }] },
      }),
    );
    const scan = await scanRepository(tmp);
    const wildcardIssues = await check(tmp, scan.files);
    expect(wildcardIssues).toHaveLength(1);
    expect(wildcardIssues[0].title).toContain('from "packages/app" to "packages/secret"');

    await write(
      '.projscanrc.json',
      JSON.stringify({
        monorepo: { importPolicy: [{ from: 'packages/*', deny: ['packages/secret'] }] },
      }),
    );
    const globIssues = await check(tmp, scan.files);
    expect(globIssues).toHaveLength(1);
    expect(globIssues[0].title).toContain('from "packages/app" to "packages/secret"');
  });

  it('prefers exact rule matches over glob rules', async () => {
    await setupMonorepo();
    await write(
      '.projscanrc.json',
      JSON.stringify({
        monorepo: {
          importPolicy: [
            { from: '*', deny: ['b'] },
            { from: 'a', allow: ['b'] },
          ],
        },
      }),
    );
    const scan = await scanRepository(tmp);
    const issues = await check(tmp, scan.files);
    expect(issues).toEqual([]);
  });

  it('supports negated glob entries such as allow: ["@acme/*", "!@acme/private"]', async () => {
    await write('package.json', JSON.stringify({ name: 'root', workspaces: ['packages/*'] }));
    await write('packages/app/package.json', JSON.stringify({ name: '@acme/app' }));
    await write('packages/public/package.json', JSON.stringify({ name: '@acme/public' }));
    await write('packages/private/package.json', JSON.stringify({ name: '@acme/private' }));
    await write('packages/public/src/index.ts', `export const pub = 1;\n`);
    await write('packages/private/src/index.ts', `export const priv = 2;\n`);
    await write(
      'packages/app/src/index.ts',
      [
        `import { pub } from '../../public/src/index.js';`,
        `import { priv } from '../../private/src/index.js';`,
        `export const combined = pub + priv;`,
      ].join('\n'),
    );
    await write(
      '.projscanrc.json',
      JSON.stringify({
        monorepo: {
          importPolicy: [{ from: '@acme/app', allow: ['@acme/*', '!@acme/private'] }],
        },
      }),
    );

    const scan = await scanRepository(tmp);
    const issues = await check(tmp, scan.files);
    expect(issues).toHaveLength(1);
    expect(issues[0].title).toContain('from "@acme/app" to "@acme/private"');
  });

  it('denies all cross-package imports when allow is explicitly empty ([])', async () => {
    await setupMonorepo();
    await write(
      '.projscanrc.json',
      JSON.stringify({
        monorepo: {
          importPolicy: [{ from: 'a', allow: [] }],
        },
      }),
    );
    const scan = await scanRepository(tmp);
    const issues = await check(tmp, scan.files);
    expect(issues).toHaveLength(1);
    expect(issues[0].title).toMatch(/from "a" to "b"/);
  });

  it('ignores allow rules containing only whitespace or non-strings', async () => {
    await setupMonorepo();
    await write(
      '.projscanrc.json',
      JSON.stringify({
        monorepo: {
          importPolicy: [{ from: 'a', allow: ['   ', 42] }],
        },
      }),
    );
    const scan = await scanRepository(tmp);
    const issues = await check(tmp, scan.files);
    expect(issues).toEqual([]);
  });

  it('emits overflow only when a 51st violating edge exists, not for trailing allowed edges', async () => {
    await write('package.json', JSON.stringify({ name: 'root', workspaces: ['packages/*'] }));
    await write('packages/a/package.json', JSON.stringify({ name: 'a' }));
    await write('packages/b/package.json', JSON.stringify({ name: 'b' }));
    await write('packages/c/package.json', JSON.stringify({ name: 'c' }));
    await write('packages/b/src/index.ts', `export const denied = 1;\n`);
    await write('packages/c/src/index.ts', `export const ok = 2;\n`);

    for (let i = 0; i < 50; i++) {
      await write(
        `packages/a/src/deny_${String(i).padStart(2, '0')}.ts`,
        `import { denied } from '../../b/src/index.js';\nexport const v${i} = denied;\n`,
      );
    }
    for (let i = 0; i < 3; i++) {
      await write(
        `packages/a/src/allow_${i}.ts`,
        `import { ok } from '../../c/src/index.js';\nexport const ok${i} = ok;\n`,
      );
    }
    await write(
      '.projscanrc.json',
      JSON.stringify({
        monorepo: {
          importPolicy: [{ from: 'a', allow: ['c'] }],
        },
      }),
    );

    const scan50 = await scanRepository(tmp);
    const issues50 = await check(tmp, scan50.files);
    expect(issues50).toHaveLength(50);
    expect(issues50.find((i) => i.id === 'cross-package-violation-overflow')).toBeUndefined();

    // Adding a 51st violating edge should emit the overflow info issue.
    await write(
      'packages/a/src/deny_50.ts',
      `import { denied } from '../../b/src/index.js';\nexport const v50 = denied;\n`,
    );
    const scan51 = await scanRepository(tmp);
    const issues51 = await check(tmp, scan51.files);
    expect(issues51).toHaveLength(51);
    expect(issues51.find((i) => i.id === 'cross-package-violation-overflow')).toBeDefined();
  });
});
