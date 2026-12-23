import { configure as configureKc, session } from '../composition';
import { LoginError } from '../core/errors';
import type { LoginLayout, SessionInfo } from '../core/types';
import { warnOnce } from '../utils/warn';

export const configure = configureKc;

/** Whether a renewable Iberia Club session exists. */
export function isUserLogged(): Promise<boolean> {
  return session.isUserLogged();
}
/** Read the current member session, refreshing a missing access token if needed. */
export function getSessionInfo(): Promise<SessionInfo> {
  return session.getSessionInfo();
}
/** Whether the access token is missing or close to expiry. */
export function sessionNeedsRefresh(): Promise<boolean> {
  return session.sessionNeedsRefresh();
}
/** Force a coordinated token refresh. */
export function refreshSession(): Promise<void> {
  return session.refreshSession();
}
/** Refresh only when the current session needs it. */
export function refreshSessionIfNeeded(): Promise<void> {
  return session.refreshSessionIfNeeded();
}
/** Subscribe to session changes. Returns an unsubscribe function.
 * @throws {LoginError} INVALID_ARGUMENT when callback is not a function.
 */
export function onSessionChange(callback: (session: SessionInfo) => void): () => void {
  return session.onSessionChange(callback);
}

/** Build headers for one authenticated request without exposing cookie names. */
export function getSessionHeaders(options?: {
  salesforce?: boolean;
}): Promise<Record<string, string>> {
  const received: unknown = options;
  if (
    received !== undefined &&
    (received === null || typeof received !== 'object' || Array.isArray(received))
  ) {
    warnOnce('getSessionHeaders', 'invalid options');
    return session.getSessionHeaders();
  }
  if (
    received &&
    typeof received === 'object' &&
    'salesforce' in received &&
    received.salesforce !== undefined &&
    typeof received.salesforce !== 'boolean'
  ) {
    warnOnce('getSessionHeaders', 'invalid salesforce option');
    return session.getSessionHeaders();
  }
  if (received && typeof received === 'object') {
    for (const key of Object.keys(received)) {
      if (key !== 'salesforce') warnOnce('getSessionHeaders', 'unknown option');
    }
  }
  return session.getSessionHeaders(options);
}

function normalizedOptions(value: unknown, functionName: string): Record<string, unknown> {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    warnOnce(functionName, 'invalid options');
    return {};
  }
  return value as Record<string, unknown>;
}

function entryUrl(step: 'initLogin' | 'initRegister', value: unknown): string {
  if (typeof window === 'undefined') throw new LoginError('INVALID_CONFIG');
  const options = normalizedOptions(value, step);
  for (const key of Object.keys(options)) {
    if (key !== 'returnUrl' && !(step === 'initLogin' && key === 'layout')) {
      warnOnce(step, 'unknown option');
    }
  }
  const url = new URL('/integration/ibclub/login/', window.location.origin);
  url.searchParams.set('step', step);
  if (options.returnUrl !== undefined) {
    try {
      if (typeof options.returnUrl !== 'string') throw new Error();
      const returnUrl = new URL(options.returnUrl, window.location.origin);
      if (
        returnUrl.origin !== window.location.origin ||
        !['http:', 'https:'].includes(returnUrl.protocol)
      )
        throw new Error();
      url.searchParams.set('referralURL', returnUrl.href);
    } catch {
      warnOnce(step, 'invalid returnUrl');
    }
  }
  if (step === 'initLogin' && options.layout !== undefined) {
    if (options.layout === 'header' || options.layout === 'bki' || options.layout === 'mmb') {
      url.searchParams.set('layout', options.layout);
    } else warnOnce('initLogin', 'invalid layout');
  }
  // TODO(WCS): referralURL and flowId require the agreed WCS contract before end-to-end use.
  return url.href;
}

/** Build the same-origin WCS login entry URL; WCS owns PKCE and navigation. */
export function getLoginURL(options?: {
  returnUrl?: string;
  layout?: LoginLayout;
}): Promise<string> {
  return Promise.resolve(entryUrl('initLogin', options));
}

/** Build the same-origin WCS registration entry URL. */
export function getRegisterURL(options?: { returnUrl?: string }): Promise<string> {
  return Promise.resolve(entryUrl('initRegister', options));
}
