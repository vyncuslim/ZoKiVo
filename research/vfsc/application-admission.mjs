// RC7 server-side research adapter. No public route calls this module yet.
// The returned identity is never a fresh-authentication or DBSC proof.
const SITES = Object.freeze(['https://vynlink.xyz','https://zokivo.xyz']);
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const deny = () => { throw Error('VFSC_ADMISSION_DENIED'); };
const need = v => { if (!v) deny(); };
function issuerFor(base) {
  need(typeof base === 'string' && base.length <= 512);
  const u = new URL(base);
  need(u.protocol === 'https:' && !u.username && !u.password && !u.port && !u.search && !u.hash && u.pathname === '/');
  need(base === u.origin || base === u.origin + '/');
  return u.origin + '/auth/v1';
}
function validTime(c, clock) {
  const now = clock();
  need(Number.isSafeInteger(now) && now > 0);
  const sec = Math.floor(now / 1000);
  need(Number.isSafeInteger(c.exp) && c.exp <= Math.floor(Number.MAX_SAFE_INTEGER / 1000) && c.exp > sec && Number.isSafeInteger(c.iat) && c.iat > 0 && c.iat <= sec + 30 && c.iat < c.exp);
  if (Object.hasOwn(c, 'nbf')) need(Number.isSafeInteger(c.nbf) && c.nbf <= sec);
}
// loadAuth must use the existing site's server-side cookies and a trusted SDK.
// isSessionActive must check the exact account/session in the Mother's primary
// session store, including revocation and expiry. No permissive default.
export async function verifyApplicationAdmission({request,site,baseUrl,loadAuth,isSessionActive,clock=Date.now}) {
  try {
    need(SITES.includes(site) && typeof loadAuth === 'function' && typeof isSessionActive === 'function' && typeof clock === 'function');
    const url = new URL(request.url);
    need(url.href === site + '/api/vfsc/admission' && request.method === 'POST');
    need(request.headers.get('Origin') === site && request.headers.get('Sec-Fetch-Site') === 'same-origin');
    const issuer = issuerFor(baseUrl);
    const binding = await loadAuth();
    need(typeof binding?.readAccessToken === 'function' && typeof binding.getClaims === 'function' && typeof binding.getUser === 'function');
    const token = await binding.readAccessToken();
    need(typeof token === 'string' && token.length <= 16384 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token));
    const result = await binding.getClaims(token);
    const c = result?.data?.claims;
    need(!result?.error && c && c.iss === issuer && c.role === 'authenticated' && c.is_anonymous === false && uuid(c.sub) && uuid(c.session_id));
    need(c.aud === 'authenticated' || (Array.isArray(c.aud) && c.aud.length === 1 && c.aud[0] === 'authenticated'));
    validTime(c,clock);
    const checked = await binding.getUser(token);
    need(!checked?.error && checked?.data?.user?.id === c.sub && checked.data.user.is_anonymous === false);
    const scope = Object.freeze({accountId:c.sub,sessionId:c.session_id});
    need(await isSessionActive(scope) === true);
    validTime(c,clock);
    return Object.freeze({...scope,expiresAt:c.exp*1000,freshAuthentication:false,dbscProtected:false});
  } catch { deny(); }
}
