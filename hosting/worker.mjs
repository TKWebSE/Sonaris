import { createRemoteJWKSet, jwtVerify } from 'jose';

let keySet;
let keyIssuer;
function keys(issuer) {
  if (issuer !== keyIssuer) {
    keySet = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer));
    keyIssuer = issuer;
  }
  return keySet;
}

const headers = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; connect-src 'self' blob:; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
};

export async function serve(request, env, lookup = keys) {
  const deny = () => new Response(null, { status: 403, headers });
  const url = new URL(request.url);
  const { TEAM, AUD, OWNER, HOST } = env;
  if (!TEAM || !/^[a-z0-9-]+$/.test(TEAM) || !AUD || !OWNER || !HOST ||
      url.protocol !== 'https:' || url.host !== HOST || !['GET','HEAD'].includes(request.method)) return deny();
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return deny();
  const issuer = 'https://' + TEAM + '.cloudflareaccess.com';
  try {
    const { payload } = await jwtVerify(token, lookup(issuer), {
      issuer, audience: AUD, algorithms: ['RS256'], requiredClaims: ['exp','sub','email'],
    });
    if (payload.email !== OWNER || payload.type !== 'app') return deny();
  } catch { return deny(); }
  if (url.pathname === '/') url.pathname = '/index.html';
  url.search = '';
  const asset = await env.ASSETS.fetch(new Request(url, { method: request.method }));
  const result = new Response(asset.body, asset);
  for (const [name, value] of Object.entries(headers)) result.headers.set(name, value);
  return result;
}

export default { fetch: (request, env) => serve(request, env) };
