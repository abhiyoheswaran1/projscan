import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { check } from '../../src/analyzers/unusedDependencyCheck.js';
import type { FileEntry } from '../../src/types.js';

async function makeTempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), 'projscan-unused-'));
}

async function writeFile(root: string, rel: string, content: string): Promise<FileEntry> {
  const abs = path.join(root, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, content);
  const stat = await fs.stat(abs);
  return {
    relativePath: rel.split(path.sep).join('/'),
    absolutePath: abs,
    extension: path.extname(rel).toLowerCase(),
    sizeBytes: stat.size,
    directory: path.dirname(rel) || '.',
  };
}

describe('unusedDependencyCheck', () => {
  let tmp: string;

  beforeEach(async () => {
    tmp = await makeTempDir();
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('flags dependencies that are never imported', async () => {
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({
        dependencies: { 'used-pkg': '^1.0.0', 'never-imported': '^1.0.0' },
      }),
    );
    const files = [await writeFile(tmp, 'src/index.ts', "import used from 'used-pkg';")];

    const issues = await check(tmp, files);
    const ids = issues.map((i) => i.id);
    expect(ids).toContain('unused-dependency-never-imported');
    expect(ids).not.toContain('unused-dependency-used-pkg');
  });

  it('does not count tsconfig path aliases as dependency imports', async () => {
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({
        dependencies: { '@internal/lib': '^1.0.0', react: '^18.0.0' },
      }),
    );
    await fs.writeFile(
      path.join(tmp, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          baseUrl: '.',
          paths: {
            '@internal/*': ['./src/*'],
          },
        },
      }),
    );
    const files = [
      await writeFile(tmp, 'src/lib/storage.ts', 'export function storage() {}\n'),
      await writeFile(
        tmp,
        'src/index.ts',
        "import { storage } from '@internal/lib/storage';\nimport React from 'react';\nstorage();",
      ),
    ];

    const issues = await check(tmp, files);
    const ids = issues.map((i) => i.id);
    expect(ids).toContain('unused-dependency-@internal/lib');
    expect(ids).not.toContain('unused-dependency-react');
  });

  it('devDependencies report at info severity', async () => {
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({
        devDependencies: { 'custom-dev': '^1.0.0' },
      }),
    );
    const files = [await writeFile(tmp, 'src/index.ts', '// nothing')];

    const issues = await check(tmp, files);
    const issue = issues.find((i) => i.id === 'unused-dependency-custom-dev');
    expect(issue?.severity).toBe('info');
  });

  it('allowlist skips typical implicit-use packages', async () => {
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({
        devDependencies: {
          typescript: '^5.0.0',
          '@types/node': '^20.0.0',
          'eslint-plugin-import': '^2.0.0',
          prettier: '^3.0.0',
        },
      }),
    );
    const files = [await writeFile(tmp, 'src/index.ts', '// nothing')];

    const issues = await check(tmp, files);
    expect(issues).toEqual([]);
  });

  it('skips packages used in scripts', async () => {
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({
        scripts: { build: 'tsup src/index.ts' },
        devDependencies: { tsup: '^8.0.0' },
      }),
    );
    const files = [await writeFile(tmp, 'src/index.ts', '// nothing')];

    const issues = await check(tmp, files);
    expect(issues).toEqual([]);
  });

  it('allowlists tree-sitter-* packages (vendored via wasm, not imported)', async () => {
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({
        dependencies: {
          'tree-sitter-python': '^0.25.0',
          'tree-sitter-go': '^0.25.0',
          'tree-sitter-rust': '^0.23.3',
        },
      }),
    );
    const files = [await writeFile(tmp, 'src/index.ts', '// nothing imported')];
    const issues = await check(tmp, files);
    expect(issues.map((i) => i.id)).toEqual([]);
  });

  it('emits package.json location with line number', async () => {
    const pkg = ['{', '  "dependencies": {', '    "orphan": "^1.0.0"', '  }', '}', ''].join('\n');
    await fs.writeFile(path.join(tmp, 'package.json'), pkg);
    const files = [await writeFile(tmp, 'src/index.ts', '// nothing')];

    const issues = await check(tmp, files);
    const orphan = issues.find((i) => i.id === 'unused-dependency-orphan');
    expect(orphan?.locations?.[0].file).toBe('package.json');
    expect(orphan?.locations?.[0].line).toBe(3);
  });

  it('recognizes scoped packages invoked in package.json scripts', async () => {
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({
        scripts: {
          lint: 'npx @biomejs/biome check .',
          commit: 'npx @commitlint/cli@19.0.0 --edit',
          sub: 'node @custom/tool/bin/run',
          local: './scripts/run.sh',
        },
        devDependencies: {
          '@biomejs/biome': '^1.9.0',
          '@commitlint/cli': '^19.0.0',
          '@custom/tool': '^1.0.0',
          '@scope/unused': '^1.0.0',
        },
      }),
    );
    const files = [await writeFile(tmp, 'src/index.ts', '// nothing')];

    const issues = await check(tmp, files);
    const ids = issues.map((i) => i.id);
    expect(ids).not.toContain('unused-dependency-@biomejs/biome');
    expect(ids).not.toContain('unused-dependency-@commitlint/cli');
    expect(ids).not.toContain('unused-dependency-@custom/tool');
    expect(ids).toContain('unused-dependency-@scope/unused');
  });

  it.each([
    ['null JSON', 'null'],
    ['array JSON', '[]'],
    ['non-object dependencies', JSON.stringify({ dependencies: 'bad', devDependencies: [] })],
    [
      'non-string dependency and script values',
      JSON.stringify({
        dependencies: { valid: '^1.0.0', invalid: 123, empty: null },
        scripts: { ok: 'vitest', bad: 42, missing: null },
      }),
    ],
  ])('handles malformed package.json (%s) without throwing', async (_label, content) => {
    await fs.writeFile(path.join(tmp, 'package.json'), content);
    const files = [await writeFile(tmp, 'src/index.ts', '// nothing')];

    await expect(check(tmp, files)).resolves.toBeInstanceOf(Array);
  });

  it('recognizes plugins declared in postcss.config.mjs (object form)', async () => {
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({
        devDependencies: {
          '@tailwindcss/postcss': '^4.0.0',
          autoprefixer: '^10.0.0',
          'unused-dev': '^1.0.0',
        },
      }),
    );
    await fs.writeFile(
      path.join(tmp, 'postcss.config.mjs'),
      'export default { plugins: { "@tailwindcss/postcss": {}, autoprefixer: {} } };\n',
    );
    const files = [await writeFile(tmp, 'src/index.ts', '// nothing')];

    const ids = (await check(tmp, files)).map((i) => i.id);
    expect(ids).not.toContain('unused-dependency-@tailwindcss/postcss');
    expect(ids).not.toContain('unused-dependency-autoprefixer');
    expect(ids).toContain('unused-dependency-unused-dev');
  });

  it('recognizes plugins declared in postcss.config.cjs (array form), .postcssrc.json, and package.json#postcss', async () => {
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({
        devDependencies: {
          '@tailwindcss/postcss': '^4.0.0',
          'postcss-preset-env': '^10.0.0',
          cssnano: '^7.0.0',
          'postcss-nested': '^6.0.0',
        },
        postcss: { plugins: { 'postcss-nested': {} } },
      }),
    );
    await fs.writeFile(
      path.join(tmp, 'postcss.config.cjs'),
      'module.exports = { plugins: ["@tailwindcss/postcss", ["postcss-preset-env", { stage: 2 }]] };\n',
    );
    await fs.writeFile(
      path.join(tmp, '.postcssrc.json'),
      JSON.stringify({ plugins: { cssnano: {} } }),
    );
    const files = [await writeFile(tmp, 'src/index.ts', '// nothing')];

    expect(await check(tmp, files)).toEqual([]);
  });

  it('recognizes CSS @import and @plugin package specifiers while ignoring comments, relative paths, and URLs', async () => {
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({
        devDependencies: {
          tailwindcss: '^4.0.0',
          '@fontsource/inter': '^5.0.0',
          bootstrap: '^5.0.0',
          '@tailwindcss/typography': '^0.5.0',
          'fake-commented': '^1.0.0',
        },
      }),
    );
    const files = [
      await writeFile(
        tmp,
        'app/globals.css',
        [
          '/* @import "fake-commented"; */',
          '@import "./base.css";',
          '@import url("https://fonts.googleapis.com/css2?family=Inter");',
          '@import "tailwindcss";',
          "@import 'tailwindcss/preflight';",
          '@import url("@fontsource/inter/400.css");',
          '@import "~bootstrap/scss/bootstrap";',
          '@plugin "@tailwindcss/typography";',
        ].join('\n'),
      ),
    ];

    const ids = (await check(tmp, files)).map((i) => i.id);
    expect(ids).not.toContain('unused-dependency-tailwindcss');
    expect(ids).not.toContain('unused-dependency-@fontsource/inter');
    expect(ids).not.toContain('unused-dependency-bootstrap');
    expect(ids).not.toContain('unused-dependency-@tailwindcss/typography');
    expect(ids).toContain('unused-dependency-fake-commented');
  });

  it('treats required peer dependencies of used packages as used (and ignores optional peers and peers of unused packages)', async () => {
    await fs.mkdir(path.join(tmp, 'node_modules/next'), { recursive: true });
    await fs.writeFile(
      path.join(tmp, 'node_modules/next/package.json'),
      JSON.stringify({
        name: 'next',
        version: '16.0.0',
        peerDependencies: {
          react: '^19.0.0',
          'react-dom': '^19.0.0',
          '@opt/peer': '^1.0.0',
        },
        peerDependenciesMeta: {
          '@opt/peer': { optional: true },
        },
      }),
    );
    await fs.mkdir(path.join(tmp, 'node_modules/unused-parent'), { recursive: true });
    await fs.writeFile(
      path.join(tmp, 'node_modules/unused-parent/package.json'),
      JSON.stringify({
        name: 'unused-parent',
        version: '1.0.0',
        peerDependencies: { 'orphan-peer': '^1.0.0' },
      }),
    );
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({
        dependencies: {
          next: '16.0.0',
          react: '19.0.0',
          'react-dom': '19.0.0',
          '@opt/peer': '^1.0.0',
          'unused-parent': '^1.0.0',
          'orphan-peer': '^1.0.0',
        },
      }),
    );
    const files = [
      await writeFile(tmp, 'app/page.tsx', "import React from 'react'; export default () => null;\n"),
    ];

    const ids = (await check(tmp, files)).map((i) => i.id);
    expect(ids).not.toContain('unused-dependency-react-dom');
    expect(ids).toContain('unused-dependency-@opt/peer');
    expect(ids).toContain('unused-dependency-unused-parent');
    expect(ids).toContain('unused-dependency-orphan-peer');
  });

  it('falls back to package-lock.json when node_modules is absent for required peer dependencies', async () => {
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({
        dependencies: {
          next: '16.0.0',
          react: '19.0.0',
          'react-dom': '19.0.0',
        },
      }),
    );
    await fs.writeFile(
      path.join(tmp, 'package-lock.json'),
      JSON.stringify({
        name: 'app',
        lockfileVersion: 3,
        packages: {
          '': { name: 'app' },
          'node_modules/next': {
            version: '16.0.0',
            peerDependencies: {
              react: '^19.0.0',
              'react-dom': '^19.0.0',
            },
          },
        },
      }),
    );
    const files = [
      await writeFile(tmp, 'app/page.tsx', "import React from 'react'; export default () => null;\n"),
    ];

    expect(await check(tmp, files)).toEqual([]);
  });

  it('handles full Next.js 16 + Tailwind v4 + PostCSS fixture while still flagging truly unused packages', async () => {
    await fs.mkdir(path.join(tmp, 'node_modules/next'), { recursive: true });
    await fs.writeFile(
      path.join(tmp, 'node_modules/next/package.json'),
      JSON.stringify({
        name: 'next',
        version: '16.0.0',
        peerDependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
      }),
    );
    await fs.writeFile(
      path.join(tmp, 'package.json'),
      JSON.stringify({
        dependencies: {
          next: '16.0.0',
          react: '19.0.0',
          'react-dom': '19.0.0',
          'left-pad': '^1.3.0',
        },
        devDependencies: {
          '@tailwindcss/postcss': '^4.0.0',
          tailwindcss: '^4.0.0',
        },
      }),
    );
    await fs.writeFile(
      path.join(tmp, 'postcss.config.mjs'),
      'export default { plugins: { "@tailwindcss/postcss": {} } };\n',
    );
    const files = [
      await writeFile(tmp, 'app/globals.css', '@import "tailwindcss";\n'),
      await writeFile(tmp, 'app/page.tsx', "import React from 'react'; export default () => null;\n"),
    ];

    const ids = (await check(tmp, files)).map((i) => i.id);
    expect(ids).toEqual(['unused-dependency-left-pad']);
  });
});
