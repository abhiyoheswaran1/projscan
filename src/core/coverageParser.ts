import fs from 'node:fs/promises';
import path from 'node:path';
import type { CoverageReport, FileCoverage, CoverageSource } from '../types.js';

const CANDIDATES: Array<{ path: string; source: CoverageSource }> = [
  { path: 'coverage/lcov.info', source: 'lcov' },
  { path: 'coverage/coverage-final.json', source: 'coverage-final' },
  { path: 'coverage/coverage-summary.json', source: 'coverage-summary' },
];

/**
 * Detect and parse whatever coverage file the project has. Supports the three
 * common formats produced by Istanbul/c8/Vitest/Jest:
 *   - lcov.info (line-oriented LCOV)
 *   - coverage-final.json (Istanbul per-file detail)
 *   - coverage-summary.json (Istanbul per-file summary)
 *
 * Returns per-file line coverage, normalized to relative posix paths.
 */
export async function parseCoverage(rootPath: string): Promise<CoverageReport> {
  for (const candidate of CANDIDATES) {
    const full = path.join(rootPath, candidate.path);
    let raw: string;
    try {
      raw = await fs.readFile(full, 'utf-8');
    } catch {
      continue;
    }

    try {
      const files = parseByFormat(raw, candidate.source, rootPath);
      const totalCoverage = computeTotal(files);
      return {
        available: true,
        source: candidate.source,
        sourceFile: candidate.path,
        totalCoverage,
        files,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        available: false,
        reason: `Failed to parse ${candidate.path}: ${msg}`,
        source: candidate.source,
        sourceFile: candidate.path,
        totalCoverage: 0,
        files: [],
      };
    }
  }

  return {
    available: false,
    reason:
      'No coverage file found. Expected one of: coverage/lcov.info, coverage/coverage-final.json, coverage/coverage-summary.json',
    source: null,
    sourceFile: null,
    totalCoverage: 0,
    files: [],
  };
}

function parseByFormat(raw: string, source: CoverageSource, rootPath: string): FileCoverage[] {
  if (source === 'lcov') return parseLcov(raw, rootPath);
  if (source === 'coverage-final') return parseCoverageFinal(raw, rootPath);
  return parseCoverageSummary(raw, rootPath);
}

/**
 * LCOV - record-oriented plain text:
 *   SF:/abs/path/to/file.ts
 *   LF:100         (lines found)
 *   LH:85          (lines hit)
 *   end_of_record
 */
function parseLcov(raw: string, rootPath: string): FileCoverage[] {
  const files: FileCoverage[] = [];
  let currentFile: string | null = null;
  let linesFound = 0;
  let linesHit = 0;
  let sawLcovRecord = false;

  const flushCurrent = (): void => {
    if (!currentFile) return;
    const relativePath = toRelativePosix(currentFile, rootPath);
    files.push({
      relativePath,
      linesFound,
      linesHit,
      lineCoverage: linesFound > 0 ? (linesHit / linesFound) * 100 : 0,
    });
    currentFile = null;
  };

  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('SF:')) {
      flushCurrent();
      sawLcovRecord = true;
      currentFile = trimmed.slice(3);
      linesFound = 0;
      linesHit = 0;
    } else if (trimmed.startsWith('LF:')) {
      sawLcovRecord = true;
      linesFound = parseNonNegativeInt(trimmed.slice(3));
    } else if (trimmed.startsWith('LH:')) {
      sawLcovRecord = true;
      linesHit = parseNonNegativeInt(trimmed.slice(3));
    } else if (
      trimmed.startsWith('TN:') ||
      trimmed.startsWith('DA:') ||
      trimmed.startsWith('BRF:') ||
      trimmed.startsWith('BRH:') ||
      trimmed.startsWith('FNF:') ||
      trimmed.startsWith('FNH:')
    ) {
      sawLcovRecord = true;
    } else if (trimmed === 'end_of_record') {
      sawLcovRecord = true;
      flushCurrent();
    }
  }

  flushCurrent();

  if (raw.trim().length > 0 && !sawLcovRecord) {
    throw new Error('No LCOV records found');
  }

  return files;
}

/**
 * coverage-final.json - Istanbul per-file detail:
 *   { "/abs/path/file.ts": { "path": "...", "statementMap": {...}, "s": { "0": 1, "1": 0 }, ... } }
 * We approximate line coverage from statement counts (statements is the closest
 * thing to "line" when line-level data isn't separately broken out).
 */
function parseCoverageFinal(raw: string, rootPath: string): FileCoverage[] {
  const payload = JSON.parse(raw) as unknown;
  if (!isPlainObject(payload)) {
    throw new Error('Expected a JSON object payload');
  }
  const files: FileCoverage[] = [];

  for (const [absPath, entry] of Object.entries(payload)) {
    if (!isPlainObject(entry)) continue;
    const s = entry.s;
    if (!isPlainObject(s)) continue;

    const counts = Object.values(s);
    const statementsFound = counts.length;
    const statementsHit = counts.filter(
      (n) => typeof n === 'number' && Number.isFinite(n) && n > 0,
    ).length;

    files.push({
      relativePath: toRelativePosix(absPath, rootPath),
      linesFound: statementsFound,
      linesHit: statementsHit,
      lineCoverage: statementsFound > 0 ? (statementsHit / statementsFound) * 100 : 0,
    });
  }

  return files;
}

/**
 * coverage-summary.json - Istanbul per-file summary:
 *   { "total": {...}, "/abs/path/file.ts": { "lines": { "total": 100, "covered": 85, "pct": 85.0 }, ... } }
 */
function parseCoverageSummary(raw: string, rootPath: string): FileCoverage[] {
  const payload = JSON.parse(raw) as unknown;
  if (!isPlainObject(payload)) {
    throw new Error('Expected a JSON object payload');
  }
  const files: FileCoverage[] = [];

  for (const [key, entry] of Object.entries(payload)) {
    if (key === 'total') continue;
    if (!isPlainObject(entry)) continue;
    const lines = entry.lines;
    if (!isPlainObject(lines)) continue;

    const total = nonNegativeFinite(lines.total);
    const covered = nonNegativeFinite(lines.covered);
    const pct =
      typeof lines.pct === 'number' && Number.isFinite(lines.pct)
        ? Math.max(0, lines.pct)
        : total > 0
          ? (covered / total) * 100
          : 0;

    files.push({
      relativePath: toRelativePosix(key, rootPath),
      linesFound: total,
      linesHit: covered,
      lineCoverage: pct,
    });
  }

  return files;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parseNonNegativeInt(raw: string): number {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function nonNegativeFinite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function toRelativePosix(fsPath: string, rootPath: string): string {
  const normalized = fsPath.replace(/\\/g, '/');
  const absRoot = path.resolve(rootPath);
  const absolute = path.isAbsolute(normalized)
    ? path.resolve(normalized)
    : path.resolve(absRoot, normalized);
  const rel = path.relative(absRoot, absolute);
  if (rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) {
    return rel.split(path.sep).join('/');
  }
  return normalized;
}

function computeTotal(files: FileCoverage[]): number {
  const totals = files.reduce(
    (acc, f) => {
      acc.found += nonNegativeFinite(f.linesFound);
      acc.hit += nonNegativeFinite(f.linesHit);
      return acc;
    },
    { found: 0, hit: 0 },
  );
  return totals.found > 0 ? (totals.hit / totals.found) * 100 : 0;
}

/**
 * Build a Map<relativePath, coverage%> for fast lookup.
 */
export function coverageMap(report: CoverageReport): Map<string, number> {
  const map = new Map<string, number>();
  for (const f of report.files) {
    map.set(f.relativePath, f.lineCoverage);
  }
  return map;
}
