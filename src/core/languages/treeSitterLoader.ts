import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Parser, Language, type Node as SyntaxNode } from 'web-tree-sitter';
import type { AstResult } from '../ast.js';

/**
 * Tree-sitter grammar version pinned for stability. Any grammar upgrade is a
 * semver-minor that must re-run parser tests - see ROADMAP.
 */
export const TREE_SITTER_PYTHON_VERSION = '0.25.0';

let parserInitPromise: Promise<void> | null = null;
const languageCache = new Map<string, Promise<Language>>();
const parserCache = new Map<string, Promise<Parser>>();
const resolvedParsers = new Set<Parser>();
let loaderGeneration = 0;

/**
 * Resolve the directory that ships our vendored .wasm files.
 * - Installed case: `dist/grammars/` alongside the compiled JS.
 * - Dev case (running ts-node / vitest on src/): node_modules of the repo root.
 * The loader probes both and picks the first that exists.
 */
function grammarDirs(): string[] {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const distDir = path.resolve(here, '..', '..', 'grammars');
  const repoRoot = path.resolve(here, '..', '..', '..');
  const nodeModulesWebTs = path.join(repoRoot, 'node_modules', 'web-tree-sitter');
  const nodeModulesPy = path.join(repoRoot, 'node_modules', 'tree-sitter-python');
  const nodeModulesGo = path.join(repoRoot, 'node_modules', 'tree-sitter-go');
  const nodeModulesJava = path.join(repoRoot, 'node_modules', 'tree-sitter-java');
  const nodeModulesRuby = path.join(repoRoot, 'node_modules', 'tree-sitter-ruby');
  const nodeModulesRust = path.join(repoRoot, 'node_modules', 'tree-sitter-rust');
  const nodeModulesPhp = path.join(repoRoot, 'node_modules', 'tree-sitter-php');
  const nodeModulesCSharp = path.join(repoRoot, 'node_modules', 'tree-sitter-c-sharp');
  // 1.7+ — Kotlin doesn't ship a prebuilt wasm in the npm tarball; we
  // build it locally during `npm run build` (see scripts/copy-wasm.mjs's
  // ensureBuiltWasm). At test time (vitest running off src/) the wasm
  // sits inside the package directory, so probe it there too.
  const nodeModulesKotlin = path.join(repoRoot, 'node_modules', 'tree-sitter-kotlin');
  const nodeModulesSwift = path.join(repoRoot, 'node_modules', 'tree-sitter-swift');
  const nodeModulesCpp = path.join(repoRoot, 'node_modules', 'tree-sitter-cpp');
  return [
    distDir,
    nodeModulesWebTs,
    nodeModulesPy,
    nodeModulesGo,
    nodeModulesJava,
    nodeModulesRuby,
    nodeModulesRust,
    nodeModulesPhp,
    nodeModulesCSharp,
    nodeModulesKotlin,
    nodeModulesSwift,
    nodeModulesCpp,
  ];
}

function findWasm(filename: string): string {
  const dirs = grammarDirs();
  for (const dir of dirs) {
    const candidate = path.join(dir, filename);
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(
    `Could not locate ${filename}. Run \`npm run build\` to populate dist/grammars/. ` +
      `Searched: ${dirs.join(', ')}.`,
  );
}

/** Initialize the web-tree-sitter runtime. Idempotent; clears cache on failure. */
export async function ensureParserInit(): Promise<void> {
  if (parserInitPromise) return parserInitPromise;
  const pending = (async (): Promise<void> => {
    await Parser.init({
      locateFile(name: string): string {
        if (name.endsWith('.wasm')) return findWasm(name);
        return name;
      },
    });
  })();
  parserInitPromise = pending;
  pending.catch(() => {
    if (parserInitPromise === pending) parserInitPromise = null;
  });
  return pending;
}

/** Load a named grammar (e.g. 'tree-sitter-python.wasm'). Cached; clears entry on failure. */
export async function loadLanguage(wasmFilename: string): Promise<Language> {
  await ensureParserInit();
  let cached = languageCache.get(wasmFilename);
  if (!cached) {
    const pending = (async (): Promise<Language> => {
      const wasmPath = findWasm(wasmFilename);
      const buf = await readFile(wasmPath);
      return Language.load(buf);
    })();
    cached = pending;
    languageCache.set(wasmFilename, pending);
    pending.catch(() => {
      if (languageCache.get(wasmFilename) === pending) languageCache.delete(wasmFilename);
    });
  }
  return cached;
}

/** Build a new parser pre-configured for a given grammar (caller owns `.delete()`). */
export async function createParserFor(wasmFilename: string): Promise<Parser> {
  const language = await loadLanguage(wasmFilename);
  const parser = new Parser();
  parser.setLanguage(language);
  return parser;
}

/**
 * Get a cached parser pre-configured for a given grammar.
 * Failed loads are evicted from the cache so subsequent calls can retry.
 * All cached parsers are deleted when `__resetLoaderForTests()` runs.
 */
export async function getParserFor(wasmFilename: string): Promise<Parser> {
  let cached = parserCache.get(wasmFilename);
  if (!cached) {
    const gen = loaderGeneration;
    const pending = createParserFor(wasmFilename).then((parser) => {
      if (gen === loaderGeneration) {
        resolvedParsers.add(parser);
      }
      return parser;
    });
    cached = pending;
    parserCache.set(wasmFilename, pending);
    pending.catch(() => {
      if (parserCache.get(wasmFilename) === pending) parserCache.delete(wasmFilename);
    });
  }
  return cached;
}

export interface TreeSitterParseOptions {
  /** Label used in error messages (e.g. 'python', 'c#'). */
  label: string;
  /** Grammar WASM filename (e.g. 'tree-sitter-python.wasm'). */
  wasmFilename: string;
  /** Maximum UTF-8 byte length allowed for `content`. */
  maxFileSize: number;
  /** Raw source text to parse. */
  content: string;
  /** Extract AST facts from the non-null root node while the tree is alive. */
  extract: (rootNode: SyntaxNode) => Omit<AstResult, 'ok' | 'lineCount' | 'reason'>;
}

function emptyFailure(reason: string, lineCount: number): AstResult {
  return {
    ok: false,
    reason,
    imports: [],
    exports: [],
    callSites: [],
    lineCount,
    cyclomaticComplexity: 0,
    functions: [],
  };
}

/**
 * Enforce `maxFileSize`, parse with a cached tree-sitter parser, run
 * `extract(tree.rootNode)`, and always free the WASM `Tree` via `tree.delete()`.
 */
export async function parseWithTreeSitter(options: TreeSitterParseOptions): Promise<AstResult> {
  const { label, wasmFilename, maxFileSize, content, extract } = options;
  const lineCount = content ? content.split('\n').length : 0;
  const byteLength = Buffer.byteLength(content, 'utf8');
  if (byteLength > maxFileSize) {
    return emptyFailure(
      `file exceeds maxFileSize (${byteLength} > ${maxFileSize} bytes)`,
      lineCount,
    );
  }
  try {
    const parser = await getParserFor(wasmFilename);
    const tree = parser.parse(content);
    try {
      if (!tree || !tree.rootNode) {
        return emptyFailure('tree-sitter returned null tree', lineCount);
      }
      const extracted = extract(tree.rootNode);
      return {
        ok: true,
        ...extracted,
        lineCount,
      };
    } finally {
      tree?.delete();
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return emptyFailure(`${label} parse failure: ${msg.slice(0, 120)}`, lineCount);
  }
}

/** Reset the global caches and delete cached Parser instances. Tests only. */
export function __resetLoaderForTests(): void {
  loaderGeneration++;
  parserInitPromise = null;
  languageCache.clear();
  parserCache.clear();
  for (const parser of resolvedParsers) {
    parser.delete();
  }
  resolvedParsers.clear();
}
