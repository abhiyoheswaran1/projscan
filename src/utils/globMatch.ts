/**
 * Linear/polynomial-time path glob matcher with zero regex backtracking.
 *
 * Supports:
 * - `*`  : zero or more non-`/` characters within a path segment
 * - `?`  : any single non-`/` character within a path segment
 * - `**` : zero or more path segments (so `**\/foo.ts` matches both root `foo.ts` and `a/b/foo.ts`)
 */
export function matchGlobPath(filePath: string, pattern: string): boolean {
  const file = normalizeGlobPath(filePath);
  const pat = normalizeGlobPath(pattern);
  if (file === pat) return true;
  if (!pat.includes('*') && !pat.includes('?')) return false;

  const patSegments = pat.split('/');
  if (patSegments.some((segment) => segment !== '**' && segment.includes('**'))) {
    return matchCharLevelDp(file, pat);
  }
  return matchSegmentLevelDp(file.split('/'), collapseDoubleStars(patSegments));
}

function normalizeGlobPath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^\.\//, '');
}

function collapseDoubleStars(segments: string[]): string[] {
  const out: string[] = [];
  for (const segment of segments) {
    if (segment === '**' && out[out.length - 1] === '**') continue;
    out.push(segment);
  }
  return out;
}

function matchSegmentLevelDp(fileSegs: string[], patSegs: string[]): boolean {
  const m = patSegs.length;
  let prev = new Array<boolean>(m + 1).fill(false);
  prev[0] = true;
  for (let j = 1; j <= m; j += 1) {
    if (patSegs[j - 1] === '**') prev[j] = prev[j - 1];
  }

  for (let i = 1; i <= fileSegs.length; i += 1) {
    const curr = new Array<boolean>(m + 1).fill(false);
    const seg = fileSegs[i - 1];
    for (let j = 1; j <= m; j += 1) {
      const patSeg = patSegs[j - 1];
      if (patSeg === '**') {
        curr[j] = curr[j - 1] || prev[j];
      } else if (prev[j - 1] && matchSegment(seg, patSeg)) {
        curr[j] = true;
      }
    }
    prev = curr;
  }
  return prev[m];
}

function matchSegment(text: string, pattern: string): boolean {
  if (pattern === '*') return true;
  if (!pattern.includes('*') && !pattern.includes('?')) return text === pattern;

  let ti = 0;
  let pi = 0;
  let starPi = -1;
  let starTi = 0;

  while (ti < text.length) {
    if (pi < pattern.length && (pattern[pi] === '?' || pattern[pi] === text[ti])) {
      ti += 1;
      pi += 1;
    } else if (pi < pattern.length && pattern[pi] === '*') {
      starPi = pi;
      starTi = ti;
      pi += 1;
    } else if (starPi !== -1) {
      pi = starPi + 1;
      starTi += 1;
      ti = starTi;
    } else {
      return false;
    }
  }
  while (pi < pattern.length && pattern[pi] === '*') pi += 1;
  return pi === pattern.length;
}

type CharToken =
  | { kind: 'globstarDir' }
  | { kind: 'globstar' }
  | { kind: 'star' }
  | { kind: 'qmark' }
  | { kind: 'lit'; char: string };

function tokenizePattern(pattern: string): CharToken[] {
  const tokens: CharToken[] = [];
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        const atDirBoundary = i === 0 || pattern[i - 1] === '/';
        while (pattern[i + 1] === '*') i += 1;
        if (atDirBoundary && pattern[i + 1] === '/') {
          i += 1;
          if (tokens[tokens.length - 1]?.kind !== 'globstarDir') {
            tokens.push({ kind: 'globstarDir' });
          }
        } else if (tokens[tokens.length - 1]?.kind !== 'globstar') {
          tokens.push({ kind: 'globstar' });
        }
      } else if (
        tokens[tokens.length - 1]?.kind !== 'star' &&
        tokens[tokens.length - 1]?.kind !== 'globstar'
      ) {
        tokens.push({ kind: 'star' });
      }
    } else if (ch === '?') {
      tokens.push({ kind: 'qmark' });
    } else {
      tokens.push({ kind: 'lit', char: ch });
    }
  }
  return tokens;
}

function matchCharLevelDp(text: string, pattern: string): boolean {
  let basePattern = pattern;
  let hasTrailingGlobstarDir = false;
  while (basePattern.endsWith('/**')) {
    hasTrailingGlobstarDir = true;
    basePattern = basePattern.slice(0, -3);
  }
  const tokens = tokenizePattern(basePattern);
  const m = tokens.length;
  const seenPrefixMatch = new Array<boolean>(m + 1).fill(false);
  let prev = new Array<boolean>(m + 1).fill(false);
  prev[0] = true;
  for (let j = 1; j <= m; j += 1) {
    const tok = tokens[j - 1];
    if (tok.kind === 'globstarDir' || tok.kind === 'globstar' || tok.kind === 'star') {
      prev[j] = prev[j - 1];
    }
    if (tok.kind === 'globstarDir' && prev[j - 1]) {
      seenPrefixMatch[j] = true;
    }
  }
  if (hasTrailingGlobstarDir && prev[m] && (text.length === 0 || text[0] === '/')) {
    return true;
  }

  for (let i = 1; i <= text.length; i += 1) {
    const curr = new Array<boolean>(m + 1).fill(false);
    const ch = text[i - 1];
    for (let j = 1; j <= m; j += 1) {
      const tok = tokens[j - 1];
      if (tok.kind === 'globstarDir') {
        curr[j] = curr[j - 1] || (ch === '/' && seenPrefixMatch[j]);
        if (curr[j - 1]) seenPrefixMatch[j] = true;
      } else if (tok.kind === 'globstar') {
        curr[j] = curr[j - 1] || prev[j];
      } else if (tok.kind === 'star') {
        curr[j] = curr[j - 1] || (ch !== '/' && prev[j]);
      } else if (tok.kind === 'qmark') {
        curr[j] = ch !== '/' && prev[j - 1];
      } else {
        curr[j] = ch === tok.char && prev[j - 1];
      }
    }
    if (hasTrailingGlobstarDir && curr[m] && (i === text.length || text[i] === '/')) {
      return true;
    }
    prev = curr;
  }
  return prev[m];
}
