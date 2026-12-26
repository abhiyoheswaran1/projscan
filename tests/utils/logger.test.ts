import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLogLevel, logger, setLogLevel } from '../../src/utils/logger.js';
import { program, setupLogLevel } from '../../src/cli/_shared.js';

describe('logger', () => {
  const originalLevel = getLogLevel();

  beforeEach(() => {
    setLogLevel('debug');
  });

  afterEach(() => {
    setLogLevel(originalLevel);
    vi.restoreAllMocks();
  });

  it('writes debug messages to stderr and never to stdout', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    logger.debug('diagnostic detail', { step: 1 });

    expect(logSpy).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledOnce();
    expect(String(errorSpy.mock.calls[0]?.[0])).toContain('[debug] diagnostic detail');
    expect(errorSpy.mock.calls[0]?.[1]).toEqual({ step: 1 });
  });

  it('suppresses debug output when log level is info or quiet', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    setLogLevel('info');
    logger.debug('hidden at info');
    expect(errorSpy).not.toHaveBeenCalled();

    setLogLevel('quiet');
    logger.debug('hidden at quiet');
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('routes info, warn, and error to their respective streams', () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    logger.info('hello');
    logger.warn('careful');
    logger.error('failed');

    expect(logSpy).toHaveBeenCalledWith('hello');
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(errorSpy).toHaveBeenCalledOnce();
  });
});

describe('setupLogLevel', () => {
  const originalLevel = getLogLevel();
  const originalOpts = {
    verbose: program.getOptionValue('verbose'),
    quiet: program.getOptionValue('quiet'),
    format: program.getOptionValue('format'),
  };

  afterEach(() => {
    setLogLevel(originalLevel);
    program.setOptionValue('verbose', originalOpts.verbose);
    program.setOptionValue('quiet', originalOpts.quiet);
    program.setOptionValue('format', originalOpts.format);
  });

  it('enables debug for --verbose on console output', () => {
    program.setOptionValue('verbose', true);
    program.setOptionValue('quiet', false);
    program.setOptionValue('format', 'console');

    setupLogLevel();
    expect(getLogLevel()).toBe('debug');
  });

  it('gives --quiet precedence over --verbose', () => {
    program.setOptionValue('verbose', true);
    program.setOptionValue('quiet', true);
    program.setOptionValue('format', 'console');

    setupLogLevel();
    expect(getLogLevel()).toBe('quiet');
  });

  it('does not enable debug mode for machine-readable formats', () => {
    for (const format of ['json', 'sarif', 'markdown', 'html']) {
      setLogLevel('debug');
      program.setOptionValue('verbose', true);
      program.setOptionValue('quiet', false);
      program.setOptionValue('format', format);

      setupLogLevel();
      expect(getLogLevel()).toBe('info');
    }
  });

  it('resets log level to info when neither --verbose nor --quiet is set', () => {
    setLogLevel('quiet');
    program.setOptionValue('verbose', false);
    program.setOptionValue('quiet', false);
    program.setOptionValue('format', 'console');

    setupLogLevel();
    expect(getLogLevel()).toBe('info');
  });
});
