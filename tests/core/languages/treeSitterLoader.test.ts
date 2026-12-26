import { describe, it, expect, vi, afterEach } from 'vitest';
import { Parser } from 'web-tree-sitter';
import {
  __resetLoaderForTests,
  getParserFor,
  loadLanguage,
  parseWithTreeSitter,
} from '../../../src/core/languages/treeSitterLoader.js';

afterEach(() => {
  vi.restoreAllMocks();
  __resetLoaderForTests();
});

describe('treeSitterLoader', () => {
  it('surfaces missing grammar filename and build hint before searched paths', async () => {
    const missing = 'tree-sitter-does-not-exist-test.wasm';
    await expect(loadLanguage(missing)).rejects.toThrow(
      new RegExp(`Could not locate ${missing}\\. Run \`npm run build\``),
    );

    const res = await parseWithTreeSitter({
      label: 'missing',
      wasmFilename: missing,
      maxFileSize: 1024,
      content: 'x = 1',
      extract: () => ({
        imports: [],
        exports: [],
        callSites: [],
        cyclomaticComplexity: 1,
        functions: [],
      }),
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toContain(missing);
    expect(res.reason).toContain('Run `npm run build`');
  });

  it('evicts rejected loadLanguage / getParserFor promises so subsequent loads recover', async () => {
    const missing = 'tree-sitter-does-not-exist-test.wasm';
    await expect(getParserFor(missing)).rejects.toThrow(/Could not locate/);
    // Second call must reject with a fresh attempt (not the exact same cached promise object).
    const first = getParserFor(missing);
    await first.catch(() => undefined);
    const second = getParserFor(missing);
    await second.catch(() => undefined);
    expect(second).not.toBe(first);

    // And a real grammar still loads cleanly right afterward.
    const parser = await getParserFor('tree-sitter-python.wasm');
    expect(parser).toBeDefined();
    expect(parser.language).not.toBeNull();
  });

  it('deletes cached Parser instances when __resetLoaderForTests() runs', async () => {
    const parser = await getParserFor('tree-sitter-python.wasm');
    const deleteSpy = vi.spyOn(parser, 'delete');
    const sameParser = await getParserFor('tree-sitter-python.wasm');
    expect(sameParser).toBe(parser);

    __resetLoaderForTests();
    expect(deleteSpy).toHaveBeenCalledTimes(1);
  });

  it('calls tree.delete() on both successful extraction and extractor throw', async () => {
    const parser = await getParserFor('tree-sitter-python.wasm');
    const successDelete = vi.fn();
    const throwDelete = vi.fn();

    const parseSpy = vi.spyOn(parser, 'parse');
    parseSpy.mockReturnValueOnce({
      rootNode: { type: 'module' },
      delete: successDelete,
    } as unknown as ReturnType<Parser['parse']>);

    const okRes = await parseWithTreeSitter({
      label: 'python',
      wasmFilename: 'tree-sitter-python.wasm',
      maxFileSize: 1024,
      content: 'x = 1\n',
      extract: () => ({
        imports: [],
        exports: [],
        callSites: [],
        cyclomaticComplexity: 1,
        functions: [],
      }),
    });
    expect(okRes.ok).toBe(true);
    expect(successDelete).toHaveBeenCalledTimes(1);

    parseSpy.mockReturnValueOnce({
      rootNode: { type: 'module' },
      delete: throwDelete,
    } as unknown as ReturnType<Parser['parse']>);

    const errRes = await parseWithTreeSitter({
      label: 'python',
      wasmFilename: 'tree-sitter-python.wasm',
      maxFileSize: 1024,
      content: 'x = 1\n',
      extract: () => {
        throw new Error('boom in extractor');
      },
    });
    expect(errRes.ok).toBe(false);
    expect(errRes.reason).toContain('boom in extractor');
    expect(throwDelete).toHaveBeenCalledTimes(1);
  });

  it('enforces maxFileSize using UTF-8 byte length before invoking parser', async () => {
    const parser = await getParserFor('tree-sitter-python.wasm');
    const parseSpy = vi.spyOn(parser, 'parse');

    // 600 chars of 'é' = 1200 UTF-8 bytes > 1024 byte limit.
    const multiByte = 'é'.repeat(600);
    const res = await parseWithTreeSitter({
      label: 'python',
      wasmFilename: 'tree-sitter-python.wasm',
      maxFileSize: 1024,
      content: multiByte,
      extract: () => ({
        imports: [],
        exports: [],
        callSites: [],
        cyclomaticComplexity: 1,
        functions: [],
      }),
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('exceeds maxFileSize');
    expect(res.reason).toContain('1200');
    expect(parseSpy).not.toHaveBeenCalled();
  });
});
