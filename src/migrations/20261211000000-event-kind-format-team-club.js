"use strict";

// An event says what it is and how it is debated, and a team says which
// club it represents:
// - events.kind (spar | tournament) replaces is_ranked: a tournament is
//   the rated kind; events marked ranked become tournaments
// - events.format_id: the event's format, taken from its rooms where it
//   has any
// - teams.organisation_id: the club (organisation) a team represents in
//   a tournament; nullable - a spar's teams are drawn inside one club
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("events", "kind", {
      type: Sequelize.STRING(20),
      allowNull: false,
      defaultValue: "spar",
    });
    await queryInterface.sequelize.query(
      `UPDATE events SET kind = 'tournament' WHERE is_ranked = true`,
    );
    await queryInterface.sequelize.query(
      `ALTER TABLE events ADD CONSTRAINT events_kind_known CHECK (kind IN ('spar', 'tournament'))`,
    );
    await queryInterface.removeColumn("events", "is_ranked");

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
      `CREATE INDEX IF NOT EXISTS "idx_events_kind_status_start_date" ON "events" ("kind", "status", "start_date")`,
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

  async down(queryInterface, Sequelize) {
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS "idx_teams_organisation_id"`);
    await queryInterface.removeColumn("teams", "organisation_id");
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS "idx_events_kind_status_start_date"`);
    await queryInterface.removeColumn("events", "format_id");
    await queryInterface.addColumn("events", "is_ranked", {
      type: Sequelize.BOOLEAN,
      defaultValue: false,
    });
    await queryInterface.sequelize.query(
      `UPDATE events SET is_ranked = (kind = 'tournament')`,
    );
    await queryInterface.sequelize.query(
      `ALTER TABLE events DROP CONSTRAINT IF EXISTS events_kind_known`,
    );
    await queryInterface.removeColumn("events", "kind");
  },
};
