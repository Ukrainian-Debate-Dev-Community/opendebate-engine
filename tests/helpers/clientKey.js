// Every test file gets a client key pair, as a deployment has: the
// engine reads the public key and the client id from the environment;
// tests sign with the private key (tests/helpers/jwt.js).
const crypto = require("crypto");

const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
process.env.ENGINE_CLIENT_ID = "test-client";
process.env.ENGINE_CLIENT_PUBLIC_KEY = publicKey.export({ type: "spki", format: "pem" });
global.__CLIENT_PRIVATE_KEY__ = privateKey;
