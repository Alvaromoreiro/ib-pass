import { LoginError } from '../../core/errors';
import type { IbCardRole, IdentityProvider, SessionInfo, StoredTokens } from '../../core/types';

const REALM_PATH = '/auth/realms/commercial_platform/protocol/openid-connect/token';
const CLIENT_ID = 'iberia_web_standard_flow';
const ROLES: readonly IbCardRole[] = [
  'INFINITAPRIME',
  'INFINITA',
  'PLATINO',
  'ORO',
  'PLATA',
  'CLASICA',
  'KIDS',
];

interface JwtClaims {
  preferred_username?: unknown;
  realm_access?: { roles?: unknown };
}

function claimsFromToken(token: string): JwtClaims | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const claims: unknown = JSON.parse(atob(base64));
    return claims !== null && typeof claims === 'object' ? claims : null;
  } catch {
    return null;
  }
}

export class KeycloakProvider implements IdentityProvider {
  async refresh(tokens: StoredTokens, kcUrl: string): Promise<StoredTokens> {
    const endpoint = new URL(REALM_PATH, kcUrl);
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tokens.refreshToken,
      client_id: CLIENT_ID,
    });
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      credentials: 'include',
    });
    if (!response.ok) throw new LoginError('REFRESH_FAILED');
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== 'object') throw new LoginError('REFRESH_FAILED');
    const data = payload as Record<string, unknown>;
    if (
      typeof data.access_token !== 'string' ||
      typeof data.refresh_token !== 'string' ||
      typeof data.expires_in !== 'number' ||
      typeof data.refresh_expires_in !== 'number' ||
      data.expires_in <= 0 ||
      data.refresh_expires_in <= 0
    )
      throw new LoginError('REFRESH_FAILED');
    const now = Date.now();
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      accessExpiresAt: now + data.expires_in * 1000,
      refreshExpiresAt: now + data.refresh_expires_in * 1000,
      ...(typeof data['x-salesforce-token'] === 'string'
        ? { salesforceToken: data['x-salesforce-token'] }
        : {}),
    };
  }

  toSession(tokens: StoredTokens): SessionInfo {
    if (!tokens.accessToken || !tokens.accessExpiresAt) return { logged: false };
    const claims = claimsFromToken(tokens.accessToken);
    // TODO(backend): confirm preferred_username and ROLE_IBCARD_* in every environment's access token.
    if (!claims || typeof claims.preferred_username !== 'string') return { logged: false };
    const roles = claims.realm_access?.roles;
    const tierLevel = Array.isArray(roles)
      ? (ROLES.find((role) => roles.includes(`ROLE_IBCARD_${role}`)) ?? null)
      : null;
    return {
      logged: true,
      frequentFlyer: claims.preferred_username,
      tierLevel,
      expiresAt: new Date(tokens.accessExpiresAt),
    };
  }
}

// TODO(backend): confirm CLIENT_ID and token endpoint for INT, PRE and PRO.
