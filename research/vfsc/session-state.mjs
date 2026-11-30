// RC7.1 research-only Mother Auth session reader. No public RPC or DDL.
// queryPrimary must be supplied by a reviewed, least-privilege Mother database
// adapter; configuration is not evidence that the adapter is correctly bound.
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const positive = (v,max) => Number.isSafeInteger(v) && v>0 && v<=max;
export const SESSION_STATE_SQL = `SELECT NOT pg_is_in_recovery() AND EXISTS (
 SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
 WHERE s.id=$2::uuid AND s.user_id=$1::uuid
 AND u.is_anonymous IS FALSE AND u.deleted_at IS NULL
 AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp())
 AND s.created_at IS NOT NULL AND s.created_at<=statement_timestamp()
 AND s.created_at>statement_timestamp()-($3::integer * interval '1 second')
 AND (s.not_after IS NULL OR s.not_after>statement_timestamp())
 -- Legacy token-family revocation can leave the session row behind.
 -- Counter-based sessions have no live legacy token; their termination is
 -- checked via the session row. Require explicit review of both mechanisms.
 AND ((s.refresh_token_counter IS NOT NULL AND s.refresh_token_counter>=0)
      OR (s.refresh_token_counter IS NULL AND EXISTS (
       SELECT 1 FROM auth.refresh_tokens r WHERE r.session_id=s.id
       AND r.user_id=s.user_id::text AND r.revoked IS FALSE
      )))
 AND COALESCE(s.refreshed_at AT TIME ZONE 'UTC',s.created_at)>=s.created_at
 AND COALESCE(s.refreshed_at AT TIME ZONE 'UTC',s.created_at)<=statement_timestamp()
 AND COALESCE(s.refreshed_at AT TIME ZONE 'UTC',s.created_at)>statement_timestamp()-($4::integer * interval '1 second')
) AS active`;
// Explicit tighter research bounds; no guessed production values or defaults.
// Single-session policy is not emulated; refuse if enabled or unknown.
export function createMotherSessionReader({queryPrimary,issuer,databaseProjectRef,policy}={}) {
 const valid = typeof queryPrimary==='function' && typeof databaseProjectRef==='string' && /^[a-z0-9]{20}$/.test(databaseProjectRef) && issuer==='https://'+databaseProjectRef+'.supabase.co/auth/v1' && policy?.reviewed===true && policy.rotationSemantics==='legacy-family-and-counter-v2-reviewed' && policy.singleSession===false && positive(policy.maxAgeSeconds,2592000) && positive(policy.idleSeconds,86400) && policy.idleSeconds<=policy.maxAgeSeconds;
 if(!valid) return async()=>false;
 const maxAge=policy.maxAgeSeconds,idle=policy.idleSeconds;
 return async scope=>{
  try {
   if(!uuid(scope?.accountId)||!uuid(scope?.sessionId))return false;
   const result=await queryPrimary(SESSION_STATE_SQL,[scope.accountId.toLowerCase(),scope.sessionId.toLowerCase(),maxAge,idle]);
   return Array.isArray(result?.rows)&&result.rows.length===1&&result.rows[0]?.active===true;
  }catch{return false;}
 };
}
