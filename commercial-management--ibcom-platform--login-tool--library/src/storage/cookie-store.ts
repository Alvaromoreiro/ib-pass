import type { StoredTokens, TokenStore } from '../core/types';

const PREFIX = 'IBERIACOM_SSO_';
const NAMES = [
  'ACCESS',
  'ACCESS_TO',
  'REFRESH',
  'REFRESH_TO',
  'ACCESS_SALESFORCE',
  'ACCESS_TO_SALESFORCE',
] as const;

function readCookie(name: string): string | undefined {
  const entry = document.cookie.split('; ').find((part) => part.startsWith(`${PREFIX}${name}=`));
  if (!entry) return undefined;
  try {
    return decodeURIComponent(entry.slice(entry.indexOf('=') + 1));
  } catch {
    return undefined;
  }
}

function parseExpiry(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const match = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) return undefined;
  const [, day, month, year, hour, minute, second] = match;
  const timestamp = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );
  return Number.isFinite(timestamp) ? timestamp : undefined;
}

function formatExpiry(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (part: number): string => String(part).padStart(2, '0');
  return `${pad(date.getUTCDate())}/${pad(date.getUTCMonth() + 1)}/${String(date.getUTCFullYear())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

function writeCookie(name: string, value: string, expiresAt: number): void {
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${PREFIX}${name}=${encodeURIComponent(value)}; Path=/; Expires=${new Date(expiresAt).toUTCString()}; SameSite=Lax${secure}`;
}

export class CookieTokenStore implements TokenStore {
  read(): StoredTokens | null {
    const refreshToken = readCookie('REFRESH');
    const refreshExpiresAt = parseExpiry(readCookie('REFRESH_TO'));
    if (!refreshToken || !refreshExpiresAt || refreshExpiresAt <= Date.now()) return null;
    const accessExpiresAt = parseExpiry(readCookie('ACCESS_TO'));
    const accessToken =
      accessExpiresAt && accessExpiresAt > Date.now() ? readCookie('ACCESS') : undefined;
    const salesforceToken = readCookie('ACCESS_SALESFORCE');
    return {
      refreshToken,
      refreshExpiresAt,
      ...(accessToken && accessExpiresAt ? { accessToken, accessExpiresAt } : {}),
      ...(salesforceToken ? { salesforceToken } : {}),
    };
  }

  write(tokens: StoredTokens): void {
    if (tokens.accessToken && tokens.accessExpiresAt) {
      writeCookie('ACCESS', tokens.accessToken, tokens.accessExpiresAt);
      writeCookie('ACCESS_TO', formatExpiry(tokens.accessExpiresAt), tokens.accessExpiresAt);
    }
    writeCookie('REFRESH', tokens.refreshToken, tokens.refreshExpiresAt);
    writeCookie('REFRESH_TO', formatExpiry(tokens.refreshExpiresAt), tokens.refreshExpiresAt);
    if (tokens.salesforceToken) {
      writeCookie('ACCESS_SALESFORCE', tokens.salesforceToken, tokens.refreshExpiresAt);
      writeCookie(
        'ACCESS_TO_SALESFORCE',
        formatExpiry(tokens.refreshExpiresAt),
        tokens.refreshExpiresAt,
      );
    } else {
      for (const name of ['ACCESS_SALESFORCE', 'ACCESS_TO_SALESFORCE']) {
        document.cookie = `${PREFIX}${name}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
      }
    }
  }

  clear(): void {
    for (const name of NAMES) {
      document.cookie = `${PREFIX}${name}=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
    }
  }
}
