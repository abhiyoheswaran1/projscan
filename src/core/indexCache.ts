import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile } from '../utils/atomicWrite.js';
import type { CodeGraph, GraphFile } from './codeGraph.js';

const CACHE_DIR = '.projscan-cache';
const CACHE_FILE = 'graph.json';
// v2: added `adapterId` for multi-language routing.
// v3: added `cyclomaticComplexity` per file (0.11 "Signal Quality"). Older
// caches are discarded on load so we never read back missing CC as 0.
// v4: added `functions: [{name, line, endLine, cyclomaticComplexity}]` per
// file (0.13 "Agent Review"). v3 caches are discarded on first 0.13 run.
// v5: added `references` to per-function entries (1.6 "Operator" — taint
// analysis needs property-shaped reads). v4 caches are discarded on first
// 1.6 run so taint sees populated references on every parsed function.
// v6: added receiver-sensitive `memberCallSites` and `parameters` for
// framework request-source precision. v5 caches are rebuilt so route
// handlers do not fall back to ambiguous bare member names.
// v7: added optional `contextualCallSite` so Express callback handlers can
// be distinguished from ordinary req-shaped helpers.
// v8: added `directCallSites` and `memberAliases` so bare imported DB
// helpers stay visible without treating cache.query() as a raw SQL sink.
// v9: added `memberReferences` for precise qualified framework request reads.
// v10: preserves `contextualCallSite` through object-argument handlers such
// as Fastify `app.route({ handler })`.
const CACHE_VERSION = 10;

interface SerializedGraph {
  version: number;
  rootPath: string;
  files: Array<{
    relativePath: string;
    imports: GraphFile['imports'];
    exports: GraphFile['exports'];
    callSites: string[];
    lineCount: number;
    cyclomaticComplexity: number;
    functions: GraphFile['functions'];
    mtimeMs: number;
    parseOk: boolean;
    parseReason?: string;
    adapterId?: string;
  }>;
  createdAt: string;
}

/**
 * Load a previously cached code graph, if present and valid. Returns undefined
 * when there's no cache or the cache is incompatible - caller should rebuild.
 */
export async function loadCachedGraph(rootPath: string): Promise<CodeGraph | undefined> {
  const cachePath = path.join(rootPath, CACHE_DIR, CACHE_FILE);
  let raw: string;
  try {
    raw = await fs.readFile(cachePath, 'utf-8');
  } catch {
    return undefined;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as Partial<SerializedGraph>).version !== CACHE_VERSION ||
    !Array.isArray((parsed as Partial<SerializedGraph>).files)
  ) {
    return undefined;
  }

  const valid = parsed as SerializedGraph;
  const files = new Map<string, GraphFile>();
  for (const entry of valid.files) {
    files.set(entry.relativePath, {
      relativePath: entry.relativePath,
      imports: entry.imports,
      exports: entry.exports,
      callSites: entry.callSites,
      lineCount: entry.lineCount,
      cyclomaticComplexity: entry.cyclomaticComplexity,
      functions: entry.functions ?? [],
      mtimeMs: entry.mtimeMs,
      parseOk: entry.parseOk,
      parseReason: entry.parseReason,
      adapterId: entry.adapterId,
    });
  }

  // Derived indexes are rebuilt on load - cheap compared to re-parsing.
  // Return a partial graph the caller will rehydrate via buildCodeGraph.
  return {
    files,
    packageImporters: new Map(),
    localImporters: new Map(),
    symbolDefs: new Map(),
    scannedFiles: files.size,
  };
}

/**
 * Persist the graph. Creates .projscan-cache/ if needed. Swallows errors -
 * caching is best-effort, never blocks a run.
 */
export async function saveCachedGraph(rootPath: string, graph: CodeGraph): Promise<void> {
  const dir = path.join(rootPath, CACHE_DIR);
  try {
    await fs.mkdir(dir, { recursive: true });
  } catch {
    return;
  }

  const payload: SerializedGraph = {
    version: CACHE_VERSION,
    rootPath,
    files: [...graph.files.values()].map((entry) => ({
      relativePath: entry.relativePath,
      imports: entry.imports,
      exports: entry.exports,
      callSites: entry.callSites,
      lineCount: entry.lineCount,
      cyclomaticComplexity: entry.cyclomaticComplexity,
      functions: entry.functions ?? [],
      mtimeMs: entry.mtimeMs,
      parseOk: entry.parseOk,
      parseReason: entry.parseReason,
      adapterId: entry.adapterId,
    })),
    createdAt: new Date().toISOString(),
  };

  try {
    await atomicWriteFile(path.join(dir, CACHE_FILE), JSON.stringify(payload));
    // Ensure users don't accidentally commit the cache.
    const gitignorePath = path.join(dir, '.gitignore');
    await fs.writeFile(gitignorePath, '*\n', 'utf-8');
  } catch {
    // ignore - cache is best-effort
  }
}

export async function invalidateCache(rootPath: string): Promise<void> {
  const cachePath = path.join(rootPath, CACHE_DIR, CACHE_FILE);
  try {
    await fs.unlink(cachePath);
  } catch {
    // ignore
  }
}
