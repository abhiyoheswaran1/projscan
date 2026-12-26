import { describe, it, expect } from 'vitest';
import { applyBudget, estimateTokens } from '../../src/mcp/tokenBudget.js';

describe('estimateTokens', () => {
  it('approximates ~4 chars per token', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('x'.repeat(400))).toBe(100);
  });
});

describe('applyBudget', () => {
  it('passes through when no maxTokens is set', () => {
    const value = { entries: new Array(100).fill({ x: 1 }) };
    const r = applyBudget(value);
    expect(r.truncated).toBe(false);
    expect((r.value as { entries: unknown[] }).entries).toHaveLength(100);
  });

  it('truncates array fields when over budget', () => {
    const value = {
      entries: new Array(100).fill(0).map((_, i) => ({ id: i, blob: 'x'.repeat(50) })),
    };
    const r = applyBudget(value, { maxTokens: 100 });
    expect(r.truncated).toBe(true);
    expect((r.value as { entries: unknown[] }).entries.length).toBeLessThan(100);
    expect(r.estimatedTokens).toBeLessThanOrEqual(200);
  });

  it('preserves non-array scalars', () => {
    const value = {
      summary: 'hello world',
      entries: new Array(200).fill({ x: 'x'.repeat(20) }),
    };
    const r = applyBudget(value, { maxTokens: 50 });
    expect((r.value as { summary: string }).summary).toBe('hello world');
    expect((r.value as { entries: unknown[] }).entries.length).toBeLessThan(200);
  });

  it('passes through small payloads', () => {
    const value = { entries: [{ a: 1 }, { a: 2 }] };
    const r = applyBudget(value, { maxTokens: 10_000 });
    expect(r.truncated).toBe(false);
    expect((r.value as { entries: unknown[] }).entries).toHaveLength(2);
  });

  it('trims top-level arrays when over budget', () => {
    const value = Array.from({ length: 40 }, (_, i) => ({ id: i, blob: 'x'.repeat(20) }));
    const r = applyBudget(value, { maxTokens: 20 });
    expect(r.truncated).toBe(true);
    expect(Array.isArray(r.value)).toBe(true);
    expect(r.value.length).toBeLessThan(40);
    expect(r.value.length).toBeGreaterThanOrEqual(1);
  });

  it('terminates cleanly when a single element still exceeds maxTokens', () => {
    const value = { entries: [{ blob: 'x'.repeat(2000) }] };
    const r = applyBudget(value, { maxTokens: 20 });
    expect(r.truncated).toBe(true);
    expect(r.value.entries).toHaveLength(1);
    expect(r.estimatedTokens).toBeGreaterThan(20);
  });

  it('trims nested arrays and large flat primitive maps when over budget', () => {
    const deps: Record<string, string> = {};
    const pkgs: Array<{ name: string; version: string; license: string }> = [];
    for (let i = 0; i < 60; i++) {
      deps[`pkg-${i}`] = '^1.0.0';
      pkgs.push({ name: `pkg-${i}`, version: '^1.0.0', license: 'MIT' });
    }
    const value = {
      available: true,
      dependencies: deps,
      licenses: {
        packages: pkgs,
        byLicense: { MIT: 60 },
      },
    };
    const r = applyBudget(value, { maxTokens: 120 });
    expect(r.truncated).toBe(true);
    expect(r.value.licenses.packages.length).toBeLessThan(60);
    expect(Object.keys(r.value.dependencies).length).toBeLessThan(60);
    expect(r.estimatedTokens).toBeLessThanOrEqual(120);
  });
});
