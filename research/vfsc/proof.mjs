// VFSC research only. W3C DBSC editor's draft, sections 3.3 and 9.10.
// ES256 subset. No HTTP routes, cookie issuance, hardware attestation or storage.
import { createHash, createPublicKey, verify } from 'node:crypto';

function requireThat(ok, message) { if (!ok) throw new Error(message); }
function decode(value) {
  requireThat(typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value), 'INVALID_BASE64URL');
  const bytes = Buffer.from(value, 'base64url');
  requireThat(bytes.toString('base64url') === value, 'INVALID_BASE64URL');
  return bytes;
}
function object(bytes) {
  const v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  requireThat(v !== null && typeof v === 'object' && !Array.isArray(v), 'INVALID_JSON_OBJECT');
  return v;
}
function publicJwk(jwk) {
  requireThat(jwk && jwk.kty === 'EC' && jwk.crv === 'P-256' && !Object.hasOwn(jwk, 'd'), 'INVALID_PUBLIC_KEY');
  requireThat(decode(jwk.x).length === 32 && decode(jwk.y).length === 32, 'INVALID_PUBLIC_KEY');
  return { crv: 'P-256', kty: 'EC', x: jwk.x, y: jwk.y };
}
export function keyThumbprint(jwk) {
  return createHash('sha256').update(JSON.stringify(publicJwk(jwk))).digest('base64url');
}

// expected must come from trusted server state, never the request body.
// The caller must bind that state to account, origin, session, consent and
// purpose; atomically consume the challenge after verification and before
// issuing any credential. A valid proof alone does not establish a session.
export function verifyFederatedProof(header, expected, now = Date.now()) {
  requireThat(expected && ['register', 'refresh'].includes(expected.kind), 'INVALID_PURPOSE');
  requireThat(Number.isFinite(now) && Number.isFinite(expected.expiresAt) && now < expected.expiresAt, 'EXPIRED_CHALLENGE');
  requireThat(decode(expected.challenge).length >= 32, 'INVALID_CHALLENGE');
  const jwk = publicJwk(expected.providerJwk);
  // Strict subset of Structured Fields: a single quoted compact JWT.
  requireThat(typeof header === 'string' && header.length <= 8192, 'INVALID_PROOF_HEADER');
  const match = /^"([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)"$/.exec(header);
  requireThat(match, 'INVALID_PROOF_HEADER');
  const [h, p, s] = match[1].split('.');
  const protectedHeader = object(decode(h));
  const claims = object(decode(p));
  requireThat(protectedHeader.typ === 'dbsc+jwt' && protectedHeader.alg === 'ES256' && !Object.hasOwn(protectedHeader, 'crit') && !Object.hasOwn(protectedHeader, 'b64'), 'INVALID_PROOF_ALGORITHM');
  if (expected.kind === 'register') {
    requireThat(keyThumbprint(protectedHeader.jwk) === keyThumbprint(jwk), 'PROVIDER_KEY_MISMATCH');
  } else {
    requireThat(!Object.hasOwn(protectedHeader, 'jwk'), 'REFRESH_KEY_SUBSTITUTION');
  }
  requireThat(claims.jti === expected.challenge, 'CHALLENGE_MISMATCH');
  requireThat(expected.authorization === undefined ? !Object.hasOwn(claims, 'authorization') : typeof expected.authorization === 'string' && claims.authorization === expected.authorization, 'AUTHORIZATION_MISMATCH');
  const signature = decode(s);
  requireThat(signature.length === 64 && verify('sha256', Buffer.from(`${h}.${p}`, 'ascii'), { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, signature), 'INVALID_SIGNATURE');
  return { verified: true, thumbprint: keyThumbprint(jwk) };
}
