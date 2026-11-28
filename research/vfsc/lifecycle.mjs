// Research model only: single process, no cookies, persistence or HTTP routes.
import { randomBytes } from 'node:crypto';
import { keyThumbprint, verifyFederatedProof } from './proof.mjs';
const ORIGINS = new Set(['https://vynalthai.si','https://vyncuslim.com','https://vyncuslim.si','https://vynlink.xyz','https://zokivo.xyz']);
const token = () => randomBytes(32).toString('base64url');
const need = (ok, code) => { if (!ok) throw new Error(code); };
const id = v => typeof v === 'string' && v.length > 0 && v.length <= 256;
export class Lifecycle {
  #grants = new Map(); #clock;
  constructor(clock = Date.now) { this.#clock = clock; }
  // Only call from an authenticated server-side consent transaction with
  // an already verified, active provider session. Never forward request JSON.
  grant({ account, origin, providerSession, providerJwk, consent, expiresAt }) {
    need(consent === true && id(account) && id(providerSession) && ORIGINS.has(origin), 'INVALID_GRANT');
    need(Number.isFinite(expiresAt) && expiresAt > this.#clock(), 'INVALID_EXPIRY');
    const thumbprint = keyThumbprint(providerJwk);
    need(this.#grants.size < 1024, 'RESEARCH_CAPACITY');
    const grantId = token();
    this.#grants.set(grantId, { account, origin, providerSession, providerJwk: structuredClone(providerJwk), thumbprint, expiresAt, session: null, pending: null });
    return grantId;
  }
  #get(grantId, context) {
    const g = this.#grants.get(grantId);
    need(g && g.expiresAt > this.#clock(), 'INACTIVE_GRANT');
    need(context && g.account === context.account && g.origin === context.origin && g.providerSession === context.providerSession, 'CONTEXT_MISMATCH');
    return g;
  }
  // context is trusted server state, not parameters asserted by a browser.
  issue(grantId, context, kind, session = null) {
    const g = this.#get(grantId, context);
    need(kind === 'register' || kind === 'refresh', 'INVALID_PURPOSE');
    need(kind === 'register' ? g.session === null && session === null : g.session !== null && session === g.session, 'SESSION_MISMATCH');
    const challenge = token();
    const pending = { kind, challenge, session: kind === 'register' ? token() : session, expiresAt: Math.min(this.#clock() + 60000, g.expiresAt) };
    g.pending = pending; // replacing a challenge invalidates the old one
    return { ...pending };
  }
  consume(grantId, context, { kind, challenge, session, proof }) {
    const g = this.#get(grantId, context), p = g.pending;
    need(p && p.kind === kind && p.challenge === challenge && p.session === session, 'CHALLENGE_MISMATCH');
    need(kind === 'register' ? g.session === null : g.session === session, 'SESSION_MISMATCH');
    const result = verifyFederatedProof(proof, { kind, challenge, expiresAt: p.expiresAt, providerJwk: g.providerJwk }, this.#clock());
    // Synchronous verify-and-consume: atomic only inside this one process.
    g.pending = null;
    if (kind === 'register') g.session = session;
    return { verified: result.verified, session, origin: g.origin };
  }
  revokeOrigin(account, origin) {
    need(id(account) && ORIGINS.has(origin), 'INVALID_SCOPE');
    let count = 0;
    for (const [k,g] of this.#grants) if (g.account === account && g.origin === origin) { this.#grants.delete(k); count++; }
    return count;
  }
  revokeProvider(account, providerSession) {
    need(id(account) && id(providerSession), 'INVALID_SCOPE');
    let count = 0;
    for (const [k,g] of this.#grants) if (g.account === account && g.providerSession === providerSession) { this.#grants.delete(k); count++; }
    return count;
  }
  revokeAll(account) {
    need(id(account), 'INVALID_SCOPE');
    let count = 0;
    for (const [k,g] of this.#grants) if (g.account === account) { this.#grants.delete(k); count++; }
    return count;
  }
}
