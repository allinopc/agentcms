import { describe, it, expect } from 'vitest';
import type { DestinationStream } from 'pino';
import {
  createLogger,
  generateRequestId,
  childLoggerForRequest,
} from './logger.js';

/** Captures newline-delimited JSON log lines into an array. */
function captureStream(): {
  stream: DestinationStream;
  lines: () => unknown[];
} {
  const raw: string[] = [];
  const stream: DestinationStream = {
    write(chunk: string) {
      raw.push(chunk);
    },
  };
  return {
    stream,
    lines: () =>
      raw
        .join('')
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => JSON.parse(line) as unknown),
  };
}

describe('createLogger', () => {
  it('emits base fields service, environment, and level', () => {
    const { stream, lines } = captureStream();
    const logger = createLogger({
      environment: 'development',
      level: 'info',
      destination: stream,
    });

    logger.info('hello');

    const entries = lines() as Array<Record<string, unknown>>;
    expect(entries).toHaveLength(1);
    const entry = entries[0]!;
    expect(entry.service).toBe('agentcms-server');
    expect(entry.environment).toBe('development');
    // Pino encodes level numerically; 30 === info.
    expect(entry.level).toBe(30);
    expect(entry.msg).toBe('hello');
    expect(typeof entry.time).toBe('string');
  });

  it('respects the configured log level', () => {
    const { stream, lines } = captureStream();
    const logger = createLogger({
      environment: 'production',
      level: 'warn',
      destination: stream,
    });

    logger.info('suppressed');
    logger.warn('surfaced');

    const entries = lines() as Array<Record<string, unknown>>;
    expect(entries).toHaveLength(1);
    expect(entries[0]!.msg).toBe('surfaced');
  });

  it('never includes a password field on the base logger', () => {
    const { stream, lines } = captureStream();
    const logger = createLogger({
      environment: 'development',
      level: 'info',
      destination: stream,
    });
    logger.info('login attempt');
    const entry = (lines() as Array<Record<string, unknown>>)[0]!;
    expect(entry).not.toHaveProperty('password');
  });
});

describe('request correlation', () => {
  it('generates unique request ids', () => {
    const a = generateRequestId();
    const b = generateRequestId();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('binds requestId on a child logger', () => {
    const { stream, lines } = captureStream();
    const logger = createLogger({
      environment: 'development',
      level: 'info',
      destination: stream,
    });
    const requestId = generateRequestId();
    const child = childLoggerForRequest(logger, requestId);

    child.info('handled request');

    const entry = (lines() as Array<Record<string, unknown>>)[0]!;
    expect(entry.requestId).toBe(requestId);
    expect(entry.service).toBe('agentcms-server');
  });
});
