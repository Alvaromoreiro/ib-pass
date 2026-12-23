export type LoginErrorCode =
  'INVALID_ARGUMENT' | 'INVALID_CONFIG' | 'NO_SESSION' | 'REFRESH_FAILED';

/** Public error with a stable machine-readable code. */
export class LoginError extends Error {
  readonly code: LoginErrorCode;

  constructor(code: LoginErrorCode) {
    super(code);
    this.name = 'LoginError';
    this.code = code;
  }
}
