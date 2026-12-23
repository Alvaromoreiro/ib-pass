import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionCore } from '../src/core/session';
import { LoginError } from '../src/core/errors';
import type {
  IdentityProvider,
  SessionInfo,
  SessionSync,
  StoredTokens,
  TokenStore,
} from '../src/core/types';

const token = (refreshToken = 'refresh'): StoredTokens => ({
  refreshToken,
  refreshExpiresAt: Date.now() + 3600_000,
  accessToken: 'access',
  accessExpiresAt: Date.now() + 120_000,
  salesforceToken: 'sf',
});

function fixture(initial: StoredTokens | null = token()) {
  let stored = initial;
  let signal: (() => void) | undefined;
  const store: TokenStore = {
    read: () => stored,
    write: (value) => {
      stored = value;
    },
    clear: () => {
      stored = null;
    },
  };
  const refreshMock = vi.fn(() => Promise.resolve(token('renewed')));
  const provider: IdentityProvider = {
    refresh: refreshMock,
    toSession: (value): SessionInfo =>
      value.accessToken
        ? {
            logged: true,
            frequentFlyer: value.refreshToken,
            tierLevel: null,
            expiresAt: new Date(value.accessExpiresAt ?? 0),
          }
        : { logged: false },
  };
  const sync: SessionSync = {
    subscribe: (listener) => {
      signal = listener;
      return () => {
        signal = undefined;
      };
    },
  };
  const core = new SessionCore(store, provider, sync, () => 'https://kc.example');
  return {
    core,
    store,
    provider,
    refreshMock,
    broadcast: () => {
      signal?.();
    },
  };
}

describe('session core', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('distinguishes no session from a renewable session without access token', async () => {
    const empty = fixture(null);
    expect(await empty.core.isUserLogged()).toBe(false);
    expect(await empty.core.getSessionInfo()).toEqual({ logged: false });
    expect(await empty.core.getSessionHeaders()).toEqual({});
    const renewable = fixture({ refreshToken: 'r', refreshExpiresAt: Date.now() + 10_000 });
    expect(await renewable.core.isUserLogged()).toBe(true);
    expect(await renewable.core.sessionNeedsRefresh()).toBe(true);
    expect((await renewable.core.getSessionInfo()).logged).toBe(true);
    expect(renewable.refreshMock).toHaveBeenCalledOnce();
  });

  it('returns only requested headers and refreshes before headers when access is missing', async () => {
    const { core, store } = fixture();
    expect(await core.getSessionHeaders()).toEqual({ Authorization: 'Bearer access' });
    expect(await core.getSessionHeaders({ salesforce: true })).toEqual({
      Authorization: 'Bearer access',
      'X-Salesforce-Token': 'sf',
    });
    store.write({ refreshToken: 'r', refreshExpiresAt: Date.now() + 10_000 });
    expect(await core.getSessionHeaders()).toEqual({ Authorization: 'Bearer access' });
  });

  it('refreshes near expiry and avoids a second refresh after token rotation', async () => {
    const { core, store, refreshMock } = fixture({
      ...token(),
      accessExpiresAt: Date.now() + 20_000,
    });
    await core.refreshSessionIfNeeded();
    expect(refreshMock).toHaveBeenCalledOnce();
    expect(store.read()?.refreshToken).toBe('renewed');
    await core.refreshSessionIfNeeded();
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it('clears a failed refresh, reports the error, and isolates listener failures', async () => {
    const { core, store, refreshMock } = fixture();
    refreshMock.mockRejectedValueOnce(new Error('KC unavailable'));
    const received = vi.fn();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {
      /* expected */
    });
    core.onSessionChange(() => {
      throw new Error('consumer');
    });
    core.onSessionChange(received);
    await expect(core.refreshSession()).rejects.toMatchObject({ code: 'REFRESH_FAILED' });
    expect(store.read()).toBeNull();
    expect(received).toHaveBeenCalledWith({ logged: false });
    expect(consoleError).toHaveBeenCalledOnce();
  });

  it('emits only real identity changes after WCS signals, and unsubscribes', async () => {
    const { core, store, broadcast } = fixture(null);
    const received = vi.fn();
    const unsubscribe = core.onSessionChange(received);
    store.write(token('member'));
    broadcast();
    await vi.waitFor(() => {
      expect(received).toHaveBeenCalledTimes(1);
    });
    broadcast();
    await Promise.resolve();
    expect(received).toHaveBeenCalledTimes(1);
    store.clear();
    broadcast();
    await vi.waitFor(() => {
      expect(received).toHaveBeenCalledTimes(2);
    });
    unsubscribe();
    store.write(token('other'));
    broadcast();
    expect(received).toHaveBeenCalledTimes(2);
  });

  it('preserves cookies when the KC URL is invalid', async () => {
    const stored = token();
    const fixtureWithBadConfig = fixture(stored);
    const core = new SessionCore(
      fixtureWithBadConfig.store,
      fixtureWithBadConfig.provider,
      { subscribe: () => () => {} },
      () => {
        throw new LoginError('INVALID_CONFIG');
      },
    );
    await expect(core.refreshSession()).rejects.toMatchObject({ code: 'INVALID_CONFIG' });
    expect(fixtureWithBadConfig.store.read()).toEqual(stored);
  });

  it('handles a missing session during forced refresh and on recovery checks', async () => {
    const { core, store } = fixture(null);
    await expect(core.refreshSession()).rejects.toMatchObject({ code: 'NO_SESSION' });
    await core.refreshSessionIfNeeded();
    expect(await core.sessionNeedsRefresh()).toBe(false);
    store.write({ refreshToken: 'r', refreshExpiresAt: Date.now() + 10_000 });
    expect(await core.sessionNeedsRefresh()).toBe(true);
  });

  it('keeps invalid configuration distinct from a failed refresh during reads', async () => {
    const current = fixture({ refreshToken: 'r', refreshExpiresAt: Date.now() + 10_000 });
    const core = new SessionCore(
      current.store,
      current.provider,
      { subscribe: () => () => {} },
      () => {
        throw new LoginError('INVALID_CONFIG');
      },
    );
    await expect(core.getSessionInfo()).rejects.toMatchObject({ code: 'INVALID_CONFIG' });
    await expect(core.getSessionHeaders()).rejects.toMatchObject({ code: 'INVALID_CONFIG' });
    expect(current.store.read()).not.toBeNull();
  });

  it('returns anonymous results when missing-access refresh fails', async () => {
    const current = fixture({ refreshToken: 'r', refreshExpiresAt: Date.now() + 10_000 });
    current.refreshMock.mockRejectedValue(new Error('KC unavailable'));
    expect(await current.core.getSessionInfo()).toEqual({ logged: false });
    current.store.write({ refreshToken: 'r', refreshExpiresAt: Date.now() + 10_000 });
    expect(await current.core.getSessionHeaders()).toEqual({});
  });

  it('uses a browser lock and skips a refresh after another copy rotated the token', async () => {
    const { core, store, refreshMock } = fixture();
    const originalLocks = navigator.locks;
    const request = vi.fn((_name: string, callback: () => Promise<void>) => {
      store.write(token('other-copy'));
      return callback();
    });
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    try {
      await core.refreshSession();
      expect(request).toHaveBeenCalledOnce();
      expect(refreshMock).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(navigator, 'locks', { configurable: true, value: originalLocks });
    }
  });

  it('shares an in-flight refresh between callers', async () => {
    const { core, refreshMock } = fixture();
    let finish!: (value: StoredTokens) => void;
    refreshMock.mockImplementationOnce(
      () =>
        new Promise<StoredTokens>((resolve) => {
          finish = resolve;
        }),
    );
    const first = core.refreshSession();
    const second = core.refreshSession();
    await vi.waitFor(() => {
      expect(refreshMock).toHaveBeenCalledOnce();
    });
    finish(token('new'));
    await Promise.all([first, second]);
    expect(refreshMock).toHaveBeenCalledOnce();
  });

  it('refreshes a WCS login signal that arrives without an access cookie', async () => {
    const { core, store, broadcast } = fixture(null);
    const received = vi.fn();
    core.onSessionChange(received);
    store.write({ refreshToken: 'r', refreshExpiresAt: Date.now() + 10_000 });
    broadcast();
    await vi.waitFor(() => {
      expect(received).toHaveBeenCalledOnce();
    });
    expect(received.mock.calls[0]?.[0]).toMatchObject({ logged: true });
  });
});
