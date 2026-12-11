// The client's signed tokens (R2.3c-2). The engine serves one client,
// which signs a short-lived token per request with its Ed25519 private
// key; the engine holds only the public key, so it can check a token but
// never make one. A token is a JWT:
//
//   header  { alg: "EdDSA", typ: "JWT" }
//   claims  { iss: <ENGINE_CLIENT_ID>, aud: "opendebate-engine",
//             sub: "<the acting person's id in the client>",
//             adm: <true for the client's admins>, iat, exp }
//
// Refused: any other algorithm, a missing or wrong iss / aud / sub, no
// exp, an expired token, one issued in the future, one living longer
// than MAX_LIFETIME. Built on node:crypto - no JWT library verifies
// EdDSA here.

const crypto = require("crypto");

const AUDIENCE = "opendebate-engine";
const MAX_LIFETIME = 600; // seconds a token may live
const LEEWAY = 30; // seconds of clock difference forgiven

class TokenError extends Error {}

const json = (part) => {
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  } catch {
    throw new TokenError("Malformed token.");
  }
};

let cachedKey;
const publicKey = () => {
  const pem = process.env.ENGINE_CLIENT_PUBLIC_KEY;
  if (!pem) throw new Error("ENGINE_CLIENT_PUBLIC_KEY is not set.");
  if (!cachedKey || cachedKey.pem !== pem) {
    const key = crypto.createPublicKey(pem.replace(/\\n/g, "\n"));
    if (key.asymmetricKeyType !== "ed25519") {
      throw new Error("ENGINE_CLIENT_PUBLIC_KEY must be an Ed25519 public key.");
    }
    cachedKey = { pem, key };
  }
  return cachedKey.key;
};

/**
 * The verified claims of a client token: { subject, isAdmin }.
 * Throws a TokenError for any token the engine must refuse.
 */
const verifyClientToken = (token, now = Math.floor(Date.now() / 1000)) => {
  const parts = String(token).split(".");
  if (parts.length !== 3) throw new TokenError("Malformed token.");
  const [head, body, signature] = parts;

  const header = json(head);
  if (header.alg !== "EdDSA") throw new TokenError("Only EdDSA tokens are accepted.");

  const valid = crypto.verify(
    null,
    Buffer.from(`${head}.${body}`),
    publicKey(),
    Buffer.from(signature, "base64url"),
  );
  if (!valid) throw new TokenError("Invalid token signature.");

  const claims = json(body);
  const clientId = process.env.ENGINE_CLIENT_ID;
  if (!clientId || claims.iss !== clientId) throw new TokenError("Unknown token issuer.");
  if (claims.aud !== AUDIENCE) throw new TokenError("The token is not for this engine.");
  if (!Number.isInteger(claims.exp) || !Number.isInteger(claims.iat)) {
    throw new TokenError("The token needs iat and exp.");
  }
  if (claims.exp <= now - LEEWAY) throw new TokenError("Session expired. Please log in again.");
  if (claims.iat > now + LEEWAY) throw new TokenError("The token is issued in the future.");
  if (claims.exp - claims.iat > MAX_LIFETIME) throw new TokenError("The token lives too long.");

  const subject = Number(claims.sub);
  if (!Number.isInteger(subject) || subject <= 0 || String(subject) !== String(claims.sub)) {
    throw new TokenError("The token's subject is not a person id.");
  }
  return { subject, isAdmin: claims.adm === true };
};

module.exports = { verifyClientToken, TokenError, AUDIENCE, MAX_LIFETIME };
