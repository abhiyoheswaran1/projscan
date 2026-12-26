/**
 * Rough token estimator and record-aware truncator for MCP tool output.
 *
 * Uses the widely-used "~4 chars per token" heuristic. Good enough for
 * prioritization - absolute accuracy is not required.
 */

export const CHARS_PER_TOKEN = 4;

export function estimateTokens(value: string): number {
  return Math.ceil(value.length / CHARS_PER_TOKEN);
}

export interface BudgetOptions {
  /** Max tokens allowed in the serialized output. */
  maxTokens?: number;
  /** Treat arrays at these paths (e.g. "entries", "hotspots") as truncatable. */
  truncatablePaths?: string[];
}

export interface BudgetResult<T> {
  value: T;
  truncated: boolean;
  estimatedTokens: number;
}

/**
 * Apply a token budget to a structured result. If the JSON-serialized form
 * fits within maxTokens, return as-is. Otherwise, walk truncatable array
 * fields and trim them until we fit (or give up and mark truncated).
 */
export function applyBudget<T>(value: T, options: BudgetOptions = {}): BudgetResult<T> {
  const maxTokens = options.maxTokens;
  if (!maxTokens || maxTokens <= 0) {
    return {
      value,
      truncated: false,
      estimatedTokens: estimateTokens(safeStringify(value)),
    };
  }

  let current = value;
  let serialized = safeStringify(current);
  let tokens = estimateTokens(serialized);

  if (tokens <= maxTokens) {
    return { value: current, truncated: false, estimatedTokens: tokens };
  }

  // Try trimming truncatable arrays progressively: halve each step.
  const paths = options.truncatablePaths ?? findArrayPaths(current);
  const canTrimTopLevelArray = Array.isArray(current) && options.truncatablePaths === undefined;
  const allowMapFallback = options.truncatablePaths === undefined && !Array.isArray(current);
  const mapPaths = allowMapFallback ? findPrimitiveMapPaths(current) : [];
  if (paths.length === 0 && !canTrimTopLevelArray && mapPaths.length === 0) {
    return { value: current, truncated: true, estimatedTokens: tokens };
  }

  let attempt = 0;
  while (tokens > maxTokens && attempt < 20) {
    let next = trimArrays(current, paths, 0.5);
    let nextSerialized = safeStringify(next);
    if ((next === current || nextSerialized.length >= serialized.length) && mapPaths.length > 0) {
      next = trimPrimitiveMaps(current, mapPaths, 0.5);
      nextSerialized = safeStringify(next);
    }
    if (next === current || nextSerialized.length >= serialized.length) {
      break;
    }
    current = next;
    serialized = nextSerialized;
    tokens = estimateTokens(serialized);
    attempt++;
  }

  return {
    value: current,
    truncated: tokens > maxTokens || attempt > 0,
    estimatedTokens: tokens,
  };
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return String(value);
  }
}

/**
 * 1.5+ — `_cost` sidecar shape attached to every MCP tool result.
 * `estimatedTokens` is the chars-divided-by-4 approximation of the
 * serialized output's token count. `tier` is set by tools that
 * implement adaptive shaping (e.g., projscan_review) to tell the
 * caller which shape they got.
 */
export interface CostSidecar {
  estimatedTokens: number;
  tier?: string;
}

/**
 * Attach a `_cost` sidecar to the result. Mirrors the shape of
 * `attachBudgetSidecar` in server.ts so arrays and primitives are
 * wrapped rather than spread (object spread over an array yields a
 * garbled `{ "0": ..., "1": ..., _cost }` object).
 *
 * If the result already has a `tier` field at top level (set by
 * adaptive tools like projscan_review), it's lifted into the sidecar
 * so the agent sees the chosen shape in one place.
 */
export function attachCostSidecar(value: unknown, estimatedTokens: number): unknown {
  const cost: CostSidecar = { estimatedTokens };
  if (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof (value as Record<string, unknown>).tier === 'string'
  ) {
    cost.tier = (value as Record<string, unknown>).tier as string;
  }
  if (Array.isArray(value)) {
    return { value, _cost: cost };
  }
  if (value === null || typeof value !== 'object') {
    return { value, _cost: cost };
  }
  return { ...(value as Record<string, unknown>), _cost: cost };
}

/**
 * Find top-level and nested (up to depth 2) array field paths using dot
 * notation so tools with nested lists (e.g. `licenses.packages`,
 * `sizes.packages`) respect `max_tokens` without duplicating truncation logic.
 */
function findArrayPaths(value: unknown, prefix = '', depth = 0): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value) || depth > 2) return [];
  const paths: string[] = [];
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (Array.isArray(v)) {
      paths.push(full);
    } else if (depth < 2 && isPlainObject(v)) {
      paths.push(...findArrayPaths(v, full, depth + 1));
    }
  }
  return paths;
}

/**
 * Find flat primitive-valued record maps (e.g. `dependencies`,
 * `devDependencies`, `licenses.byLicense`) that can be trimmed if array
 * truncation alone is still over budget.
 */
function findPrimitiveMapPaths(value: unknown, prefix = '', depth = 0): string[] {
  if (!isPlainObject(value) || depth > 2) return [];
  const paths: string[] = [];
  for (const [key, v] of Object.entries(value)) {
    if (!isPlainObject(v)) continue;
    const full = prefix ? `${prefix}.${key}` : key;
    if (isPrimitiveMap(v)) {
      if (Object.keys(v).length > 1) paths.push(full);
    } else if (depth < 2) {
      paths.push(...findPrimitiveMapPaths(v, full, depth + 1));
    }
  }
  return paths;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isPrimitiveMap(value: Record<string, unknown>): boolean {
  const entries = Object.values(value);
  return (
    entries.length > 0 &&
    entries.every(
      (v) =>
        v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean',
    )
  );
}

/**
 * Shrink arrays at the given (optionally dotted) paths by the factor (0–1).
 * Preserves shape. Returns a new object, does not mutate.
 */
function trimArrays<T>(value: T, paths: string[], factor: number): T {
  if (Array.isArray(value)) {
    if (value.length <= 1) return value;
    const keep = Math.max(1, Math.floor(value.length * factor));
    return value.slice(0, keep) as T;
  }
  if (!isPlainObject(value)) return value;
  let current: Record<string, unknown> = value;
  let changed = false;
  for (const pathStr of paths) {
    const segments = pathStr.split('.');
    const next = updateAtPath(current, segments, (target) => {
      if (Array.isArray(target) && target.length > 1) {
        const keep = Math.max(1, Math.floor(target.length * factor));
        return target.slice(0, keep);
      }
      return target;
    });
    if (next !== current) {
      current = next;
      changed = true;
    }
  }
  return (changed ? current : value) as T;
}

/**
 * Shrink primitive-valued map objects at the given dotted paths by factor.
 */
function trimPrimitiveMaps<T>(value: T, paths: string[], factor: number): T {
  if (!isPlainObject(value)) return value;
  let current: Record<string, unknown> = value;
  let changed = false;
  for (const pathStr of paths) {
    const segments = pathStr.split('.');
    const next = updateAtPath(current, segments, (target) => {
      if (!isPlainObject(target)) return target;
      const keys = Object.keys(target);
      if (keys.length <= 1) return target;
      const keep = Math.max(1, Math.floor(keys.length * factor));
      return Object.fromEntries(keys.slice(0, keep).map((k) => [k, target[k]]));
    });
    if (next !== current) {
      current = next;
      changed = true;
    }
  }
  return (changed ? current : value) as T;
}

function updateAtPath(
  obj: Record<string, unknown>,
  segments: string[],
  updater: (target: unknown) => unknown,
): Record<string, unknown> {
  const [head, ...rest] = segments;
  if (!head || !Object.hasOwn(obj, head)) return obj;
  const existing = obj[head];
  if (rest.length === 0) {
    const updated = updater(existing);
    if (updated === existing) return obj;
    return { ...obj, [head]: updated };
  }
  if (!isPlainObject(existing)) return obj;
  const updatedChild = updateAtPath(existing, rest, updater);
  if (updatedChild === existing) return obj;
  return { ...obj, [head]: updatedChild };
}
