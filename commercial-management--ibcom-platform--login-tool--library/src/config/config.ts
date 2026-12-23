import { LoginError } from '../core/errors';
import { warnOnce } from '../utils/warn';

let configuredUrl: string | undefined;

function validUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))
    );
  } catch {
    return false;
  }
}

/** Configure the Keycloak base URL; without one, window.env.auth is used.
 * @throws {LoginError} INVALID_ARGUMENT for invalid config or kcUrl.
 */
export function configure(config?: { kcUrl?: string }): void {
  if (config === undefined) {
    configuredUrl = undefined;
    return;
  }
  const received: unknown = config;
  if (received === null || typeof received !== 'object' || Array.isArray(received)) {
    throw new LoginError('INVALID_ARGUMENT');
  }
  if (config.kcUrl !== undefined && !validUrl(config.kcUrl)) {
    throw new LoginError('INVALID_ARGUMENT');
  }
  for (const key of Object.keys(config)) {
    if (key !== 'kcUrl') warnOnce('configure', 'unknown option');
  }
  configuredUrl = config.kcUrl;
}

export function getKcUrl(): string {
  const env = (window as Window & { env?: { auth?: unknown } }).env;
  const value = configuredUrl ?? env?.auth;
  if (!validUrl(value)) throw new LoginError('INVALID_CONFIG');
  return value;
}
