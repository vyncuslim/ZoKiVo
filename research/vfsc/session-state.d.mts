export type SessionScope = Readonly<{ accountId: string; sessionId: string }>;
export type ReviewedMotherPolicy = Readonly<{
  reviewed: true;
  rotationSemantics: 'legacy-family-and-counter-v2-reviewed';
  singleSession: false;
  maxAgeSeconds: number;
  idleSeconds: number;
}>;
export type MotherSessionSource = Readonly<{
  databaseProjectRef: string;
  policy: ReviewedMotherPolicy;
  queryPrimary: (sql: string, args: [string, string, number, number]) => Promise<unknown>;
}>;
export const SESSION_STATE_SQL: string;
export function createMotherSessionReader(config?: MotherSessionSource & { issuer: string }): (scope: SessionScope) => Promise<boolean>;
