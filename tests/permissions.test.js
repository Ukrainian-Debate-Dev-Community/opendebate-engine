const request = require("supertest");
const jwt = require("jsonwebtoken");
const app = require("../src/app");
const { sequelize, User, Organisation, Event, Grant, EventParticipant } = require("../src/models");
const { ACTIONS, allows, effectiveActions } = require("../src/auth/permissions");

// src/auth/permissions.js: roles (admin, owner, tab director) hold
// everything in their scope; anyone else holds the actions granted to
// them one by one; what is hidden is seen by those whose work needs it.
describe("the permission rules", () => {
  it("roles hold everything in their scope", () => {
    for (const action of ACTIONS) {
      expect(allows({ roles: ["tab_director"] }, action)).toBe(true);
      expect(allows({ roles: ["owner"] }, action)).toBe(true);
      expect(allows({ roles: ["admin"] }, action)).toBe(true);
    }
    expect(allows({ roles: ["owner"] }, "event.create")).toBe(true);
    // a tab director runs one event, never the organisation
    expect(allows({ roles: ["tab_director"] }, "event.create")).toBe(false);
    expect(allows({ roles: ["tab_director"] }, "organisation.manage")).toBe(false);
  });

  it("anyone else holds exactly the actions granted", () => {
    const petro = { roles: [], actions: ["motions.manage", "feedback.manage"] };
    expect(effectiveActions(petro)).toEqual(["motions.manage", "feedback.manage"]);
    expect(allows(petro, "draw.manage")).toBe(false);
    expect(allows({}, "motions.manage")).toBe(false);
    expect(() => allows(petro, "hidden.view")).toThrow(/Unknown action/);
  });

  it("what is hidden is seen by the work that needs it", () => {
    const sees = (actions, what) => allows({ roles: [], actions }, what);
    expect(sees(["motions.manage"], "see.motions")).toBe(true);
    expect(sees(["draw.manage"], "see.motions")).toBe(false);
    for (const action of ["draw.manage", "ballot.submit", "results.confirm"]) {
      expect(sees([action], "see.results")).toBe(true);
    }
    // the check-in desk knows neither the motions nor the silent rounds
    expect(sees(["participants.manage"], "see.motions")).toBe(false);
    expect(sees(["participants.manage"], "see.results")).toBe(false);
  });
});

describe("grants in an event", () => {
  const people = {};
  const token = (user) =>
    jwt.sign({ id: user.id, isAdmin: false }, process.env.JWT_SECRET || "testsecret", { expiresIn: "1h" });
  const as = (name) => ({ Authorization: `Bearer ${token(people[name])}` });
  let orgId;
  let eventId;
  let participantId;
  let motionId;

  beforeAll(async () => {
    await sequelize.sync({ force: true });
    for (const name of ["owner", "tab", "petro", "anna", "drawer", "stranger", "operator"]) {
      people[name] = await User.create({ username: name, password: "hashedpassword123" });
    }
    const org = await Organisation.create({ name: "Grants Club" });
    orgId = org.id;
    eventId = (await Event.create({ organisation_id: orgId, name: "Grants Cup" })).id;
    participantId = (
      await EventParticipant.create({ event_id: eventId, display_name: "P", role: "speaker" })
    ).id;

    const event = { scope: "event", scope_id: eventId };
    await Grant.bulkCreate([
      { subject: people.owner.id, scope: "organisation", scope_id: orgId, role: "owner" },
      { subject: people.tab.id, ...event, role: "tab_director" },
      { subject: people.petro.id, ...event, action: "motions.manage" },
      { subject: people.petro.id, ...event, action: "feedback.manage" },
      { subject: people.anna.id, ...event, action: "participants.manage" },
      { subject: people.drawer.id, ...event, action: "draw.manage" },
      { subject: people.drawer.id, ...event, action: "roles.grant" },
      // an instance admin by grant, without the token's admin claim
      { subject: people.operator.id, scope: "instance", role: "admin" },
    ]);
  });

  afterAll(async () => {
    await sequelize.close();
  });

  const editEvent = (name) =>
    request(app).put(`/api/events/${eventId}`).set(as(name)).send({ name: "Grants Cup" });
  const checkIn = (name) =>
    request(app)
      .patch(`/api/events/${eventId}/check-ins`)
      .set(as(name))
      .send({ status: true, participant_ids: [participantId] });
  const grant = (by, body) =>
    request(app).post(`/api/events/${eventId}/grants`).set(as(by)).send(body);

  it("the event: the owner and the tab director edit it; an action holder does not", async () => {
    expect((await editEvent("owner")).statusCode).toBe(200);
    expect((await editEvent("tab")).statusCode).toBe(200);
    expect((await editEvent("petro")).statusCode).toBe(403);
    expect((await editEvent("stranger")).statusCode).toBe(403);
  });

  it("each action holder does exactly their actions", async () => {
    expect((await checkIn("anna")).statusCode).toBe(200);
    expect((await checkIn("petro")).statusCode).toBe(403);

    const motion = await request(app)
      .post(`/api/events/${eventId}/motions`)
      .set(as("petro"))
      .send({ motion_text: "THW grant actions one by one" });
    expect(motion.statusCode).toBe(201);
    motionId = motion.body.data.id;

    const refused = await request(app)
      .post(`/api/events/${eventId}/motions`)
      .set(as("anna"))
      .send({ motion_text: "THW check in" });
    expect(refused.statusCode).toBe(403);
  });

  it("the unreleased motion: seen by motions, not by the check-in desk", async () => {
    const read = (name) => request(app).get(`/api/events/${eventId}/motions/${motionId}`).set(as(name));
    expect((await read("petro")).statusCode).toBe(200);
    expect((await read("tab")).statusCode).toBe(200);
    expect((await read("anna")).statusCode).toBe(403);
  });

  it("access says what the person holds", async () => {
    const access = async (name) =>
      (await request(app).get(`/api/events/${eventId}/access`).set(as(name))).body.data;

    expect(await access("petro")).toMatchObject({
      isPrivileged: true,
      roles: [],
      actions: ["motions.manage", "feedback.manage"],
    });
    expect((await access("tab")).actions).toEqual(ACTIONS);
    expect(await access("stranger")).toMatchObject({ isPrivileged: false, actions: [] });
  });

  it("nobody grants what they do not hold", async () => {
    // the drawer holds the draw and roles.grant: may pass on the draw only
    const draw = await grant("drawer", { targetUserId: people.stranger.id, actions: ["draw.manage"] });
    expect(draw.statusCode).toBe(201);
    expect(draw.body.data).toMatchObject({ user_id: people.stranger.id, actions: ["draw.manage"] });

    const motions = await grant("drawer", { targetUserId: people.stranger.id, actions: ["motions.manage"] });
    expect(motions.statusCode).toBe(403);
    expect(motions.body.message).toMatch(/do not hold yourself/);

    const role = await grant("drawer", { targetUserId: people.stranger.id, role: "tab_director" });
    expect(role.statusCode).toBe(403);

    // without roles.grant nothing can be given
    expect((await grant("petro", { targetUserId: people.stranger.id, actions: ["motions.manage"] })).statusCode).toBe(403);
  });

  it("grants: a tab director gives a role or actions; unknown ones are refused", async () => {
    expect((await grant("tab", { targetUserId: people.stranger.id, actions: ["hidden.view"] })).statusCode).toBe(400);
    expect((await grant("tab", { targetUserId: people.stranger.id, role: "convenor" })).statusCode).toBe(400);
    expect((await grant("tab", { targetUserId: people.stranger.id })).statusCode).toBe(400);

    const given = await grant("tab", {
      targetUserId: people.stranger.id,
      actions: ["participants.manage", "draw.manage"],
    });
    expect(given.statusCode).toBe(201);
    expect(given.body.data.actions.sort()).toEqual(["draw.manage", "participants.manage"]);
    expect((await checkIn("stranger")).statusCode).toBe(200);

    // all held already
    expect((await grant("tab", { targetUserId: people.stranger.id, actions: ["draw.manage"] })).statusCode).toBe(409);

    const listed = await request(app).get(`/api/events/${eventId}/grants`).set(as("tab"));
    const stranger = listed.body.data.find((p) => p.user_id === people.stranger.id);
    expect(stranger.actions.sort()).toEqual(["draw.manage", "participants.manage"]);
  });

  it("revoking: one action, or everything the person holds", async () => {
    const one = await request(app)
      .delete(`/api/events/${eventId}/grants/${people.stranger.id}?action=participants.manage`)
      .set(as("tab"));
    expect(one.statusCode).toBe(200);
    expect((await checkIn("stranger")).statusCode).toBe(403);

    // the drawer cannot take away what they do not hold
    const refused = await request(app)
      .delete(`/api/events/${eventId}/grants/${people.petro.id}?action=motions.manage`)
      .set(as("drawer"));
    expect(refused.statusCode).toBe(403);

    const all = await request(app).delete(`/api/events/${eventId}/grants/${people.stranger.id}`).set(as("tab"));
    expect(all.statusCode).toBe(200);
    expect(await Grant.count({ where: { subject: people.stranger.id } })).toBe(0);
  });

  it("an instance admin grant counts as admin, without the token's claim", async () => {
    expect((await editEvent("operator")).statusCode).toBe(200);
    const format = await request(app)
      .post("/api/formats")
      .set(as("operator"))
      .send({ name: "Grant Format", code: "GRF", teams_per_room: 2, speakers_per_team: 2 });
    expect(format.statusCode).not.toBe(403);
  });

  it("owners: only an admin adds one", async () => {
    const add = (by) =>
      request(app).post(`/api/organisations/${orgId}/owners`).set(as(by)).send({ targetUserId: people.tab.id });
    expect((await add("owner")).statusCode).toBe(403);
    expect((await add("operator")).statusCode).toBe(201);
  });

  it("a grant is a role or an action, never both, and fits its scope", async () => {
    const base = { subject: people.stranger.id, scope: "event", scope_id: eventId };
    await expect(Grant.create({ ...base, role: "tab_director", action: "draw.manage" })).rejects.toThrow(/not both/);
    await expect(Grant.create({ ...base, role: "owner" })).rejects.toThrow(/cannot hold/);
    await expect(
      Grant.create({ subject: people.stranger.id, scope: "organisation", scope_id: orgId, action: "draw.manage" }),
    ).rejects.toThrow(/not an action/);
  });

  it("an unknown event is a 404", async () => {
    const res = await request(app).put("/api/events/999999").set(as("tab")).send({ name: "x" });
    expect(res.statusCode).toBe(404);
  });
});
