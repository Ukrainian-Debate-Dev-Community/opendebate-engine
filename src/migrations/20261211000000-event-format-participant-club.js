"use strict";

// An event says how it is debated, and a participant says which club
// they represent:
// - events.format_id: the event's format, taken from its rooms where it
//   has any
// - event_participants.organisation_id: the club (organisation) the
//   person represents at this event, recorded at registration so a later
//   move does not rewrite history; null for an independent. A team's
//   club follows from its speakers' - a mixed team has several.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("events", "format_id", {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: "formats", key: "id" },
      onDelete: "RESTRICT",
    });
    await queryInterface.sequelize.query(`
      UPDATE events e SET format_id = f.format_id
      FROM (
        SELECT DISTINCT ON (r.event_id) r.event_id, rooms.format_id
        FROM rooms JOIN rounds r ON r.id = rooms.round_id
        ORDER BY r.event_id, rooms.id
      ) f
      WHERE f.event_id = e.id
    `);
    await queryInterface.sequelize.query(
      `CREATE INDEX IF NOT EXISTS "idx_events_format_id" ON "events" ("format_id")`,
    );

    await queryInterface.addColumn("event_participants", "organisation_id", {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: "organisations", key: "id" },
      onDelete: "RESTRICT",
    });
    await queryInterface.sequelize.query(
      `CREATE INDEX IF NOT EXISTS "idx_event_participants_organisation_id" ON "event_participants" ("organisation_id")`,
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS "idx_event_participants_organisation_id"`);
    await queryInterface.removeColumn("event_participants", "organisation_id");
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS "idx_events_format_id"`);
    await queryInterface.removeColumn("events", "format_id");
  },
};
