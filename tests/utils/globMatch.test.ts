import { describe, it, expect } from 'vitest';
import { matchGlobPath } from '../../src/utils/globMatch.js';

describe('matchGlobPath', () => {
  it('matches exact paths, backslashes, and leading ./ prefixes', () => {
    expect(matchGlobPath('src/index.ts', 'src/index.ts')).toBe(true);
    expect(matchGlobPath('src\\index.ts', 'src/index.ts')).toBe(true);
    expect(matchGlobPath('./src/index.ts', 'src/index.ts')).toBe(true);
    expect(matchGlobPath('src/index.ts', './src\\index.ts')).toBe(true);
    expect(matchGlobPath('src/other.ts', 'src/index.ts')).toBe(false);
  });

  it('handles * and ? within single path segments', () => {
    expect(matchGlobPath('src/app.ts', 'src/*.ts')).toBe(true);
    expect(matchGlobPath('src/sub/app.ts', 'src/*.ts')).toBe(false);
    expect(matchGlobPath('src/a1.ts', 'src/a?.ts')).toBe(true);
    expect(matchGlobPath('src/a/.ts', 'src/a?.ts')).toBe(false);
    expect(matchGlobPath('src/a12.ts', 'src/a?.ts')).toBe(false);
  });

  it('handles **/ prefixes and middle **/ segments', () => {
    expect(matchGlobPath('foo.ts', '**/foo.ts')).toBe(true);
    expect(matchGlobPath('a/b/foo.ts', '**/foo.ts')).toBe(true);
    expect(matchGlobPath('a/bar.ts', '**/foo.ts')).toBe(false);
    expect(matchGlobPath('src/index.ts', 'src/**/index.ts')).toBe(true);
    expect(matchGlobPath('src/a/b/index.ts', 'src/**/index.ts')).toBe(true);
    expect(matchGlobPath('src/a/other.ts', 'src/**/index.ts')).toBe(false);
  });

  it('handles trailing /** consistently between segment-level and char-level DP', () => {
    // Segment-level DP
    expect(matchGlobPath('a/xb', 'a/*b/**')).toBe(true);
    expect(matchGlobPath('a/xb/c', 'a/*b/**')).toBe(true);
    expect(matchGlobPath('a/xbc', 'a/*b/**')).toBe(false);

    // Char-level DP (inline **)
    expect(matchGlobPath('a/xb', 'a/**b/**')).toBe(true);
    expect(matchGlobPath('a/xb/c', 'a/**b/**')).toBe(true);
    expect(matchGlobPath('a/x/b', 'a/**b/**')).toBe(true);
    expect(matchGlobPath('a/x/b/c', 'a/**b/**')).toBe(true);
    expect(matchGlobPath('a/xbc', 'a/**b/**')).toBe(false);
    expect(matchGlobPath('a/xb', 'a/**b/**/**')).toBe(true);

    // Inline ** combined with non-trailing /**/
    expect(matchGlobPath('a/b/c', 'a/**b/**/c')).toBe(true);
    expect(matchGlobPath('a/x/b/d/c', 'a/**b/**/c')).toBe(true);
    expect(matchGlobPath('a/x/bc/d', 'a/**b/**/c')).toBe(false);
  });

  it('handles adversarial patterns without catastrophic backtracking', () => {
    const start = performance.now();
    expect(matchGlobPath(`${'a/'.repeat(30)}b`, `${'**/'.repeat(20)}target.ts`)).toBe(false);
    expect(matchGlobPath(`${'a'.repeat(40)}c`, `${'*a'.repeat(25)}b`)).toBe(false);
    expect(matchGlobPath(`${'a'.repeat(40)}c`, `${'**a'.repeat(15)}b/**`)).toBe(false);
    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(50);
  });
});
