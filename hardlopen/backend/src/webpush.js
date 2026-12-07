const crypto = require('crypto');

// Web Push zonder dependency: versleuteling volgens RFC 8291 (aes128gcm,
// RFC 8188) en VAPID-authenticatie volgens RFC 8292, met alleen node:crypto.
// Werkt met de pushdiensten van Apple (iOS 16.4+ als beginschermapp),
// Google en Mozilla.

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const fromB64u = (text) => Buffer.from(String(text), 'base64url');

// Nieuw VAPID-sleutelpaar (P-256). De publieke sleutel gaat als
// applicationServerKey naar de browser, de privésleutel blijft op de server.
function generateVapidKeys() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
}

function vapidPrivateKey({ publicKey, privateKey }) {
  const pub = fromB64u(publicKey);
  return crypto.createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d: b64u(fromB64u(privateKey)), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
    format: 'jwk',
  });
}

// Authorization-header voor één pushdienst (aud = origin van het endpoint).
// `subject` moet een mailto:- of https:-URL zijn; Apple weigert iets anders.
function vapidHeader(endpoint, keys, subject, now = Date.now()) {
  const header = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }));
  const input = `${header}.${claims}`;
  const signature = crypto.sign('sha256', Buffer.from(input), { key: vapidPrivateKey(keys), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${input}.${b64u(signature)}, k=${keys.publicKey}`;
}

const hkdf = (salt, ikm, info, length) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length));

// Versleutelt `payload` voor één abonnement (keys.p256dh, keys.auth uit
// PushSubscription.toJSON()). Eén record, dus de inhoud moet onder ~3 kB blijven.
function encrypt(payload, subscriptionKeys, { salt = crypto.randomBytes(16), ecdh = null } = {}) {
  const uaPublic = fromB64u(subscriptionKeys.p256dh);
  const authSecret = fromB64u(subscriptionKeys.auth);
  if (uaPublic.length !== 65 || authSecret.length !== 16) throw new Error('Ongeldige abonnementssleutels');
  const local = ecdh || crypto.createECDH('prime256v1');
  if (!ecdh) local.generateKeys();
  const asPublic = local.getPublicKey();
  const shared = local.computeSecret(uaPublic);
  const ikm = hkdf(authSecret, shared, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]), 32);
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  // 0x02 = laatste (en enige) record, zonder opvulling.
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

// Stuurt één melding. Geeft { ok, gone, status }: `gone` betekent dat het
// abonnement niet meer bestaat (404/410) en weg mag.
async function sendPush(subscription, payload, { vapidKeys, subject, fetchImpl = globalThis.fetch, ttl = 24 * 3600, urgency = 'normal' }) {
  const res = await fetchImpl(subscription.endpoint, {
    method: 'POST',
    // Een pushdienst stuurt nooit door; doorsturen volgen zou een omweg
    // naar het interne netwerk openen.
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: vapidHeader(subscription.endpoint, vapidKeys, subject),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttl),
      Urgency: urgency,
    },
    body: encrypt(JSON.stringify(payload), subscription.keys),
  });
  return { ok: res.ok, gone: res.status === 404 || res.status === 410, status: res.status };
}

// Alleen https-endpoints (poort 443) van de bekende pushdiensten: Apple,
// Google (Chrome/Android), Mozilla en Microsoft (Edge).
const PUSH_HOSTS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];

function validSubscription(input) {
  if (!input || typeof input !== 'object') return null;
  let url;
  try {
    url = new URL(String(input.endpoint));
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || String(input.endpoint).length > 1000) return null;
  if (!PUSH_HOSTS.some((re) => re.test(url.hostname))) return null;
  const p256dh = String(input.keys?.p256dh || '');
  const auth = String(input.keys?.auth || '');
  if (fromB64u(p256dh).length !== 65 || fromB64u(auth).length !== 16) return null;
  return { endpoint: url.href, keys: { p256dh, auth } };
}

module.exports = { generateVapidKeys, vapidHeader, encrypt, sendPush, validSubscription, PUSH_HOSTS };
