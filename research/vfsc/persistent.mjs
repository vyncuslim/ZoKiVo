// VFSC research only. No HTTP routes, cookies or production database migration.
// db.query(text, params) must use a trusted primary PostgreSQL database.
// All context and authorization arguments originate from authenticated server state.
import { randomBytes } from 'node:crypto';
import { keyThumbprint, verifyFederatedProof } from './proof.mjs';
const origins = new Set(['https://vynalthai.si','https://vyncuslim.com','https://vyncuslim.si','https://vynlink.xyz','https://zokivo.xyz']);
const token = () => randomBytes(32).toString('base64url');
const need = (ok, code) => { if (!ok) throw new Error(code); };
const id = v => typeof v === 'string' && v.length > 0 && v.length <= 256;
const now = 'CAST(EXTRACT(EPOCH FROM clock_timestamp()) * 1000 AS BIGINT)';
export const researchSchema = `CREATE TABLE vfsc_research_grants (
  grant_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, origin TEXT NOT NULL,
  provider_session TEXT NOT NULL, provider_jwk TEXT NOT NULL,
  expires_at BIGINT NOT NULL, revoked_at BIGINT, session_id TEXT,
  pending_kind TEXT, challenge TEXT, pending_session TEXT,
  pending_authorization TEXT, challenge_expires BIGINT,
  revision BIGINT NOT NULL DEFAULT 0,
  CHECK (pending_kind IS NULL OR pending_kind IN ('register','refresh'))
);
CREATE INDEX vfsc_research_scope ON vfsc_research_grants(account_id, origin, provider_session);`;
export class PersistentLifecycle {
  constructor(db) { this.db = db; }
  async one(sql, args, code) {
    const { rows } = await this.db.query(sql, args);
    need(rows.length === 1, code); return rows[0];
  }
  scope(grantId, ctx) {
    need(id(grantId) && ctx && id(ctx.account) && origins.has(ctx.origin) && id(ctx.providerSession), 'INVALID_SCOPE');
    return [grantId, ctx.account, ctx.origin, ctx.providerSession];
  }
  async grant({ account, origin, providerSession, providerJwk, consent, expiresAt }) {
    need(consent === true && id(account) && origins.has(origin) && id(providerSession) && Number.isSafeInteger(expiresAt), 'INVALID_GRANT');
    keyThumbprint(providerJwk);
    const publicKey = JSON.stringify({ kty: providerJwk.kty, crv: providerJwk.crv, x: providerJwk.x, y: providerJwk.y });
    const grantId = token();
    await this.one(`INSERT INTO vfsc_research_grants(grant_id,account_id,origin,provider_session,provider_jwk,expires_at)
      SELECT $1,$2,$3,$4,$5,$6 WHERE $6 > ${now} AND $6 <= ${now} + 86400000 RETURNING grant_id`, [grantId,account,origin,providerSession,publicKey,expiresAt], 'INVALID_EXPIRY');
    return grantId;
  }
  async issue(grantId, ctx, kind, session = null, authorization = null) {
    const args = this.scope(grantId,ctx);
    need(kind === 'register' ? session === null && id(authorization) : kind === 'refresh' && id(session) && authorization === null, 'INVALID_PURPOSE');
    const p = { kind, challenge:token(), session:kind === 'register' ? token() : session, authorization };
    const row = await this.one(`UPDATE vfsc_research_grants SET pending_kind=$5,challenge=$6,pending_session=$7,pending_authorization=$8,challenge_expires=CASE WHEN expires_at < ${now}+60000 THEN expires_at ELSE ${now}+60000 END,revision=revision+1
      WHERE grant_id=$1 AND account_id=$2 AND origin=$3 AND provider_session=$4 AND revoked_at IS NULL AND expires_at > ${now}
      AND (($5='register' AND session_id IS NULL) OR ($5='refresh' AND session_id=$7)) RETURNING challenge_expires`, [...args,kind,p.challenge,p.session,authorization], 'INACTIVE_OR_SESSION_MISMATCH');
    return { ...p, expiresAt:Number(row.challenge_expires) };
  }
  async consume(grantId,ctx,{kind,challenge,session,proof}) {
    const args = this.scope(grantId,ctx);
    const row = await this.one(`SELECT *,${now} AS current_ms FROM vfsc_research_grants WHERE grant_id=$1 AND account_id=$2 AND origin=$3 AND provider_session=$4 AND revoked_at IS NULL AND expires_at > ${now} AND challenge_expires > ${now}`,args,'INACTIVE_CHALLENGE');
    need(row.pending_kind===kind && row.challenge===challenge && row.pending_session===session,'CHALLENGE_MISMATCH');
    verifyFederatedProof(proof,{kind,challenge,expiresAt:Number(row.challenge_expires),providerJwk:JSON.parse(row.provider_jwk),authorization:row.pending_authorization??undefined},Number(row.current_ms));
    // Compare-and-swap on the primary database; racing revocation or issue changes revision.
    await this.one(`UPDATE vfsc_research_grants SET session_id=$8,pending_kind=NULL,challenge=NULL,pending_session=NULL,pending_authorization=NULL,challenge_expires=NULL,revision=revision+1
      WHERE grant_id=$1 AND account_id=$2 AND origin=$3 AND provider_session=$4 AND revision=$5 AND challenge=$6 AND pending_kind=$7 AND pending_session=$8 AND revoked_at IS NULL AND expires_at > ${now} AND challenge_expires > ${now} RETURNING session_id`,[...args,row.revision,challenge,kind,session],'CHALLENGE_ALREADY_CHANGED');
    // A successful CAS is not authorization to mint a cookie. Future protected
    // requests must check active state; revocation can occur after this returns.
    return { verified:true, session, origin:ctx.origin };
  }
  async active(grantId,ctx,session) {
    const args = this.scope(grantId,ctx); need(id(session),'INVALID_SESSION');
    const {rows}=await this.db.query(`SELECT grant_id FROM vfsc_research_grants WHERE grant_id=$1 AND account_id=$2 AND origin=$3 AND provider_session=$4 AND session_id=$5 AND revoked_at IS NULL AND expires_at > ${now}`,[...args,session]);
    return rows.length===1;
  }
  async revoke(account,{origin=null,providerSession=null}={}) {
    need(id(account) && (origin===null || origins.has(origin)) && (providerSession===null || id(providerSession)),'INVALID_SCOPE');
    const {rows}=await this.db.query(`UPDATE vfsc_research_grants SET revoked_at=${now},pending_kind=NULL,challenge=NULL,pending_session=NULL,pending_authorization=NULL,challenge_expires=NULL,revision=revision+1 WHERE account_id=$1 AND revoked_at IS NULL AND (CAST($2 AS TEXT) IS NULL OR origin=$2) AND (CAST($3 AS TEXT) IS NULL OR provider_session=$3) RETURNING grant_id`,[account,origin,providerSession]);
    return rows.length;
  }
}
