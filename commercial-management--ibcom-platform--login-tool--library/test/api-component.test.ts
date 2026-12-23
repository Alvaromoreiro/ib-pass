import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configure,
  getLoginURL,
  getRegisterURL,
  getSessionHeaders,
  getSessionInfo,
  isUserLogged,
  onSessionChange,
  refreshSession,
  refreshSessionIfNeeded,
  sessionNeedsRefresh,
} from '../src/index';
import { getKcUrl } from '../src/config/config';
import '../src/components/index';

beforeEach(() => {
  document.body.innerHTML = '';
  configure();
  vi.restoreAllMocks();
});

describe('public API', () => {
  it('creates same-origin WCS URLs without generating PKCE state', async () => {
    const url = new URL(await getLoginURL({ returnUrl: '/my-booking?x=1', layout: 'bki' }));
    expect(url.pathname).toBe('/integration/ibclub/login/');
    expect(url.searchParams.get('layout')).toBe('bki');
    expect(url.searchParams.get('referralURL')).toBe(`${location.origin}/my-booking?x=1`);
    expect(url.searchParams.has('state')).toBe(false);
    const register = new URL(await getRegisterURL());
    expect(register.searchParams.get('step')).toBe('initRegister');
  });

  it('rejects external return URLs and invalid KC configuration', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {
      /* expected */
    });
    const url = new URL(await getLoginURL({ returnUrl: 'https://other.example/path' }));
    expect(url.searchParams.has('referralURL')).toBe(false);
    expect(warn).toHaveBeenCalledOnce();
    expect(() => {
      configure({ kcUrl: 'http://other.example' });
    }).toThrow();
    expect(() => {
      onSessionChange(null as never);
    }).toThrow();
  });

  it('returns no headers without a session', async () => {
    expect(await getSessionHeaders()).toEqual({});
    expect(await isUserLogged()).toBe(false);
    expect(await getSessionInfo()).toEqual({ logged: false });
    expect(await sessionNeedsRefresh()).toBe(false);
    await expect(refreshSession()).rejects.toMatchObject({ code: 'NO_SESSION' });
    await expect(refreshSessionIfNeeded()).resolves.toBeUndefined();
    expect(await getSessionHeaders({ salesforce: true })).toEqual({});
  });

  it('uses configured KC URL, then falls back to environment config', () => {
    configure({ kcUrl: 'https://kc.example/' });
    expect(getKcUrl()).toBe('https://kc.example/');
    configure();
    expect(() => {
      getKcUrl();
    }).toThrow();
    (window as Window & { env?: { auth?: unknown } }).env = { auth: 'http://localhost:3000' };
    expect(getKcUrl()).toBe('http://localhost:3000');
    delete (window as Window & { env?: { auth?: unknown } }).env;
  });

  it('normalizes invalid JS options without leaking them', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {
      /* expected */
    });
    expect(await getSessionHeaders(null as never)).toEqual({});
    expect(await getSessionHeaders({ salesforce: 'yes' } as never)).toEqual({});
    expect(new URL(await getLoginURL(null as never)).searchParams.get('step')).toBe('initLogin');
    expect(
      new URL(await getRegisterURL({ returnUrl: 1 } as never)).searchParams.has('referralURL'),
    ).toBe(false);
    expect(
      new URL(await getLoginURL({ layout: 'unknown' } as never)).searchParams.has('layout'),
    ).toBe(false);
    expect(warn).toHaveBeenCalledTimes(5);
  });

  it('validates critical configuration in JavaScript', () => {
    expect(() => {
      configure(null as never);
    }).toThrow();
    expect(() => {
      configure([] as never);
    }).toThrow();
    expect(() => {
      configure({ kcUrl: 'https://user:pass@kc.example' });
    }).toThrow();
  });

  it('warns once for unknown options without exposing their values', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {
      /* expected */
    });
    configure({ kcUrl: 'https://kc.example', unexpected: 'secret' } as never);
    configure({ kcUrl: 'https://kc.example', unexpected: 'another secret' } as never);
    await getLoginURL({ layout: 'bki', unexpected: 'secret' } as never);
    await getRegisterURL({ unexpected: 'secret' } as never);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(warn.mock.calls.flat().join(' ')).not.toContain('secret');
  });
});

describe('ib-login-frame', () => {
  it('maps BKI to the supported KC layout and ignores unrelated iframe failures', async () => {
    const element = document.createElement('ib-login-frame');
    element.setAttribute('variant', 'embedded');
    element.setAttribute('context', 'BKI');
    document.body.append(element);
    const iframe = element.shadowRoot?.querySelector('iframe');
    await vi.waitFor(() => {
      expect(iframe?.src).toContain('layout=bki');
    });
    const address = new URL(iframe?.src ?? '');
    const flowId = address.searchParams.get('flowId');
    expect(flowId).toBeTruthy();
    const errors = vi.fn();
    element.addEventListener('ib-login-error', errors);
    window.dispatchEvent(
      new CustomEvent('IDENTITY_LOGIN_FAILURE', {
        detail: { flowId: 'other', payload: 'parental-control' },
      }),
    );
    expect(errors).not.toHaveBeenCalled();
    window.dispatchEvent(
      new CustomEvent('IDENTITY_LOGIN_FAILURE', {
        detail: { flowId, payload: 'parental-control' },
      }),
    );
    expect(errors).toHaveBeenCalledOnce();
    expect((errors.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({
      reason: 'parental-control',
    });
    await vi.waitFor(() => {
      expect(new URL(iframe?.src ?? '').searchParams.get('flowId')).not.toBe(flowId);
    });
    expect(new URL(iframe?.src ?? '').searchParams.get('layout')).toBe('bki');
    window.dispatchEvent(
      new CustomEvent('IDENTITY_LOGIN_FAILURE', {
        detail: { flowId, payload: 'general' },
      }),
    );
    expect(errors).toHaveBeenCalledOnce();
  });

  it('supports header and MMB layouts and reports invalid configuration', async () => {
    const header = document.createElement('ib-login-frame');
    header.setAttribute('variant', 'header');
    document.body.append(header);
    await vi.waitFor(() => {
      expect(header.shadowRoot?.querySelector('iframe')?.src).toContain('layout=header');
    });
    const mmb = document.createElement('ib-login-frame');
    mmb.setAttribute('variant', 'embedded');
    mmb.setAttribute('context', 'MMB_CKI');
    document.body.append(mmb);
    await vi.waitFor(() => {
      expect(mmb.shadowRoot?.querySelector('iframe')?.src).toContain('layout=mmb');
    });
    const errors = vi.fn();
    mmb.addEventListener('ib-login-error', errors);
    mmb.setAttribute('context', 'BKI_RG');
    expect(errors).toHaveBeenCalledOnce();
    expect((errors.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({ reason: 'invalid-config' });
  });
});
