import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 500;

export const OAUTH_NONCE_COOKIE = 'fresnel_oauth_nonce';
export const SESSION_COOKIE = 'fresnel_gh_session';

function getStores() {
  if (!globalThis.__fresnelOAuthStores) {
    globalThis.__fresnelOAuthStores = {
      pendingStates: new Map(),
      sessions: new Map()
    };
  }
  return globalThis.__fresnelOAuthStores;
}

function pruneExpired(map, ttlMs) {
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (!v || now - v.createdAt > ttlMs) {
      map.delete(k);
    }
  }
  while (map.size >= MAX_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (typeof cookieHeader !== 'string' || !cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function serializeCookie(name, value, options = {}) {
  const segments = [`${name}=${encodeURIComponent(value)}`];
  segments.push(`Path=${options.path || '/'}`);
  if (typeof options.maxAge === 'number') {
    segments.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  }
  if (options.httpOnly !== false) {
    segments.push('HttpOnly');
  }
  if (options.secure !== false) {
    segments.push('Secure');
  }
  if (options.sameSite) {
    segments.push(`SameSite=${options.sameSite}`);
  }
  return segments.join('; ');
}

export function getRedirectUri(req, callbackPath = '/auth/callback') {
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl) {
    return `${appUrl}${callbackPath}`;
  }
  const protoHeader = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim();
  const hostHeader = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || 'localhost:3000').trim();
  const hostName = hostHeader.replace(/^\\[|\\]$/g, '').split(':')[0].toLowerCase();
  const isLoopbackHost = hostName === 'localhost' || hostName === '127.0.0.1' || hostName === '::1';
  const proto = protoHeader === 'https' || !isLoopbackHost ? 'https' : 'http';
  return `${proto}://${hostHeader}${callbackPath}`;
}

export function createOAuthState() {
  const { pendingStates } = getStores();
  pruneExpired(pendingStates, STATE_TTL_MS);

  const state = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(24).toString('base64url');
  const nonceHash = sha256Hex(nonce);

  pendingStates.set(state, {
    nonceHash,
    createdAt: Date.now()
  });

  const nonceCookie = serializeCookie(OAUTH_NONCE_COOKIE, nonce, {
    path: '/auth/callback',
    maxAge: 600,
    httpOnly: true,
    secure: true,
    sameSite: 'None'
  });

  return { state, nonceCookie };
}

export function consumeOAuthState(state, cookieHeader) {
  const { pendingStates } = getStores();
  pruneExpired(pendingStates, STATE_TTL_MS);

  if (typeof state !== 'string' || !state) return false;
  const entry = pendingStates.get(state);
  if (!entry) return false;
  pendingStates.delete(state);

  if (Date.now() - entry.createdAt > STATE_TTL_MS) {
    return false;
  }

  const cookies = parseCookies(cookieHeader);
  const rawNonce = cookies[OAUTH_NONCE_COOKIE];
  if (!rawNonce) return false;

  const actualHash = Buffer.from(sha256Hex(rawNonce), 'utf8');
  const expectedHash = Buffer.from(entry.nonceHash, 'utf8');
  if (actualHash.length !== expectedHash.length) return false;
  return crypto.timingSafeEqual(actualHash, expectedHash);
}

export function saveGitHubSession(accessToken, user) {
  const { sessions } = getStores();
  pruneExpired(sessions, SESSION_TTL_MS);
  const sessionId = crypto.randomBytes(32).toString('base64url');
  sessions.set(sessionId, {
    accessToken,
    user,
    createdAt: Date.now()
  });
  const sessionCookie = serializeCookie(SESSION_COOKIE, sessionId, {
    path: '/',
    maxAge: 86400,
    httpOnly: true,
    secure: true,
    sameSite: 'None'
  });
  return { sessionId, sessionCookie };
}

export function getGitHubSession(cookieHeader) {
  const { sessions } = getStores();
  pruneExpired(sessions, SESSION_TTL_MS);
  const cookies = parseCookies(cookieHeader);
  const sessionId = cookies[SESSION_COOKIE];
  if (!sessionId) return null;
  const record = sessions.get(sessionId);
  if (!record) return null;
  if (Date.now() - record.createdAt > SESSION_TTL_MS) {
    sessions.delete(sessionId);
    return null;
  }
  return { sessionId, ...record };
}

export function clearGitHubSession(cookieHeader) {
  const { sessions } = getStores();
  const cookies = parseCookies(cookieHeader);
  const sessionId = cookies[SESSION_COOKIE];
  if (sessionId) {
    sessions.delete(sessionId);
  }
  return serializeCookie(SESSION_COOKIE, '', {
    path: '/',
    maxAge: 0,
    httpOnly: true,
    secure: true,
    sameSite: 'None'
  });
}

export function clearNonceCookie() {
  return serializeCookie(OAUTH_NONCE_COOKIE, '', {
    path: '/auth/callback',
    maxAge: 0,
    httpOnly: true,
    secure: true,
    sameSite: 'None'
  });
}

export function renderOAuthCallbackHtml(success, errorMessage = '') {
  const safePayload = JSON.stringify(
    success
      ? { type: 'OAUTH_AUTH_SUCCESS' }
      : { type: 'OAUTH_AUTH_ERROR', error: String(errorMessage || 'Authentication failed') }
  );
  const statusText = success
    ? 'GitHub connected. This window will close automatically.'
    : 'Authentication failed. You can close this window and retry.';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Fresnel — GitHub Authentication</title>
  </head>
  <body>
    <p>${statusText}</p>
    <script>
      (function () {
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(${safePayload}, window.location.origin);
          }
        } catch (e) {}
        setTimeout(function () { window.close(); }, 180);
      })();
    </script>
  </body>
</html>`;
}
