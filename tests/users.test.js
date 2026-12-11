const request = require("supertest");
const app = require("../src/app");
const {
  sequelize,
  User,
  Event,
  EventParticipant,
  Organisation,
} = require("../src/models");
const jwt = require("./helpers/jwt");

describe("User API Endpoints", () => {
  let userToken;
  let userId;
  let testOrgId;

  beforeAll(async () => {
    // wipe and sync
    await sequelize.sync({ force: true });

    // the person whose events are read; the engine knows them by id only
    const user = await User.create({ username: "testuser", password: "hashedpassword123" });
    userId = user.id;
    userToken = jwt.sign({ id: userId, isAdmin: false });

    const org = await Organisation.create({
      name: "Test Org",
      type: "academic",
      status: "active",
    });
    testOrgId = org.id;
  });

  afterAll(async () => {
    await sequelize.close();
  });

  it("keeps no accounts: register, login, password, username and delete are gone", async () => {
    const calls = [
      request(app).post("/api/users/register").send({ username: "x", password: "y" }),
      request(app).post("/api/users/login").send({ username: "x", password: "y" }),
      request(app).put("/api/users/password").set("Authorization", `Bearer ${userToken}`),
      request(app).put("/api/users/username").set("Authorization", `Bearer ${userToken}`),
      request(app).delete("/api/users/").set("Authorization", `Bearer ${userToken}`),
    ];
    for (const res of await Promise.all(calls)) {
      // never handled: unknown with a token, refused without one; no token is ever given out
      expect([401, 404]).toContain(res.statusCode);
      expect(res.body.token).toBeUndefined();
    }
  });

  describe("GET /api/users/events", () => {
    let now;

    beforeAll(async () => {
      now = new Date();
      // 10 and 5 days ago/future
      const pastDate1 = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
      const pastDate2 = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);
      const futureDate1 = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);
      const futureDate2 = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000);

      // completed Event
      const pastEvent1 = await Event.create({
        organisation_id: testOrgId,
        name: "Past Event 1",
        status: "completed",
        start_date: pastDate1,
        end_date: pastDate1,
      });

      // scheduled Event but end date passed
      const pastEvent2 = await Event.create({
        organisation_id: testOrgId,
        name: "Past Event 2",
        status: "scheduled",
        start_date: pastDate2,
        end_date: pastDate2,
      });

      // upcoming Event
      const futureEvent1 = await Event.create({
        organisation_id: testOrgId,
        name: "Future Event 1",
        status: "scheduled",
        start_date: futureDate1,
        end_date: futureDate1,
      });

      // further upcoming Event
      const futureEvent2 = await Event.create({
        organisation_id: testOrgId,
        name: "Future Event 2",
        status: "scheduled",
        start_date: futureDate2,
        end_date: futureDate2,
      });

      // assign roles to the active test user
      await EventParticipant.bulkCreate([
        {
          event_id: pastEvent1.id,
          user_id: userId,
          display_name: "Me",
          role: "speaker",
        },
        {
          event_id: pastEvent2.id,
          user_id: userId,
          display_name: "Me",
          role: "adjudicator",
        },
        {
          event_id: futureEvent1.id,
          user_id: userId,
          display_name: "Me",
          role: "speaker",
        },
        {
          event_id: futureEvent2.id,
          user_id: userId,
          display_name: "Me",
          role: "speaker",
        },
      ]);
    });

    it("past: completed or the end date passed, latest first, each with its role", async () => {
      const res = await request(app)
        .get("/api/users/events?when=past")
        .set("Authorization", `Bearer ${userToken}`);

      expect(res.statusCode).toEqual(200);
      expect(res.body.status).toBe("success");
      expect(res.body.data.map((p) => [p.event.name, p.role])).toEqual([
        ["Past Event 2", "adjudicator"],
        ["Past Event 1", "speaker"],
      ]);
    });

    it("upcoming: scheduled or running and not over, soonest first, no hidden limit", async () => {
      const res = await request(app)
        .get("/api/users/events?when=upcoming")
        .set("Authorization", `Bearer ${userToken}`);

      expect(res.statusCode).toEqual(200);
      expect(res.body.data.map((p) => [p.event.name, p.role])).toEqual([
        ["Future Event 1", "speaker"],
        ["Future Event 2", "speaker"],
      ]);
    });

    it("all of them without ?when, and ?limit pages them", async () => {
      const all = await request(app)
        .get("/api/users/events")
        .set("Authorization", `Bearer ${userToken}`);

      expect(all.statusCode).toEqual(200);
      expect(all.body.data.length).toBeGreaterThanOrEqual(4);

      const one = await request(app)
        .get("/api/users/events?when=upcoming&limit=1")
        .set("Authorization", `Bearer ${userToken}`);

      expect(one.body.data.map((p) => p.event.name)).toEqual(["Future Event 1"]);
    });

    it("the old history and schedule addresses are gone", async () => {
      for (const path of ["/api/users/history", "/api/users/schedule"]) {
        const res = await request(app)
          .get(path)
          .set("Authorization", `Bearer ${userToken}`);
        expect(res.statusCode).not.toEqual(200);
      }
    });
  });

});
