const request = require("supertest");
const jwt = require("jsonwebtoken");
const app = require("../src/app");
const { sequelize, User, Organisation, Event, Grant, EventParticipant } = require("../src/models");
const { ACTIONS, allows } = require("../src/auth/permissions");

// The permission matrix (src/auth/permissions.js): who may do what, read
// from grants - one per role, each allowed exactly its actions.
describe("the permission matrix", () => {
  it("each role is allowed exactly its actions; admin everything", () => {
    expect(allows(["owner"], "event.create")).toBe(true);
    expect(allows(["convenor"], "event.create")).toBe(false);

    expect(allows(["tab_director"], "participants.manage")).toBe(true);
    expect(allows(["tab_director"], "results.confirm")).toBe(true);
    expect(allows(["tab_director"], "event.manage")).toBe(false);
    expect(allows(["tab_director"], "motions.manage")).toBe(false);
    expect(allows(["tab_director"], "roles.grant")).toBe(false);

    expect(allows(["adjudication_core"], "motions.manage")).toBe(true);
    expect(allows(["adjudication_core"], "draw.manage")).toBe(true);
    expect(allows(["adjudication_core"], "participants.manage")).toBe(false);
    expect(allows(["adjudication_core"], "results.confirm")).toBe(false);

    for (const action of Object.keys(ACTIONS)) {
      expect(allows(["admin"], action)).toBe(true);
      expect(allows([], action)).toBe(false);
    }
    expect(() => allows(["owner"], "no.such")).toThrow(/Unknown action/);
  });
});

describe("roles in an event", () => {
  const people = {};
  const token = (user, isAdmin = false) =>
    jwt.sign({ id: user.id, isAdmin }, process.env.JWT_SECRET || "testsecret", { expiresIn: "1h" });
  const as = (name) => ({ Authorization: `Bearer ${token(people[name])}` });
  let orgId;
  let eventId;
  let participantId;

  beforeAll(async () => {
    await sequelize.sync({ force: true });
    for (const name of ["owner", "convenor", "tab", "core", "stranger", "operator"]) {
      people[name] = await User.create({ username: name, password: "hashedpassword123" });
    }
    const org = await Organisation.create({ name: "Matrix Club" });
    orgId = org.id;
    const event = await Event.create({ organisation_id: orgId, name: "Matrix Cup" });
    eventId = event.id;
    participantId = (
      await EventParticipant.create({ event_id: eventId, display_name: "P", role: "speaker" })
    ).id;

    await Grant.bulkCreate([
      { subject: people.owner.id, scope: "organisation", scope_id: orgId, role: "owner" },
      { subject: people.convenor.id, scope: "event", scope_id: eventId, role: "convenor" },
      { subject: people.tab.id, scope: "event", scope_id: eventId, role: "tab_director" },
      { subject: people.core.id, scope: "event", scope_id: eventId, role: "adjudication_core" },
      // an instance admin by grant, without the token's admin claim
      { subject: people.operator.id, scope: "instance", role: "admin" },
    ]);
  });

  afterAll(async () => {
    await sequelize.close();
  });

  const editEvent = (name) =>
    request(app).put(`/api/events/${eventId}`).set(as(name)).send({ name: "Matrix Cup" });
  const checkIn = (name) =>
    request(app)
      .patch(`/api/events/${eventId}/check-ins`)
      .set(as(name))
      .send({ status: true, participant_ids: [participantId] });
  const addMotion = (name) =>
    request(app)
      .post(`/api/events/${eventId}/motions`)
      .set(as(name))
      .send({ motion_text: "THW test the matrix" });
  const privileged = async (name) =>
    (await request(app).get(`/api/events/${eventId}/access`).set(as(name))).body.data.isPrivileged;

  it("the event: owner and convenor edit it; the tab and the core do not", async () => {
    expect((await editEvent("owner")).statusCode).toBe(200);
    expect((await editEvent("convenor")).statusCode).toBe(200);
    expect((await editEvent("tab")).statusCode).toBe(403);
    expect((await editEvent("core")).statusCode).toBe(403);
    expect((await editEvent("stranger")).statusCode).toBe(403);
  });

  it("people: the tab checks them in; the core does not", async () => {
    expect((await checkIn("tab")).statusCode).toBe(200);
    expect((await checkIn("core")).statusCode).toBe(403);
  });

  it("motions: the core sets them; the tab does not", async () => {
    expect((await addMotion("core")).statusCode).toBe(201);
    expect((await addMotion("tab")).statusCode).toBe(403);
  });

  it("behind the scenes: every event role, never a stranger", async () => {
    for (const name of ["owner", "convenor", "tab", "core"]) {
      expect(await privileged(name)).toBe(true);
    }
    expect(await privileged("stranger")).toBe(false);
  });

  it("an instance admin grant counts as admin, without the token's claim", async () => {
    expect((await editEvent("operator")).statusCode).toBe(200);
    const format = await request(app)
      .post("/api/formats")
      .set(as("operator"))
      .send({ name: "Grant Format", code: "GRF", teams_per_room: 2, speakers_per_team: 2 });
    expect(format.statusCode).not.toBe(403);
  });

  it("roles: a convenor grants and revokes them; the tab cannot", async () => {
    const grant = (by, body) =>
      request(app).post(`/api/events/${eventId}/roles`).set(as(by)).send(body);

    expect((await grant("tab", { targetUserId: people.stranger.id, role: "tab_director" })).statusCode).toBe(403);
    expect((await grant("convenor", { targetUserId: people.stranger.id, role: "chief" })).statusCode).toBe(400);

    const granted = await grant("convenor", { targetUserId: people.stranger.id, role: "tab_director" });
    expect(granted.statusCode).toBe(201);
    expect(granted.body.data).toMatchObject({ user_id: people.stranger.id, role: "tab_director" });
    expect((await grant("convenor", { targetUserId: people.stranger.id, role: "tab_director" })).statusCode).toBe(409);
    expect((await checkIn("stranger")).statusCode).toBe(200);

    const listed = await request(app).get(`/api/events/${eventId}/roles?role=tab_director`).set(as("convenor"));
    expect(listed.body.data.map((r) => r.user_id).sort()).toEqual([people.tab.id, people.stranger.id].sort());

    const revoked = await request(app)
      .delete(`/api/events/${eventId}/roles/${people.stranger.id}/tab_director`)
      .set(as("convenor"));
    expect(revoked.statusCode).toBe(200);
    expect((await checkIn("stranger")).statusCode).toBe(403);
  });

  it("owners: only an admin adds one", async () => {
    const add = (by) =>
      request(app).post(`/api/organisations/${orgId}/owners`).set(as(by)).send({ targetUserId: people.convenor.id });
    expect((await add("owner")).statusCode).toBe(403);
    expect((await add("operator")).statusCode).toBe(201);
  });

  it("an unknown event is a 404, whatever the role", async () => {
    const res = await request(app).put("/api/events/999999").set(as("tab")).send({ name: "x" });
    expect(res.statusCode).toBe(404);
  });
});
