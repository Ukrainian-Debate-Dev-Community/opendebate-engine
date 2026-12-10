"use strict";

// One place per person per event: a person (user_id) holds at most one
// live participation in an event. Until now only the sign-up handler
// checked it, so two quick sign-ups could both pass. Archived places and
// guests' places (user_id null) are not counted.
//
// Existing duplicates are not resolved here - a place may carry seats,
// scores and feedback. The migration stops and lists them; an operator
// archives the extra places, then runs it again.
const INDEX = "unique_live_participant_per_event";

module.exports = {
  async up(queryInterface) {
    const [duplicates] = await queryInterface.sequelize.query(`
      SELECT event_id, user_id, array_agg(id ORDER BY id) AS participant_ids
      FROM event_participants
      WHERE user_id IS NOT NULL AND archived_at IS NULL
      GROUP BY event_id, user_id
      HAVING count(*) > 1
    `);
    if (duplicates.length > 0) {
      const lines = duplicates.map(
        (d) => `  event ${d.event_id}, user ${d.user_id}: participants ${d.participant_ids.join(", ")}`,
      );
      throw new Error(
        `People with more than one live place in an event - archive the extra places first:\n${lines.join("\n")}`,
      );
    }

    await queryInterface.sequelize.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "${INDEX}" ON "event_participants" ("event_id", "user_id")
      WHERE user_id IS NOT NULL AND archived_at IS NULL
    `);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS "${INDEX}"`);
  },
};
