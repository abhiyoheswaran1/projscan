import fs from 'node:fs/promises';
import path from 'node:path';
import { parse } from '@babel/parser';
import type { FileEntry } from '../types.js';

const CSS_EXTENSIONS = new Set(['.css', '.scss', '.sass', '.less', '.pcss', '.postcss']);
const MAX_CSS_SCAN_BYTES = 512 * 1024;
const POSTCSS_JSON_CONFIGS = ['.postcssrc', '.postcssrc.json'];
const POSTCSS_JS_CONFIGS = [
  'postcss.config.js',
  'postcss.config.mjs',
  'postcss.config.cjs',
  'postcss.config.ts',
  'postcss.config.mts',
  'postcss.config.cts',
  '.postcssrc.js',
  '.postcssrc.cjs',
  '.postcssrc.mjs',
];

const CSS_IMPORT_RE =
  /@import\s+(?:url\(\s*(?:['"]([^'"]+)['"]|([^'")\s]+))\s*\)|['"]([^'"]+)['"])/gi;
const CSS_PLUGIN_RE = /@plugin\s+['"]([^'"]+)['"]/gi;

export async function extractPostcssConfigPackages(
  packageDir: string,
  pkg: Record<string, unknown>,
): Promise<Set<string>> {
  const packages = new Set<string>();

  if (isPlainObject(pkg.postcss)) {
    collectPluginsFromValue(pkg.postcss.plugins, packages);
  }

  for (const name of POSTCSS_JSON_CONFIGS) {
    const raw = await readOptionalText(path.join(packageDir, name));
    if (!raw) continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isPlainObject(parsed)) {
        collectPluginsFromValue(parsed.plugins, packages);
      }
    } catch {
      // Ignore malformed config file.
    }
  }

  for (const name of POSTCSS_JS_CONFIGS) {
    const raw = await readOptionalText(path.join(packageDir, name));
    if (!raw) continue;
    extractPluginsFromJsConfig(raw, packages);
  }

  return packages;
}

export async function extractCssImportPackages(scopedFiles: FileEntry[]): Promise<Set<string>> {
  const packages = new Set<string>();

  for (const file of scopedFiles) {
    if (!CSS_EXTENSIONS.has(file.extension)) continue;
    if (file.sizeBytes > MAX_CSS_SCAN_BYTES) continue;
    const raw = await readOptionalText(file.absolutePath);
    if (!raw) continue;

    const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '');
    CSS_IMPORT_RE.lastIndex = 0;
    for (let match = CSS_IMPORT_RE.exec(stripped); match; match = CSS_IMPORT_RE.exec(stripped)) {
      const spec = match[1] ?? match[2] ?? match[3];
      const pkgName = normalizePackageSpecifier(spec, true);
      if (pkgName) packages.add(pkgName);
    }

    CSS_PLUGIN_RE.lastIndex = 0;
    for (let match = CSS_PLUGIN_RE.exec(stripped); match; match = CSS_PLUGIN_RE.exec(stripped)) {
      const pkgName = normalizePackageSpecifier(match[1], true);
      if (pkgName) packages.add(pkgName);
    }
  }

  return packages;
}

export async function collectRequiredPeerDependencies(
  packageDir: string,
  rootPath: string,
  allDeclared: Set<string>,
  initiallyUsed: Set<string>,
): Promise<Set<string>> {
  const used = new Set<string>();
  const queue: string[] = [];
  const visited = new Set<string>();

  for (const pkgName of initiallyUsed) {
    if (allDeclared.has(pkgName) && !visited.has(pkgName)) {
      visited.add(pkgName);
      queue.push(pkgName);
    }
  }

  let lockfileCache: Record<string, unknown> | null | undefined;
  const getLockfilePackages = async (): Promise<Record<string, unknown> | null> => {
    if (lockfileCache !== undefined) return lockfileCache;
    lockfileCache = await readLockfilePackages(packageDir, rootPath);
    return lockfileCache;
  };

  while (queue.length > 0) {
    const depName = queue.shift()!;
    if (!isSafePackageName(depName)) continue;

    const meta = await readInstalledPeerMeta(packageDir, rootPath, depName, getLockfilePackages);
    if (!meta) continue;

    for (const peer of Object.keys(meta.peerDependencies)) {
      const peerMeta = meta.peerDependenciesMeta[peer];
      if (isPlainObject(peerMeta) && peerMeta.optional === true) continue;
      if (!allDeclared.has(peer)) continue;
      if (!used.has(peer)) used.add(peer);
      if (!visited.has(peer)) {
        visited.add(peer);
        queue.push(peer);
      }
    }
  }

  return used;
}

function collectPluginsFromValue(value: unknown, out: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === 'string') {
        const name = normalizePackageSpecifier(item, false);
        if (name) out.add(name);
      } else if (Array.isArray(item) && typeof item[0] === 'string') {
        const name = normalizePackageSpecifier(item[0], false);
        if (name) out.add(name);
      }
    }
    return;
  }
  if (isPlainObject(value)) {
    for (const key of Object.keys(value)) {
      const name = normalizePackageSpecifier(key, false);
      if (name) out.add(name);
    }
  }
}

function extractPluginsFromJsConfig(raw: string, out: Set<string>): void {
  let ast: unknown;
  try {
    ast = parse(raw, {
      sourceType: 'unambiguous',
      plugins: ['typescript'],
      errorRecovery: true,
    });
  } catch {
    return;
  }

  walkAst(ast, (node) => {
    const type = node.type;
    if (
      (type === 'ImportDeclaration' || type === 'ExportNamedDeclaration') &&
      isPlainObject(node.source) &&
      typeof node.source.value === 'string'
    ) {
      const pkg = normalizePackageSpecifier(node.source.value, false);
      if (pkg) out.add(pkg);
      return;
    }

    if (
      type === 'CallExpression' &&
      isPlainObject(node.callee) &&
      node.callee.type === 'Identifier' &&
      node.callee.name === 'require' &&
      Array.isArray(node.arguments) &&
      isPlainObject(node.arguments[0]) &&
      node.arguments[0].type === 'StringLiteral' &&
      typeof node.arguments[0].value === 'string'
    ) {
      const pkg = normalizePackageSpecifier(node.arguments[0].value, false);
      if (pkg) out.add(pkg);
      return;
    }

    if (type === 'ObjectProperty' && isPluginsKey(node.key) && isPlainObject(node.value)) {
      collectPluginsFromAstNode(node.value, out);
    }
  });
}

function isPluginsKey(key: unknown): boolean {
  if (!isPlainObject(key)) return false;
  if (key.type === 'Identifier') return key.name === 'plugins';
  if (key.type === 'StringLiteral') return key.value === 'plugins';
  return false;
}

function collectPluginsFromAstNode(node: Record<string, unknown>, out: Set<string>): void {
  if (node.type === 'ObjectExpression' && Array.isArray(node.properties)) {
    for (const prop of node.properties) {
      if (!isPlainObject(prop) || prop.type !== 'ObjectProperty' || !isPlainObject(prop.key)) {
        continue;
      }
      const rawKey =
        prop.key.type === 'StringLiteral'
          ? prop.key.value
          : prop.key.type === 'Identifier' && !prop.computed
            ? prop.key.name
            : null;
      if (typeof rawKey === 'string') {
        const pkg = normalizePackageSpecifier(rawKey, false);
        if (pkg) out.add(pkg);
      }
    }
    return;
  }

  if (node.type === 'ArrayExpression' && Array.isArray(node.elements)) {
    for (const element of node.elements) {
      if (!isPlainObject(element)) continue;
      if (element.type === 'StringLiteral' && typeof element.value === 'string') {
        const pkg = normalizePackageSpecifier(element.value, false);
        if (pkg) out.add(pkg);
      } else if (
        element.type === 'ArrayExpression' &&
        Array.isArray(element.elements) &&
        isPlainObject(element.elements[0]) &&
        element.elements[0].type === 'StringLiteral' &&
        typeof element.elements[0].value === 'string'
      ) {
        const pkg = normalizePackageSpecifier(element.elements[0].value, false);
        if (pkg) out.add(pkg);
      }
    }
  }
}

function walkAst(root: unknown, visit: (node: Record<string, unknown>) => void): void {
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || typeof current !== 'object') continue;
    if (Array.isArray(current)) {
      for (const item of current) stack.push(item);
      continue;
    }
    const node = current as Record<string, unknown>;
    if (typeof node.type === 'string') {
      visit(node);
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') stack.push(value);
    }
  }
}

interface PeerMeta {
  peerDependencies: Record<string, unknown>;
  peerDependenciesMeta: Record<string, unknown>;
}

async function readInstalledPeerMeta(
  packageDir: string,
  rootPath: string,
  depName: string,
  getLockfilePackages: () => Promise<Record<string, unknown> | null>,
): Promise<PeerMeta | null> {
  const segments = depName.split('/');
  const candidates = [path.join(packageDir, 'node_modules', ...segments, 'package.json')];
  if (path.resolve(packageDir) !== path.resolve(rootPath)) {
    candidates.push(path.join(rootPath, 'node_modules', ...segments, 'package.json'));
  }

  for (const candidate of candidates) {
    const raw = await readOptionalText(candidate);
    if (!raw) continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isPlainObject(parsed)) {
        return toPeerMeta(parsed);
      }
    } catch {
      continue;
    }
  }

  const lockPackages = await getLockfilePackages();
  if (!lockPackages) return null;
  const lockKey = `node_modules/${depName}`;
  const entry = Object.hasOwn(lockPackages, lockKey) ? lockPackages[lockKey] : undefined;
  return isPlainObject(entry) ? toPeerMeta(entry) : null;
}

function toPeerMeta(record: Record<string, unknown>): PeerMeta {
  return {
    peerDependencies: isPlainObject(record.peerDependencies) ? record.peerDependencies : {},
    peerDependenciesMeta: isPlainObject(record.peerDependenciesMeta)
      ? record.peerDependenciesMeta
      : {},
  };
}

async function readLockfilePackages(
  packageDir: string,
  rootPath: string,
): Promise<Record<string, unknown> | null> {
  const candidates = [path.join(packageDir, 'package-lock.json')];
  if (path.resolve(packageDir) !== path.resolve(rootPath)) {
    candidates.push(path.join(rootPath, 'package-lock.json'));
  }
  for (const candidate of candidates) {
    const raw = await readOptionalText(candidate);
    if (!raw) continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isPlainObject(parsed) && isPlainObject(parsed.packages)) {
        return parsed.packages;
      }
    } catch {
      continue;
    }
  }
  return null;
}

function normalizePackageSpecifier(raw: string | undefined, stripTilde: boolean): string | null {
  if (!raw) return null;
  let spec = raw.trim();
  if (!spec) return null;
  if (stripTilde && spec.startsWith('~')) spec = spec.slice(1);
  if (
    spec.startsWith('.') ||
    spec.startsWith('/') ||
    spec.startsWith('node:') ||
    spec.startsWith('//') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(spec)
  ) {
    return null;
  }
  if (spec.startsWith('@')) {
    const parts = spec.split('/');
    if (parts.length < 2 || !parts[0] || !parts[1]) return null;
    return `${parts[0]}/${parts[1]}`;
  }
  const first = spec.split('/')[0];
  return first || null;
}

function isSafePackageName(name: string): boolean {
  if (!name || name.includes('\0') || name.includes('\\')) return false;
  const parts = name.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..')) return false;
  if (name.startsWith('@')) return parts.length === 2;
  return parts.length === 1;
}

async function readOptionalText(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, 'utf-8');
  } catch {
    return null;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
