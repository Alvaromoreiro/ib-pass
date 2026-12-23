export type IbCardRole =
  'INFINITAPRIME' | 'INFINITA' | 'PLATINO' | 'ORO' | 'PLATA' | 'CLASICA' | 'KIDS';

export type LoginLayout = 'header' | 'bki' | 'mmb';

export type SessionInfo =
  | { logged: false }
  | {
      logged: true;
      frequentFlyer: string;
      tierLevel: IbCardRole | null;
      expiresAt: Date;
    };

export interface StoredTokens {
  accessToken?: string;
  refreshToken: string;
  accessExpiresAt?: number;
  refreshExpiresAt: number;
  salesforceToken?: string;
}

export interface TokenStore {
  read(): StoredTokens | null;
  write(tokens: StoredTokens): void;
  clear(): void;
}

export interface IdentityProvider {
  refresh(tokens: StoredTokens, kcUrl: string): Promise<StoredTokens>;
  toSession(tokens: StoredTokens): SessionInfo;
}

export interface SessionSync {
  subscribe(listener: () => void): () => void;
}
