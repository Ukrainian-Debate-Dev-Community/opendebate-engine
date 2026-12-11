// Tests sign as the client does (src/auth/clientToken.js): an Ed25519 JWT
// with iss, aud, sub, adm, iat and exp. `sign` keeps jsonwebtoken's shape
// so a test reads as before: sign({ id, isAdmin }, secret, { expiresIn }).
// The secret is ignored; the key comes from tests/helpers/clientKey.js.
const crypto = require("crypto");

const part = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");

const seconds = (expiresIn) => {
  if (typeof expiresIn === "number") return expiresIn;
  const match = /^(\d+)([smhd])?$/.exec(String(expiresIn || "5m"));
  const unit = { s: 1, m: 60, h: 3600, d: 86400 }[match ? match[2] || "s" : "m"];
  return match ? Number(match[1]) * unit : 300;
};

// a raw token from header and claims, signed with the test client's key
const signRaw = (header, claims, key = global.__CLIENT_PRIVATE_KEY__) => {
  const data = `${part(header)}.${part(claims)}`;
  return `${data}.${crypto.sign(null, Buffer.from(data), key).toString("base64url")}`;
};

const sign = (payload, _secret, options = {}) => {
  const now = Math.floor(Date.now() / 1000);
  // a client token lives at most 10 minutes: longer test lifetimes are cut
  const life = Math.min(seconds(options.expiresIn), 600);
  return signRaw(
    { alg: "EdDSA", typ: "JWT" },
    {
      iss: process.env.ENGINE_CLIENT_ID,
      aud: "opendebate-engine",
      sub: String(payload.id),
      adm: payload.isAdmin === true,
      iat: now,
      exp: now + life,
    },
  );
};

module.exports = { sign, signRaw };
