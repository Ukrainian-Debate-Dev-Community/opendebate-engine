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

// GET /api/users/:id/stats counts the person's own speeches only: hidden
// rounds stay out, an iron-person's second speech is the team's, and
// ?format= keeps one format's rooms.
describe("GET /api/users/:id/stats - which speeches count", () => {
  let token;
  let userId;

  beforeAll(async () => {
    await sequelize.sync({ force: true });

    const user = await User.create({ username: "speaker", password: "hashedpassword123" });
    userId = user.id;
    token = jwt.sign({ id: user.id, isAdmin: false }, process.env.JWT_SECRET || "testsecret", {
      expiresIn: "1h",
    });

    const org = await Organisation.create({ name: "Stats Org" });
    const event = await Event.create({ organisation_id: org.id, name: "Stats Night" });
    const [bp, aus] = await Format.bulkCreate([
      { name: "BP", code: "BPX", teams_per_room: 2, speakers_per_team: 2, score_min: 50, score_max: 100 },
      { name: "AUS", code: "AUX", teams_per_room: 2, speakers_per_team: 3, score_min: 50, score_max: 100 },
    ]);
    const me = await EventParticipant.create({
      event_id: event.id,
      user_id: user.id,
      display_name: "Me",
      role: "speaker",
    });
    const judge = await EventParticipant.create({
      event_id: event.id,
      display_name: "Judge",
      role: "adjudicator",
    });

    // one room per case: [round hidden?, format, my rank, my scores (iron ones marked)]
    const cases = [
      [false, bp, 1, [{ value: 80 }]], // counts
      [false, bp, 2, [{ value: 70 }, { value: 60, iron: true }]], // 70 counts, the iron 60 not
      [true, bp, 1, [{ value: 99 }]], // hidden round: nothing counts
      [false, aus, 1, [{ value: 75 }]], // counts, and alone under ?format=AUX
    ];
    let sequence = 0;
    for (const [hidden, format, rank, speeches] of cases) {
      sequence += 1;
      const round = await Round.create({
        event_id: event.id,
        name: `R${sequence}`,
        sequence,
        is_hidden: hidden,
      });
      const room = await Room.create({ round_id: round.id, format_id: format.id });
      const chair = await RoomAdjudicator.create({
        room_id: room.id,
        participant_id: judge.id,
        role: "chair",
      });
      const team = await Team.create({ event_id: event.id, name: `T${sequence}` });
      const roomTeam = await RoomTeam.create({ room_id: room.id, team_id: team.id, position: 1, rank });
      for (const speech of speeches) {
        const slot = await RoomSpeaker.create({
          room_team_id: roomTeam.id,
          participant_id: me.id,
          rank,
          is_iron: Boolean(speech.iron),
        });
        await Score.create({ room_speaker_id: slot.id, room_adjudicator_id: chair.id, value: speech.value });
      }
    }
  });

  afterAll(async () => {
    await sequelize.close();
  });

  const stats = (query = "") =>
    request(app).get(`/api/users/${userId}/stats${query}`).set("Authorization", `Bearer ${token}`);

  it("visible rounds only, the iron second speech left out", async () => {
    const res = await stats();
    expect(res.statusCode).toBe(200);
    const { overview, placements } = res.body.data;
    // 80, 70 and 75: not the hidden 99, not the iron 60
    expect(overview.total_ballots_received).toBe(3);
    expect(overview.highest_score).toBe(80);
    expect(overview.lowest_score).toBe(70);
    expect(overview.total_debates_ranked).toBe(3);
    expect(placements.first_places).toBe(2);
  });

  it("?format= keeps that format's rooms", async () => {
    const res = await stats("?format=AUX");
    expect(res.body.data.overview.total_ballots_received).toBe(1);
    expect(res.body.data.overview.highest_score).toBe(75);
    expect(res.body.data.placements.first_places).toBe(1);
  });
});
