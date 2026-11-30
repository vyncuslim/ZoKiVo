export type SessionScope = Readonly<{ accountId: string; sessionId: string }>;
export type ApplicationIdentity = Readonly<SessionScope & { expiresAt: number; freshAuthentication: false; dbscProtected: false }>;
export type ApplicationAuth = {
  readAccessToken: () => Promise<string | null>;
  getClaims: (token: string) => Promise<unknown>;
  getUser: (token: string) => Promise<unknown>;
};
export function verifyApplicationAdmission(input: {
  request: Request;
  site: 'https://vynlink.xyz' | 'https://zokivo.xyz';
  baseUrl: string;
  loadAuth: () => Promise<ApplicationAuth>;
  isSessionActive: (scope: SessionScope) => Promise<boolean>;
  clock?: () => number;
}): Promise<ApplicationIdentity>;
