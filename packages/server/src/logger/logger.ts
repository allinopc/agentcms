/**
 * Structured logging built on Pino.
 *
 * Emits JSON logs carrying `service` and `environment` base fields so logs are
 * filterable once shipped to a log platform. A per-request child logger binds a
 * `requestId` for correlation. In development, logs are pretty-printed when
 * pino-pretty is available; production stays as raw JSON.
 */

import {
  pino,
  type DestinationStream,
  type Logger,
  type LoggerOptions,
} from 'pino';
import { randomUUID } from 'node:crypto';
import type { NodeEnv } from '../config/index.js';

export type { Logger };

const SERVICE_NAME = 'agentcms-server';

export interface CreateLoggerOptions {
  environment: NodeEnv;
  /** Log level override; defaults per environment. */
  level?: string;
  /** Disable pretty transport even in development (used by tests). */
  pretty?: boolean;
  /** Optional destination stream; bypasses transports (used by tests). */
  destination?: DestinationStream;
}

function defaultLevel(environment: NodeEnv): string {
  if (environment === 'test') return 'silent';
  if (environment === 'production') return 'info';
  return 'debug';
}

/** Creates the root application logger with shared base fields. */
export function createLogger(options: CreateLoggerOptions): Logger {
  const { environment } = options;
  const level = options.level ?? defaultLevel(environment);
  const usePretty = options.pretty ?? environment === 'development';

  const pinoOptions: LoggerOptions = {
    level,
    base: {
      service: SERVICE_NAME,
      environment,
    },
    // ISO-8601 timestamps (UTC) for consistency with the rest of the system.
    timestamp: pino.stdTimeFunctions.isoTime,
  };

  if (usePretty) {
    pinoOptions.transport = {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:standard' },
    };
  }

  // An explicit destination (e.g. a test buffer) takes precedence over
  // transports so callers can capture raw JSON output.
  if (options.destination !== undefined) {
    delete pinoOptions.transport;
    return pino(pinoOptions, options.destination);
  }

  return pino(pinoOptions);
}

/** Generates a new opaque request id for log correlation. */
export function generateRequestId(): string {
  return randomUUID();
}

/** Returns a child logger bound to a specific request id. */
export function childLoggerForRequest(
  logger: Logger,
  requestId: string,
): Logger {
  return logger.child({ requestId });
}
