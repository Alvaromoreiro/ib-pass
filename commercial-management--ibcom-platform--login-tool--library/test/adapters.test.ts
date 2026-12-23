import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CookieTokenStore } from '../src/storage/cookie-store';
import { KeycloakProvider } from '../src/providers/keycloak/keycloak-provider';
import { WcsSessionSync } from '../src/sync/wcs-sync';
import type { StoredTokens } from '../src/core/types';

const jwt = (claims: object): string => `e.${btoa(JSON.stringify(claims))}.s`;
const tokens = (): StoredTokens => ({
  accessToken: jwt({ preferred_username: '12345', realm_access: { roles: ['ROLE_IBCARD_ORO'] } }),
  accessExpiresAt: Date.now() + 120_000,
  refreshToken: 'refresh-1',
  refreshExpiresAt: Date.now() + 3600_000,
  salesforceToken: 'sf-1',
});

beforeEach(() => {
  for (const name of [
    'ACCESS',
    'ACCESS_TO',
    'REFRESH',
    'REFRESH_TO',
    'ACCESS_SALESFORCE',
    'ACCESS_TO_SALESFORCE',
  ]) {
    document.cookie = `IBERIACOM_SSO_${name}=; Path=/; Max-Age=0`;
  }
  vi.restoreAllMocks();
});

describe('WCS cookie adapter', () => {
  it('round-trips the WCS date format and tokens', () => {
    const store = new CookieTokenStore();
    store.write(tokens());
    expect(store.read()).toMatchObject({ refreshToken: 'refresh-1', salesforceToken: 'sf-1' });
    expect(store.read()?.accessToken).toContain('.');
    store.clear();
    expect(store.read()).toBeNull();
  });

  it('keeps a renewable session when the access cookie expired', () => {
    const store = new CookieTokenStore();
    store.write({ ...tokens(), accessExpiresAt: Date.now() - 1000 });
    expect(store.read()?.refreshToken).toBe('refresh-1');
    expect(store.read()?.accessToken).toBeUndefined();
  });

  it('rejects expired or malformed WCS refresh cookies', () => {
    const store = new CookieTokenStore();
    store.write({ refreshToken: 'expired', refreshExpiresAt: Date.now() - 1000 });
    expect(store.read()).toBeNull();
    document.cookie = 'IBERIACOM_SSO_REFRESH=r; Path=/';
    document.cookie = 'IBERIACOM_SSO_REFRESH_TO=not-a-date; Path=/';
    expect(store.read()).toBeNull();
  });

  it('reads a refresh-only WCS cookie set without fabricating access headers', () => {
    const store = new CookieTokenStore();
    store.write({ refreshToken: 'r', refreshExpiresAt: Date.now() + 3600_000 });
    expect(store.read()).toMatchObject({ refreshToken: 'r' });
    expect(store.read()?.accessToken).toBeUndefined();
  });

  it('removes a stale Salesforce token when a refreshed session no longer has one', () => {
    const store = new CookieTokenStore();
    store.write(tokens());
    expect(store.read()?.salesforceToken).toBe('sf-1');
    const withoutSalesforce = tokens();
    delete withoutSalesforce.salesforceToken;
    store.write(withoutSalesforce);
    expect(store.read()?.salesforceToken).toBeUndefined();
  });
});

describe('Keycloak adapter', () => {
  it('maps member number and tier without exposing token claims', () => {
    const session = new KeycloakProvider().toSession(tokens());
    expect(session).toMatchObject({ logged: true, frequentFlyer: '12345', tierLevel: 'ORO' });
  });

  it('returns anonymous state for unusable claims and no tier for unknown roles', () => {
    const provider = new KeycloakProvider();
    expect(provider.toSession({ ...tokens(), accessToken: 'broken' })).toEqual({ logged: false });
    expect(provider.toSession({ ...tokens(), accessToken: jwt({ sub: 'other' }) })).toEqual({
      logged: false,
    });
    expect(
      provider.toSession({ ...tokens(), accessToken: jwt({ preferred_username: '42' }) }),
    ).toMatchObject({ logged: true, tierLevel: null });
  });

  it('refreshes with a form request and retains the Salesforce token', async () => {
    const fetchMock = vi.fn((input: URL, init: RequestInit) => {
      expect(input).toBeInstanceOf(URL);
      expect(init.method).toBe('POST');
      return Promise.resolve(
        new Response(
          JSON.stringify({
            access_token: jwt({ preferred_username: '12345' }),
            refresh_token: 'refresh-2',
            expires_in: 300,
            refresh_expires_in: 600,
            'x-salesforce-token': 'sf-2',
          }),
          { status: 200 },
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await new KeycloakProvider().refresh(tokens(), 'https://kc.example');
    expect(result.refreshToken).toBe('refresh-2');
    expect(result.salesforceToken).toBe('sf-2');
    const [url, options] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toContain('/auth/realms/commercial_platform/protocol/openid-connect/token');
    expect(options?.body).toBeInstanceOf(URLSearchParams);
    expect((options?.body as URLSearchParams).get('grant_type')).toBe('refresh_token');
  });

  it('rejects a failed token exchange', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}', { status: 401 }))),
    );
    await expect(
      new KeycloakProvider().refresh(tokens(), 'https://kc.example'),
    ).rejects.toMatchObject({ code: 'REFRESH_FAILED' });
  });

  it('rejects incomplete KC refresh responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))),
    );
    await expect(
      new KeycloakProvider().refresh(tokens(), 'https://kc.example'),
    ).rejects.toMatchObject({ code: 'REFRESH_FAILED' });
  });

  it('accepts a valid KC response without a Salesforce token', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              access_token: jwt({ preferred_username: '42' }),
              refresh_token: 'r2',
              expires_in: 60,
              refresh_expires_in: 300,
            }),
            { status: 200 },
          ),
        ),
      ),
    );
    const renewed = await new KeycloakProvider().refresh(tokens(), 'https://kc.example');
    expect(renewed.salesforceToken).toBeUndefined();
  });
});

describe('WCS synchronization', () => {
  it('reacts only to relevant channel messages and focus', () => {
    const instances: FakeChannel[] = [];
    class FakeChannel extends EventTarget {
      constructor(readonly name: string) {
        super();
        instances.push(this);
      }
      close = vi.fn();
      send(data: unknown): void {
        this.dispatchEvent(new MessageEvent('message', { data }));
      }
    }
    vi.stubGlobal('BroadcastChannel', FakeChannel);
    const listener = vi.fn();
    const unsubscribe = new WcsSessionSync().subscribe(listener);
    const channel = instances[0];
    expect(channel?.name).toBe('ib-idt-channel');
    channel?.send({ type: 'OTHER' });
    channel?.send({ type: 'IBPLUS_LOGIN' });
    window.dispatchEvent(new Event('focus'));
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    channel?.send({ type: 'LOGOUT' });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(channel?.close).toHaveBeenCalledOnce();
  });
});
