import fs from 'node:fs/promises';
import path from 'node:path';
import type { FileEntry, Issue } from '../types.js';
import { buildImportGraph } from '../core/importGraph.js';
import { detectWorkspaces } from '../core/monorepo.js';
import { findDependencyLines } from '../utils/packageJsonLocator.js';
import {
  collectRequiredPeerDependencies,
  extractCssImportPackages,
  extractPostcssConfigPackages,
} from './unusedDependencyContext.js';

/**
 * Patterns for packages that are typically not imported directly from source
 * but are still legitimately used (plugins, configs, types, peer tooling).
 * Without this allowlist we'd flag everything in devDependencies.
 */
const IMPLICIT_USE_PREFIXES = [
  '@types/',
  'eslint-plugin-',
  'eslint-config-',
  'prettier-plugin-',
  'postcss-plugin-',
  'rollup-plugin-',
  'vite-plugin-',
  'babel-plugin-',
  'babel-preset-',
  'stylelint-plugin-',
  'stylelint-config-',
  // tree-sitter language packages ship a .wasm grammar that consumers
  // typically vendor via a build script (copy to dist/grammars/) rather
  // than `import`-ing. Without this prefix, every codebase using
  // tree-sitter-python / tree-sitter-go / tree-sitter-rust / etc. via the
  // wasm-vendor pattern hits a false positive.
  'tree-sitter-',
];

const IMPLICIT_USE_EXACT = new Set([
  'typescript',
  'ts-node',
  'tsx',
  'tsup',
  'esbuild',
  'vite',
  'webpack',
  'rollup',
  'parcel',
  'eslint',
  'prettier',
  'stylelint',
  'husky',
  'lint-staged',
  'commitlint',
  '@commitlint/config-conventional',
  'semantic-release',
  'nx',
  'lerna',
  'rimraf',
  'cross-env',
  'concurrently',
  'nodemon',
  'npm-run-all',
  'only-allow',
  'zx',
  'chokidar',
  'react-scripts',
  'next',
  'nuxt',
  'vitest',
  'jest',
  'mocha',
  'ava',
  'tap',
  'jasmine',
  '@playwright/test',
  'cypress',
  'storybook',
  '@storybook/react',
]);

function isImplicitlyUsed(pkg: string): boolean {
  if (IMPLICIT_USE_EXACT.has(pkg)) return true;
  return IMPLICIT_USE_PREFIXES.some((prefix) => pkg.startsWith(prefix));
}

export async function check(rootPath: string, files: FileEntry[]): Promise<Issue[]> {
  // Build the import graph once across the whole repo. We slice it per-package
  // below for workspace-aware mode.
  const fullGraph = await buildImportGraph(rootPath, files);

  // Workspace detection. When the repo is a single package (kind 'none') or a
  // root-only manifest with no real workspaces, we degrade to the original
  // single-manifest path for full backward compatibility.
  const ws = await detectWorkspaces(rootPath);
  const realWorkspaces = ws.packages.filter((p) => !p.isRoot);
  const isMonorepo = ws.kind !== 'none' && realWorkspaces.length > 0;

  if (!isMonorepo) {
    return await checkOnePackage(rootPath, rootPath, '', fullGraph, files);
  }

  // Workspace-aware: check the root manifest (if any) AND each workspace package.
  // Each gets its own deps-vs-imports comparison, scoped to the files that
  // belong to that package by longest-prefix path matching.
  const issues: Issue[] = [];
  const rootPkg = ws.packages.find((p) => p.isRoot);
  if (rootPkg) {
    // Root manifest: only consider files NOT under any workspace package dir.
    const claimedPrefixes = realWorkspaces.map((p) => p.relativePath).filter((p) => p.length > 0);
    const rootFiles = files.filter(
      (f) => !claimedPrefixes.some((prefix) => f.relativePath.startsWith(prefix + '/')),
    );
    issues.push(...(await checkOnePackage(rootPath, rootPath, '', fullGraph, rootFiles)));
  }

  for (const wp of realWorkspaces) {
    const pkgDir = path.join(rootPath, wp.relativePath);
    const prefix = wp.relativePath + '/';
    const wpFiles = files.filter(
      (f) => f.relativePath === wp.relativePath || f.relativePath.startsWith(prefix),
    );
    issues.push(
      ...(await checkOnePackage(pkgDir, rootPath, wp.relativePath, fullGraph, wpFiles)),
    );
  }

  return issues;
}

/**
 * Run the unused-dependency check against one package.json.
 *
 * @param packageDir absolute path to the directory containing package.json.
 * @param locationPrefix path prefix (relative to repo root) used in issue
 *   `locations.file`. Empty string for the repo root; e.g. `packages/foo` for
 *   a workspace package - produces locations like `packages/foo/package.json`.
 * @param fullGraph repo-wide import graph (built once and reused).
 * @param scopedFiles file list this manifest is responsible for. We slice the
 *   global graph down to imports from these files only.
 */
async function checkOnePackage(
  packageDir: string,
  rootPath: string,
  locationPrefix: string,
  fullGraph: Awaited<ReturnType<typeof buildImportGraph>>,
  scopedFiles: FileEntry[],
): Promise<Issue[]> {
  const pkgPath = path.join(packageDir, 'package.json');
  let raw: string;
  try {
    raw = await fs.readFile(pkgPath, 'utf-8');
  } catch {
    return [];
  }
  let pkg: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return [];
    pkg = parsed;
  } catch {
    return [];
  }

  const dependencies = toStringRecord(pkg.dependencies);
  const devDependencies = toStringRecord(pkg.devDependencies);
  const allDeclared = new Set([...Object.keys(dependencies), ...Object.keys(devDependencies)]);
  if (allDeclared.size === 0) return [];

  // Project per-package usage: walk only the files this manifest covers and
  // collect external packages from the resolved package index. This avoids
  // counting tsconfig path aliases as dependency imports.
  const usedPackages = new Set<string>();
  const scopedRelativePaths = new Set(scopedFiles.map((f) => f.relativePath));
  for (const [pkgName, importers] of fullGraph.packageImporters ?? []) {
    for (const importer of importers) {
      if (scopedRelativePaths.has(importer)) {
        usedPackages.add(pkgName);
        break;
      }
    }
  }

  const scriptUsedBinaries = extractScriptBinaries(pkg);
  const postcssPackages = await extractPostcssConfigPackages(packageDir, pkg);
  const cssPackages = await extractCssImportPackages(scopedFiles);
  const directlyUsed = new Set<string>([...usedPackages, ...scriptUsedBinaries, ...postcssPackages, ...cssPackages]);
  for (const name of allDeclared) {
    if (isImplicitlyUsed(name)) directlyUsed.add(name);
  }
  const requiredPeers = await collectRequiredPeerDependencies(
    packageDir,
    rootPath,
    allDeclared,
    directlyUsed,
  );
  const locations = await findDependencyLines(packageDir);
  const locationFile = locationPrefix ? `${locationPrefix}/package.json` : 'package.json';
  const unused: Issue[] = [];

  for (const name of allDeclared) {
    if (directlyUsed.has(name)) continue;
    if (requiredPeers.has(name)) continue;

    const isDev = name in devDependencies;
    const line = locations?.lineOfDependency.get(name);
    const inWorkspace = locationPrefix ? ` (workspace: ${locationPrefix})` : '';

    unused.push({
      id: locationPrefix
        ? `unused-dependency-${locationPrefix}-${name}`
        : `unused-dependency-${name}`,
      title: `Unused ${isDev ? 'dev' : ''} dependency: ${name}${inWorkspace}`
        .replace('  ', ' ')
        .trim(),
      description: `The package "${name}" is declared in ${locationFile} but never imported from source files under that package. If it's used only in package.json scripts or as a plugin, add it to the projscan allowlist via .projscanrc → disableRules.`,
      severity: isDev ? 'info' : 'warning',
      category: 'dependencies',
      fixAvailable: false,
      locations: locations ? [{ file: locationFile, line: line ?? 1 }] : undefined,
    });
  }

  return unused;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toStringRecord(value: unknown): Record<string, string> {
  if (!isPlainObject(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(value)) {
    if (typeof val === 'string') out[key] = val;
  }
  return out;
}

function extractScriptBinaries(pkg: Record<string, unknown>): Set<string> {
  const scripts = toStringRecord(pkg.scripts);
  const bins = new Set<string>();
  for (const value of Object.values(scripts)) {
    for (const token of value.split(/[\s&|;]+/)) {
      if (!token) continue;
      if (token.startsWith('-')) continue;
      if (token.includes('\\')) continue;
      if (token.startsWith('@')) {
        const scopedMatch = /^(@[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)(?:@|\/|$)/.exec(token);
        if (scopedMatch) bins.add(scopedMatch[1]);
        continue;
      }
      if (token.includes('/')) continue;
      if (!/^[\w][\w@-]*$/.test(token)) continue;
      bins.add(token);
    }
  }
  return bins;
}
