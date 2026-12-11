const { sequelize, User, Organisation, Event, EventParticipant, Grant } = require("../src/models");
const { remapSubjects } = require("../src/utils/remapSubjects");

// The one-time move to the client's user ids: engine user ids in places
// and grants become the client's, guest places get their guests' ids;
// problems stop it with nothing changed; it runs once.
describe("remapSubjects", () => {
  let eventId;
  let otherEventId;
  let u;
  let guestPlaceId;

  const places = async () =>
    (await EventParticipant.findAll({ order: [["id", "ASC"]], paranoid: false })).map((p) => p.user_id);
  const subjects = async () => (await Grant.findAll({ order: [["id", "ASC"]] })).map((g) => g.subject);

  beforeEach(async () => {
    await sequelize.query("DROP TABLE IF EXISTS subjects_remapped");
    await sequelize.sync({ force: true });

    u = [];
    for (const name of ["one", "two", "three"]) {
      u.push(await User.create({ username: name, password: "hashedpassword123" }));
    }
    const org = await Organisation.create({ name: "Remap Club" });
    eventId = (await Event.create({ organisation_id: org.id, name: "Remap Night" })).id;
    otherEventId = (await Event.create({ organisation_id: org.id, name: "Other Night" })).id;

    await EventParticipant.bulkCreate([
      { event_id: eventId, user_id: u[0].id, display_name: "One", role: "speaker" },
      { event_id: eventId, user_id: u[1].id, display_name: "Two", role: "speaker" },
      { event_id: otherEventId, user_id: u[2].id, display_name: "Three", role: "adjudicator" },
    ]);
    guestPlaceId = (
      await EventParticipant.create({ event_id: eventId, display_name: "Guest", role: "speaker" })
    ).id;
    await Grant.bulkCreate([
      { subject: u[0].id, scope: "organisation", scope_id: org.id, role: "owner" },
      { subject: u[2].id, scope: "event", scope_id: eventId, action: "draw.manage" },
    ]);
  });

  afterAll(async () => {
    await sequelize.query("DROP TABLE IF EXISTS subjects_remapped");
    await sequelize.close();
  });

  // ids that overlap: the first engine user becomes the second's id, and so on
  const mapping = () => ({
    accounts: [
      { engine_user_id: u[0].id, cab_user_id: u[1].id },
      { engine_user_id: u[1].id, cab_user_id: u[2].id },
      { engine_user_id: u[2].id, cab_user_id: 1000 },
    ],
    guests: [{ participant_id: guestPlaceId, cab_user_id: 2000 }],
  });

  it("a dry run counts and changes nothing", async () => {
    const before = await places();
    expect(await remapSubjects(sequelize, mapping())).toEqual({ accounts: 3, guests: 1, grants: 2 });
    expect(await places()).toEqual(before);
  });

  it("applies overlapping ids without a clash, guests included; then refuses to run again", async () => {
    const report = await remapSubjects(sequelize, mapping(), { dryRun: false });
    expect(report).toEqual({ accounts: 3, guests: 1, grants: 2 });
    expect(await places()).toEqual([u[1].id, u[2].id, 1000, 2000]);
    expect(await subjects()).toEqual([u[1].id, 1000]);

    await expect(remapSubjects(sequelize, mapping(), { dryRun: false })).rejects.toThrow(/remapped already/);
    expect(await places()).toEqual([u[1].id, u[2].id, 1000, 2000]);
  });

  it("stops with nothing changed: an unmapped person, an unmapped guest", async () => {
    const before = await places();
    const partial = { accounts: mapping().accounts.slice(0, 2), guests: [] };

    const error = await remapSubjects(sequelize, partial, { dryRun: false }).catch((e) => e);
    expect(error.message).toMatch(/no mapping: .*\b/);
    expect(error.message).toContain(`Engine users with places or grants but no mapping: ${u[2].id}`);
    expect(error.message).toContain(`Guest places with no mapping (participant ids): ${guestPlaceId}`);
    expect(await places()).toEqual(before);
  });

  it("stops when two places of one person would share an event", async () => {
    const clash = mapping();
    clash.guests[0].cab_user_id = u[2].id; // the guest is the same person as engine user two
    await expect(remapSubjects(sequelize, clash, { dryRun: false })).rejects.toThrow(
      new RegExp(`Person ${u[2].id} would hold two live places in event ${eventId}`),
    );
  });

  it("refuses rows that are not whole positive ids", async () => {
    await expect(
      remapSubjects(sequelize, { accounts: [{ engine_user_id: u[0].id, cab_user_id: "9" }], guests: [] }),
    ).rejects.toThrow(/whole positive ids/);
  });
});
