const crypto = require("crypto");
const request = require("supertest");
const app = require("../src/app");
const { sequelize } = require("../src/models");
const { sign, signRaw } = require("./helpers/jwt");

// The engine checks the client's signed token on every request
// (src/auth/clientToken.js) and refuses anything else.
describe("client tokens", () => {
  const now = () => Math.floor(Date.now() / 1000);
  const claims = (over = {}) => ({
    iss: process.env.ENGINE_CLIENT_ID,
    aud: "opendebate-engine",
    sub: "42",
    adm: false,
    iat: now(),
    exp: now() + 300,
    ...over,
  });
  const header = { alg: "EdDSA", typ: "JWT" };
  const call = (token) =>
    request(app).get("/api/users/events").set("Authorization", `Bearer ${token}`);

  beforeAll(async () => {
    await sequelize.sync({ force: true });
  });

  afterAll(async () => {
    await sequelize.close();
  });

  it("a valid token acts as its subject", async () => {
    const res = await call(sign({ id: 42 }));
    expect(res.statusCode).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it("refuses a token signed with any other key", async () => {
    const { privateKey } = crypto.generateKeyPairSync("ed25519");
    const res = await call(signRaw(header, claims(), privateKey));
    expect(res.statusCode).toBe(401);
    expect(res.body.message).toMatch(/Invalid token signature/);
  });

  it("refuses other algorithms, including an HS256 token from the old shared secret", async () => {
    const jwt = require("jsonwebtoken");
    const old = jwt.sign({ id: 42, isAdmin: true }, "a-shared-secret-of-thirty-two-chars!!");
    expect((await call(old)).statusCode).toBe(401);
    expect((await call(signRaw({ alg: "none" }, claims()))).statusCode).toBe(401);
  });

  it("refuses a wrong issuer or audience, and a missing expiry", async () => {
    for (const bad of [{ iss: "someone-else" }, { aud: "another-service" }, { exp: undefined }]) {
      const res = await call(signRaw(header, claims(bad)));
      expect(res.statusCode).toBe(401);
    }
  });

  it("refuses an expired token, one from the future, one living too long", async () => {
    expect((await call(signRaw(header, claims({ iat: now() - 400, exp: now() - 100 })))).statusCode).toBe(401);
    expect((await call(signRaw(header, claims({ iat: now() + 120, exp: now() + 300 })))).statusCode).toBe(401);
    expect((await call(signRaw(header, claims({ exp: now() + 3600 })))).statusCode).toBe(401);
  });

  it("refuses a subject that is not a person id", async () => {
    for (const sub of ["0", "-3", "4.5", "abc", "007"]) {
      expect((await call(signRaw(header, claims({ sub })))).statusCode).toBe(401);
    }
  });

  it("no token, no entry; a malformed one neither", async () => {
    expect((await request(app).get("/api/users/events")).statusCode).toBe(401);
    expect((await call("not.a.token")).statusCode).toBe(401);
  });
});
