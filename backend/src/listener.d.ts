import type { IncomingMessage, ServerResponse } from 'node:http';

export function createHkListener(options: {
  databaseUrl: string;
  origins: string[];
  poolSize?: number;
  trustProxyHops?: number;
  log?: { error: (message: string, details: { type?: string; code?: string }) => void };
}): {
  handle: (request: IncomingMessage, response: ServerResponse) => void;
  close: () => Promise<void>;
};
