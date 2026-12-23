export {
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
} from './api/login';
export { LoginError } from './core/errors';
export type { IbCardRole, LoginLayout, SessionInfo } from './core/types';

// TODO(architecture): export logout only after its KC/WCS contract is decided.
