import { LoginError } from './errors';
import type { IdentityProvider, SessionInfo, SessionSync, TokenStore } from './types';

const REFRESH_MARGIN_MS = 60_000;
const LOCK_NAME = 'ib-login-refresh';

export class SessionCore {
  private readonly listeners = new Set<(session: SessionInfo) => void>();
  private lastIdentity: string | null = null;
  private refreshInFlight: Promise<void> | null = null;
  private unsubscribeSync: (() => void) | null = null;

  constructor(
    private readonly store: TokenStore,
    private readonly provider: IdentityProvider,
    private readonly sync: SessionSync,
    private readonly getKcUrl: () => string,
  ) {}

  private identity(session: SessionInfo): string | null {
    return session.logged ? session.frequentFlyer : null;
  }

  private emitIfChanged(session: SessionInfo): void {
    const identity = this.identity(session);
    if (identity === this.lastIdentity) return;
    this.lastIdentity = identity;
    for (const listener of this.listeners) {
      try {
        listener(session);
      } catch {
        console.error('[login-tool] onSessionChange: callback failed');
      }
    }
  }

  onSessionChange(callback: (session: SessionInfo) => void): () => void {
    if (typeof callback !== 'function') throw new LoginError('INVALID_ARGUMENT');
    if (this.listeners.size === 0) {
      const current = this.store.read();
      this.lastIdentity = current ? this.identity(this.provider.toSession(current)) : null;
      this.unsubscribeSync = this.sync.subscribe(() => {
        void this.handleSync();
      });
    }
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
      if (this.listeners.size === 0) {
        this.unsubscribeSync?.();
        this.unsubscribeSync = null;
      }
    };
  }

  private async handleSync(): Promise<void> {
    try {
      const tokens = this.store.read();
      if (!tokens) {
        this.emitIfChanged({ logged: false });
        return;
      }
      if (!tokens.accessToken) await this.refreshSession();
      const current = this.store.read();
      if (current) this.emitIfChanged(this.provider.toSession(current));
    } catch (error) {
      if (error instanceof LoginError && error.code === 'INVALID_CONFIG') {
        console.error('[login-tool] onSessionChange: invalid KC configuration');
      }
    }
  }

  isUserLogged(): Promise<boolean> {
    return Promise.resolve(this.store.read() !== null);
  }

  async getSessionInfo(): Promise<SessionInfo> {
    let tokens = this.store.read();
    if (!tokens) {
      this.emitIfChanged({ logged: false });
      return { logged: false };
    }
    if (!tokens.accessToken) {
      try {
        await this.refreshSession();
      } catch (error) {
        if (error instanceof LoginError && error.code === 'INVALID_CONFIG') throw error;
        return { logged: false };
      }
      tokens = this.store.read();
    }
    const session = tokens ? this.provider.toSession(tokens) : ({ logged: false } as const);
    if (!session.logged) this.emitIfChanged(session);
    return session;
  }

  sessionNeedsRefresh(): Promise<boolean> {
    const tokens = this.store.read();
    return Promise.resolve(
      !!tokens &&
        (!tokens.accessToken ||
          !tokens.accessExpiresAt ||
          tokens.accessExpiresAt - Date.now() <= REFRESH_MARGIN_MS),
    );
  }

  async refreshSessionIfNeeded(): Promise<void> {
    if (await this.sessionNeedsRefresh()) await this.refreshSession();
    else if (!this.store.read()) this.emitIfChanged({ logged: false });
  }

  async refreshSession(): Promise<void> {
    if (this.refreshInFlight) return this.refreshInFlight;
    const initial = this.store.read();
    if (!initial) {
      this.emitIfChanged({ logged: false });
      throw new LoginError('NO_SESSION');
    }
    const kcUrl = this.getKcUrl();
    const run = async (): Promise<void> => {
      const current = this.store.read();
      if (!current) {
        this.emitIfChanged({ logged: false });
        throw new LoginError('NO_SESSION');
      }
      if (current.refreshToken !== initial.refreshToken) return;
      try {
        const renewed = await this.provider.refresh(current, kcUrl);
        this.store.write(renewed);
      } catch {
        this.store.clear();
        this.emitIfChanged({ logged: false });
        throw new LoginError('REFRESH_FAILED');
      }
    };
    const locks = (navigator as { locks?: LockManager }).locks;
    const pending = (async (): Promise<void> => {
      if (locks) await locks.request(LOCK_NAME, () => run());
      else await run();
    })();
    this.refreshInFlight = pending.finally(() => {
      this.refreshInFlight = null;
    });
    return this.refreshInFlight;
  }

  async getSessionHeaders(options?: { salesforce?: boolean }): Promise<Record<string, string>> {
    let tokens = this.store.read();
    if (!tokens) {
      this.emitIfChanged({ logged: false });
      return {};
    }
    if (!tokens.accessToken) {
      try {
        await this.refreshSession();
      } catch (error) {
        if (error instanceof LoginError && error.code === 'INVALID_CONFIG') throw error;
        return {};
      }
      tokens = this.store.read();
    }
    if (!tokens?.accessToken) return {};
    return {
      Authorization: `Bearer ${tokens.accessToken}`,
      ...(options?.salesforce === true && tokens.salesforceToken
        ? { 'X-Salesforce-Token': tokens.salesforceToken }
        : {}),
    };
  }
}
