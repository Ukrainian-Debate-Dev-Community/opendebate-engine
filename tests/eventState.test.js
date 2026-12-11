const request = require("supertest");
const app = require("../src/app");
const {
  sequelize,
  User,
  Organisation,
  Event,
  Round,
  Format,
  EventParticipant,
  Team,
  Room,
  RoomTeam,
  RoomAdjudicator,
  RoomSpeaker,
  Score,
} = require("../src/models");
const jwt = require("./helpers/jwt");

// GET /api/events/:id/state - one call for what a page needs: the event,
// a round, its participants and that round's rooms, in the shapes of
// the four separate reads it replaces.
describe("GET /api/events/:eventId/state", () => {
  let token;
  let eventId;
  let roundId;

  const get = (path) => request(app).get(path).set("Authorization", `Bearer ${token}`);

  beforeAll(async () => {
    await sequelize.sync({ force: true });

    const user = await User.create({ username: "reader", password: "hashedpassword123" });
    token = jwt.sign({ id: user.id, isAdmin: false }, process.env.JWT_SECRET || "testsecret", {
      expiresIn: "1h",
    });

    const org = await Organisation.create({ name: "State Org" });
    const event = await Event.create({ organisation_id: org.id, name: "State Night" });
    eventId = event.id;

    const round = await Round.create({ event_id: eventId, name: "Round 1", sequence: 1 });
    roundId = round.id;
    await Round.create({ event_id: eventId, name: "Round 2", sequence: 2 });

    const format = await Format.create({
      name: "Two teams",
      code: "TWO",
      teams_per_room: 2,
      speakers_per_team: 2,
      score_min: 50,
      score_max: 100,
    });

    const [s1, s2, s3, s4, chair, panel] = await EventParticipant.bulkCreate([
      { event_id: eventId, user_id: user.id, display_name: "S1", role: "speaker" },
      { event_id: eventId, display_name: "S2", role: "speaker" },
      { event_id: eventId, display_name: "S3", role: "speaker" },
      { event_id: eventId, display_name: "S4", role: "speaker" },
      { event_id: eventId, display_name: "Chair", role: "adjudicator", claim_token_hash: "secret" },
      { event_id: eventId, display_name: "Panel", role: "adjudicator" },
    ]);

    // two rooms, each with 2 teams x 2 speakers x 2 adjudicators' scores:
    // a single joined query would return 2 x 2 x 2 x 2 rows per room
    for (const [n, a, b] of [
      [1, [s1, s2], [s3, s4]],
      [2, [s3, s4], [s1, s2]],
    ]) {
      const room = await Room.create({ round_id: roundId, format_id: format.id });
      const adjudicators = await RoomAdjudicator.bulkCreate([
        { room_id: room.id, participant_id: chair.id, role: "chair" },
        { room_id: room.id, participant_id: panel.id, role: "panelist" },
      ]);
      for (const [position, speakers] of [
        [1, a],
        [2, b],
      ]) {
        const team = await Team.create({ event_id: eventId, name: `Team ${n}-${position}` });
        const roomTeam = await RoomTeam.create({
          room_id: room.id,
          team_id: team.id,
          position,
          rank: position,
        });
        for (const speaker of speakers) {
          const roomSpeaker = await RoomSpeaker.create({
            room_team_id: roomTeam.id,
            participant_id: speaker.id,
          });
          for (const adjudicator of adjudicators) {
            await Score.create({
              room_speaker_id: roomSpeaker.id,
              room_adjudicator_id: adjudicator.id,
              value: 75,
            });
          }
        }
      }
    }
  });

  afterAll(async () => {
    await sequelize.close();
  });

  it("answers the event, round 1, its participants and rooms in one call", async () => {
    const res = await get(`/api/events/${eventId}/state`);

    expect(res.statusCode).toBe(200);
    const { event, round, participants, rooms } = res.body.data;
    expect(event.name).toBe("State Night");
    expect(round.sequence).toBe(1);
    expect(participants.map((p) => p.display_name)).toEqual([
      "S1",
      "S2",
      "S3",
      "S4",
      "Chair",
      "Panel",
    ]);
    // never a claim token
    expect(participants.some((p) => "claim_token_hash" in p)).toBe(false);

    expect(rooms).toHaveLength(2);
    for (const room of rooms) {
      expect(room.RoomAdjudicators).toHaveLength(2);
      expect(room.RoomTeams.map((t) => t.position)).toEqual([1, 2]);
      for (const team of room.RoomTeams) {
        expect(team.RoomSpeakers).toHaveLength(2);
        for (const speaker of team.RoomSpeakers) {
          expect(speaker.Scores.map((s) => s.value)).toEqual([75, 75]);
        }
      }
    }
  });

  it("is what the four separate reads give", async () => {
    const [state, event, rounds, participants, rooms] = await Promise.all([
      get(`/api/events/${eventId}/state`),
      get(`/api/events/${eventId}`),
      get(`/api/events/${eventId}/rounds`),
      get(`/api/events/${eventId}/participants`),
      get(`/api/rounds/${roundId}/rooms`),
    ]);

    expect(state.body.data.event).toEqual(event.body.data);
    expect(state.body.data.round).toEqual(rounds.body.data.find((r) => r.sequence === 1));
    expect(state.body.data.participants).toEqual(participants.body.data);
    expect(state.body.data.rooms).toEqual(rooms.body.data);
  });

  it("takes another round by its sequence", async () => {
    const res = await get(`/api/events/${eventId}/state?round=2`);
    expect(res.statusCode).toBe(200);
    expect(res.body.data.round.sequence).toBe(2);
    expect(res.body.data.rooms).toEqual([]);
  });

  it("an unknown event or round is a 404", async () => {
    expect((await get("/api/events/999999/state")).statusCode).toBe(404);
    expect((await get(`/api/events/${eventId}/state?round=9`)).statusCode).toBe(404);
  });

  it("needs a token", async () => {
    expect((await request(app).get(`/api/events/${eventId}/state`)).statusCode).toBe(401);
  });
});
