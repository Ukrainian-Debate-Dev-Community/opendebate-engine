"use strict";

// An event says how it is debated, and a team says which club it
// represents:
// - events.format_id: the event's format, taken from its rooms where it
//   has any
// - teams.organisation_id: the club (organisation) a team represents;
//   nullable - teams drawn inside one club represent no other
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

    await queryInterface.addColumn("teams", "organisation_id", {
      type: Sequelize.INTEGER,
      allowNull: true,
      references: { model: "organisations", key: "id" },
      onDelete: "RESTRICT",
    });
    await queryInterface.sequelize.query(
      `CREATE INDEX IF NOT EXISTS "idx_teams_organisation_id" ON "teams" ("organisation_id")`,
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS "idx_teams_organisation_id"`);
    await queryInterface.removeColumn("teams", "organisation_id");
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS "idx_events_format_id"`);
    await queryInterface.removeColumn("events", "format_id");
  },
};
