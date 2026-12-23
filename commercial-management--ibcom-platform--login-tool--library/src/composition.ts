import { configure, getKcUrl } from './config/config';
import { SessionCore } from './core/session';
import { KeycloakProvider } from './providers/keycloak/keycloak-provider';
import { CookieTokenStore } from './storage/cookie-store';
import { WcsSessionSync } from './sync/wcs-sync';

export const session = new SessionCore(
  new CookieTokenStore(),
  new KeycloakProvider(),
  new WcsSessionSync(),
  getKcUrl,
);

export { configure };
