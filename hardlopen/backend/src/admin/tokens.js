const crypto = require('crypto');

// Bearer-tokens voor de admin-API uit de serverconfiguratie (env of Docker
// secret): lezen (scope read) en schrijven (scopes read + write). Terugval
// naast de tokens die in de app beheerd worden (accessStore.js).
const MIN_TOKEN_LENGTH = 32;

function createTokenAuth({ readToken = '', writeToken = '', warn = console.warn } = {}) {
  // Per proces een willekeurige sleutel: we vergelijken HMAC's, zodat de
  // looptijd niets over inhoud of lengte van het token verraadt.
  const key = crypto.randomBytes(32);
  const digest = (value) => crypto.createHmac('sha256', key).update(String(value)).digest();

  const tokens = [];
  for (const [name, value, scopes] of [
    ['admin_token_write', writeToken, ['read', 'write']],
    ['admin_token_read', readToken, ['read']],
  ]) {
    const token = String(value || '').trim();
    if (!token) continue;
    if (token.length < MIN_TOKEN_LENGTH) {
      warn(`${name} is korter dan ${MIN_TOKEN_LENGTH} tekens en wordt genegeerd.`);
      continue;
    }
    tokens.push({ name, digest: digest(token), scopes });
  }
  if (tokens.length === 2 && crypto.timingSafeEqual(tokens[0].digest, tokens[1].digest)) {
    warn('admin_token_read is gelijk aan admin_token_write: dat token geeft schrijfrechten.');
    tokens.pop();
  }

  // Geeft de scopes bij een Authorization-header, of null.
  function authenticate(header) {
    const match = /^Bearer\s+(\S+)\s*$/i.exec(String(header || ''));
    if (!match) return null;
    const given = digest(match[1]);
    let found = null;
    // Altijd alle tokens vergelijken, ook na een treffer.
    for (const t of tokens) if (crypto.timingSafeEqual(given, t.digest) && !found) found = t;
    return found ? { scopes: found.scopes, scope: found.scopes.includes('write') ? 'write' : 'read' } : null;
  }

  const list = tokens.map((t) => ({ name: t.name, scope: t.scopes.includes('write') ? 'write' : 'read' }));
  return { configured: tokens.length > 0, authenticate, list };
}

module.exports = { createTokenAuth, MIN_TOKEN_LENGTH };
