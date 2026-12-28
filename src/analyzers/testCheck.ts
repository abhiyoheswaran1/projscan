import fs from 'node:fs/promises';
import path from 'node:path';
import type { FileEntry, Issue } from '../types.js';

const TEST_FRAMEWORKS = [
  'vitest',
  'jest',
  'mocha',
  'ava',
  'tap',
  'jasmine',
  '@playwright/test',
  'cypress',
];

const JS_TS_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts']);
const TEST_FILE_PATTERNS = ['.test.', '.spec.', '__tests__'];
const MAX_NODE_TEST_SCAN_BYTES = 512 * 1024;
const NPM_PLACEHOLDER_TEST_SCRIPT = /no test specified/i;
const NODE_TEST_IMPORT_RE =
  /(?:^|[^\w$])(?:import\s+(?:[\s\S]*?\s+from\s+)?|require\s*\(\s*|import\s*\(\s*)['"]node:test['"]/m;

export async function check(rootPath: string, files: FileEntry[]): Promise<Issue[]> {
  const issues: Issue[] = [];

  const jsTsFiles = files.filter((f) => JS_TS_EXTENSIONS.has(f.extension));
  if (jsTsFiles.length === 0) return [];

  let hasTestFramework = false;
  let hasTestScript = false;
  try {
    const raw = await fs.readFile(path.join(rootPath, 'package.json'), 'utf-8');
    const pkg = JSON.parse(raw) as Record<string, unknown> | null;
    if (pkg && typeof pkg === 'object' && !Array.isArray(pkg)) {
      const allDeps = {
        ...(isPlainObject(pkg.dependencies) ? pkg.dependencies : {}),
        ...(isPlainObject(pkg.devDependencies) ? pkg.devDependencies : {}),
      };

      for (const framework of TEST_FRAMEWORKS) {
        if (allDeps[framework]) {
          hasTestFramework = true;
          break;
        }
      }
      hasTestScript = hasRealTestScript(pkg.scripts);
    }
  } catch {
    // No package.json
  }

  const testFiles = files.filter((f) =>
    TEST_FILE_PATTERNS.some((pattern) => f.relativePath.includes(pattern)),
  );
  const usesNodeTest = hasTestFramework || hasTestScript ? false : await hasNodeTestImport(jsTsFiles);

  if (hasTestFramework) {
    if (testFiles.length === 0 && !hasTestScript && !usesNodeTest) {
      issues.push({
        id: 'no-test-files',
        title: 'No test files found',
        description:
          'A test framework is configured but no test files were found. Consider adding tests for your code.',
        severity: 'info',
        category: 'testing',
        fixAvailable: false,
      });
    }
    return issues;
  }

  if (!hasTestScript && !usesNodeTest) {
    issues.push({
      id: 'missing-test-framework',
      title: 'No test framework detected',
      description:
        'No testing framework found in dependencies, no test/test:* scripts configured, and no node:test imports detected. Testing is essential for code quality and reliability.',
      severity: 'warning',
      category: 'testing',
      fixAvailable: true,
      fixId: 'add-tests',
    });
  }

  return issues;
}

function hasRealTestScript(scripts: unknown): boolean {
  if (!isPlainObject(scripts)) return false;
  for (const [name, value] of Object.entries(scripts)) {
    if (name !== 'test' && !name.startsWith('test:')) continue;
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (NPM_PLACEHOLDER_TEST_SCRIPT.test(trimmed)) continue;
    return true;
  }
  return false;
}

async function hasNodeTestImport(files: FileEntry[]): Promise<boolean> {
  // Prioritize likely test paths to short-circuit quickly on large repos.
  const ordered = [...files].sort((a, b) => {
    const aLikely = isLikelyTestPath(a.relativePath) ? 0 : 1;
    const bLikely = isLikelyTestPath(b.relativePath) ? 0 : 1;
    return aLikely - bLikely;
  });

  for (const file of ordered) {
    if (file.sizeBytes > MAX_NODE_TEST_SCAN_BYTES) continue;
    let raw: string;
    try {
      raw = await fs.readFile(file.absolutePath, 'utf-8');
    } catch {
      continue;
    }
    if (!raw.includes('node:test')) continue;
    if (NODE_TEST_IMPORT_RE.test(raw)) return true;
  }
  return false;
}

function isLikelyTestPath(relativePath: string): boolean {
  return (
    TEST_FILE_PATTERNS.some((pattern) => relativePath.includes(pattern)) ||
    relativePath.startsWith('test/') ||
    relativePath.startsWith('tests/') ||
    relativePath.includes('/test/') ||
    relativePath.includes('/tests/')
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
