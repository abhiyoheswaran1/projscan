import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { check as deadCodeCheck } from '../../src/analyzers/deadCodeCheck.js';
import { buildCodeGraph, filesImportingFile } from '../../src/core/codeGraph.js';
import { computeImpact } from '../../src/core/impact.js';
import {
  loadJavaScriptProjectConfigs,
  resetJavaScriptConfigWarnings,
  stripJsonCommentsAndTrailingCommas,
} from '../../src/core/languages/javascriptProjectConfig.js';
import type { FileEntry } from '../../src/types.js';

async function writeFile(root: string, rel: string, content: string): Promise<FileEntry> {
  const full = path.join(root, rel);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, content, 'utf-8');
  return {
    relativePath: rel.split(path.sep).join('/'),
    absolutePath: full,
    extension: path.extname(rel).toLowerCase(),
    sizeBytes: Buffer.byteLength(content, 'utf-8'),
    directory: path.posix.dirname(rel.split(path.sep).join('/')),
  };
}

describe('stripJsonCommentsAndTrailingCommas', () => {
  it('preserves glob patterns containing /* and */ inside strings (smallest repro)', () => {
    const raw = '{"compilerOptions":{"paths":{"@/*":["./*"]}},"include":["**/*.ts"]}';
    const parsed = JSON.parse(stripJsonCommentsAndTrailingCommas(raw));
    expect(parsed).toEqual({
      compilerOptions: {
        paths: {
          '@/*': ['./*'],
        },
      },
      include: ['**/*.ts'],
    });
  });

  it('preserves default create-next-app tsconfig.json variants', () => {
    const rootAlias = JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2017',
          lib: ['dom', 'dom.iterable', 'esnext'],
          allowJs: true,
          skipLibCheck: true,
          strict: true,
          noEmit: true,
          esModuleInterop: true,
          module: 'esnext',
          moduleResolution: 'bundler',
          resolveJsonModule: true,
          isolatedModules: true,
          jsx: 'preserve',
          incremental: true,
          plugins: [{ name: 'next' }],
          paths: { '@/*': ['./*'] },
        },
        include: ['next-env.d.ts', '**/*.ts', '**/*.tsx', '.next/types/**/*.ts'],
        exclude: ['node_modules'],
      },
      null,
      2,
    );
    expect(JSON.parse(stripJsonCommentsAndTrailingCommas(rootAlias)).compilerOptions.paths).toEqual(
      { '@/*': ['./*'] },
    );

    const srcAlias = rootAlias.replace('"./*"', '"./src/*"');
    expect(JSON.parse(stripJsonCommentsAndTrailingCommas(srcAlias)).compilerOptions.paths).toEqual({
      '@/*': ['./src/*'],
    });
  });

  it('strips real line and block comments, handles quotes inside comments, and strips leading BOM', () => {
    const raw = `\uFEFF{
  // don't break "strings" or /* fake block starts
  "compilerOptions": {
    /* multi-line
       comment with "quotes" and // slashes */
    "paths": {
      "@/*": ["./src/*",], // trailing comma before comment
    },
  },
  "include": [
    "**/*.ts", /* comment between comma and closing bracket */
  ],
}`;
    const parsed = JSON.parse(stripJsonCommentsAndTrailingCommas(raw));
    expect(parsed).toEqual({
      compilerOptions: {
        paths: {
          '@/*': ['./src/*'],
        },
      },
      include: ['**/*.ts'],
    });
  });

  it('preserves trailing-comma-like text inside strings', () => {
    const raw = `{
  "a": "hello, }",
  "b": "world, ]",
  "c": [
    "x, ]",
  ],
}`;
    expect(JSON.parse(stripJsonCommentsAndTrailingCommas(raw))).toEqual({
      a: 'hello, }',
      b: 'world, ]',
      c: ['x, ]'],
    });
  });

  it('preserves URLs and escaped quotes inside strings while still stripping real comments', () => {
    const raw = `{
  "$schema": "https://json.schemastore.org/tsconfig",
  "homepage": "http://localhost:3000/a//b",
  "escapedQuote": "quote \\" // still string",
  "escapedBackslash": "path\\\\" // real comment
}`;
    expect(JSON.parse(stripJsonCommentsAndTrailingCommas(raw))).toEqual({
      $schema: 'https://json.schemastore.org/tsconfig',
      homepage: 'http://localhost:3000/a//b',
      escapedQuote: 'quote " // still string',
      escapedBackslash: 'path\\',
    });
  });

  it('throws SyntaxError for unterminated block comments', () => {
    expect(() => stripJsonCommentsAndTrailingCommas('{"a": 1 /* unterminated')).toThrow(
      SyntaxError,
    );
  });
});

describe('javascriptProjectConfig alias resolution and warnings', () => {
  let tmp: string;
  let stderrSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'projscan-jsconfig-'));
    resetJavaScriptConfigWarnings();
    stderrSpy = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation((() => true) as typeof process.stderr.write);
  });

  afterEach(async () => {
    stderrSpy.mockRestore();
    resetJavaScriptConfigWarnings();
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('resolves @/* aliases when include contains **/*.ts (smallest repro)', async () => {
    await writeFile(
      tmp,
      'tsconfig.json',
      '{"compilerOptions":{"paths":{"@/*":["./*"]}},"include":["**/*.ts"]}',
    );
    const files = [
      await writeFile(tmp, 'lib/hello.ts', 'export const hello = 1;\n'),
      await writeFile(tmp, 'app/main.ts', 'import { hello } from "@/lib/hello"; console.log(hello);\n'),
    ];

    const issues = await deadCodeCheck(tmp, files);
    expect(issues.find((i) => i.id === 'unused-exports-lib/hello.ts')).toBeUndefined();

    const graph = await buildCodeGraph(tmp, files);
    expect(filesImportingFile(graph, 'lib/hello.ts')).toEqual(['app/main.ts']);

    const impact = computeImpact(graph, { kind: 'file', value: 'lib/hello.ts' });
    expect(impact.available).toBe(true);
    expect(impact.totalReachable).toBe(1);
    expect(impact.reachable).toEqual([{ file: 'app/main.ts', distance: 1 }]);
    expect(stderrSpy).not.toHaveBeenCalled();
  });

  it('resolves @/lib/hello with a default create-next-app tsconfig.json', async () => {
    await writeFile(
      tmp,
      'tsconfig.json',
      `{
  "$schema": "https://json.schemastore.org/tsconfig",
  // Next.js defaults
  "compilerOptions": {
    "target": "ES2017",
    "jsx": "preserve",
    "plugins": [{ "name": "next" }],
    "paths": {
      "@/*": ["./*"],
    },
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"],
}`,
    );
    const files = [
      await writeFile(tmp, 'lib/hello.ts', 'export const hello = 1;\n'),
      await writeFile(tmp, 'app/page.tsx', 'import { hello } from "@/lib/hello"; export default () => hello;\n'),
    ];

    const graph = await buildCodeGraph(tmp, files);
    expect(filesImportingFile(graph, 'lib/hello.ts')).toEqual(['app/page.tsx']);

    const impact = computeImpact(graph, { kind: 'file', value: 'lib/hello.ts' });
    expect(impact.totalReachable).toBe(1);

    const issues = await deadCodeCheck(tmp, files);
    expect(issues.find((i) => i.id === 'unused-exports-lib/hello.ts')).toBeUndefined();
  });

  it('inherits aliases through string and array extends configs with globs, comments, and URLs', async () => {
    await writeFile(
      tmp,
      'tsconfig.base.json',
      `{
  "$schema": "https://json.schemastore.org/tsconfig",
  /* shared aliases */
  "compilerOptions": {
    "paths": {
      "@shared/*": ["./shared/*"],
    },
  },
  "include": ["**/*.ts"],
}`,
    );
    await writeFile(
      tmp,
      'tsconfig.strict.json',
      `{
  "compilerOptions": {
    "strict": true,
  },
  "include": ["app/**/*.ts"],
}`,
    );
    await writeFile(
      tmp,
      'packages/web/tsconfig.json',
      `{
  "extends": ["../../tsconfig.base.json", "../../tsconfig.strict.json"],
  "include": ["**/*.ts"],
}`,
    );
    await writeFile(
      tmp,
      'packages/api/tsconfig.json',
      `{
  "extends": "../../tsconfig.base.json",
  "include": ["**/*.ts"],
}`,
    );
    const files = [
      await writeFile(tmp, 'shared/util.ts', 'export const util = 1;\n'),
      await writeFile(
        tmp,
        'packages/web/main.ts',
        'import { util } from "@shared/util"; console.log(util);\n',
      ),
      await writeFile(
        tmp,
        'packages/api/main.ts',
        'import { util } from "@shared/util"; console.log(util);\n',
      ),
    ];

    const graph = await buildCodeGraph(tmp, files);
    expect(filesImportingFile(graph, 'shared/util.ts').sort()).toEqual([
      'packages/api/main.ts',
      'packages/web/main.ts',
    ]);
    expect(stderrSpy).not.toHaveBeenCalled();
  });

  it('loads workspace package aliases when package.json contains URLs', async () => {
    await writeFile(
      tmp,
      'package.json',
      JSON.stringify({
        name: 'mono',
        private: true,
        homepage: 'https://example.com/docs//v1',
        workspaces: ['packages/*'],
      }),
    );
    await writeFile(
      tmp,
      'packages/ui/package.json',
      JSON.stringify({
        name: '@acme/ui',
        homepage: 'https://example.com/ui',
        exports: { './button': './src/button.ts' },
      }),
    );
    const files = [
      await writeFile(tmp, 'packages/ui/src/button.ts', 'export const Button = () => null;\n'),
      await writeFile(tmp, 'app.ts', 'import { Button } from "@acme/ui/button"; Button();\n'),
    ];

    const graph = await buildCodeGraph(tmp, files);
    expect(filesImportingFile(graph, 'packages/ui/src/button.ts')).toEqual(['app.ts']);
  });

  it('warns on stderr when tsconfig.json cannot be parsed and deduplicates repeated calls', async () => {
    await writeFile(tmp, 'tsconfig.json', '{ invalid json');
    const files = [await writeFile(tmp, 'src/index.ts', 'export const a = 1;\n')];

    await loadJavaScriptProjectConfigs(tmp, files);
    await loadJavaScriptProjectConfigs(tmp, files);

    expect(stderrSpy).toHaveBeenCalledTimes(1);
    const message = String(stderrSpy.mock.calls[0][0]);
    expect(message).toContain('tsconfig.json');
    expect(message.toLowerCase()).toContain('ignored');
  });

  it('warns on stderr when jsconfig.json cannot be parsed', async () => {
    await writeFile(tmp, 'jsconfig.json', '{ "compilerOptions": ');
    const files = [await writeFile(tmp, 'src/index.js', 'export const a = 1;\n')];

    await loadJavaScriptProjectConfigs(tmp, files);

    expect(stderrSpy).toHaveBeenCalledTimes(1);
    expect(String(stderrSpy.mock.calls[0][0])).toContain('jsconfig.json');
  });

  it('warns on stderr for malformed extended config while preserving child options', async () => {
    await writeFile(tmp, 'tsconfig.base.json', '{ broken parent');
    await writeFile(
      tmp,
      'packages/app/tsconfig.json',
      JSON.stringify({
        extends: '../../tsconfig.base.json',
        compilerOptions: {
          paths: { '@/*': ['./src/*'] },
        },
        include: ['**/*.ts'],
      }),
    );
    const files = [
      await writeFile(tmp, 'packages/app/src/lib.ts', 'export const lib = 1;\n'),
      await writeFile(
        tmp,
        'packages/app/src/main.ts',
        'import { lib } from "@/lib"; console.log(lib);\n',
      ),
    ];

    const graph = await buildCodeGraph(tmp, files);
    expect(filesImportingFile(graph, 'packages/app/src/lib.ts')).toEqual([
      'packages/app/src/main.ts',
    ]);
    expect(stderrSpy).toHaveBeenCalled();
    const combined = stderrSpy.mock.calls.map((c) => String(c[0])).join('');
    expect(combined).toContain('tsconfig.base.json');
  });

  it('warns on stderr when tsconfig.json contains an unterminated block comment', async () => {
    await writeFile(tmp, 'tsconfig.json', '{"compilerOptions": {"paths": {}} /* unterminated');
    const files = [await writeFile(tmp, 'src/index.ts', 'export const a = 1;\n')];

    await loadJavaScriptProjectConfigs(tmp, files);

    expect(stderrSpy).toHaveBeenCalledTimes(1);
    expect(String(stderrSpy.mock.calls[0][0])).toContain('tsconfig.json');
  });
});
