"use strict";

// Indexes for the columns every read and write filters or joins on.
// PostgreSQL does not index foreign keys by itself, and until now only
// eight indexes existed besides the primary keys: a round's rooms, an
// event's participants, a room's adjudicators, speakers and scores, a
// person's events all read whole tables. Plain indexes only - nothing
// unique, so this cannot fail on existing rows and changes no behaviour.
// rounds, teams and feedback_questions get a plain event_id index too:
// their existing ones are partial (archived_at IS NULL) and do not serve
// queries that read archived rows as well.
const INDEXES = [
  ["owners", ["user_id", "organisation_id"]],
  ["owners", ["organisation_id"]],
  ["events", ["organisation_id", "status"]],
  ["organizers", ["user_id", "event_id"]],
  ["organizers", ["event_id"]],
  ["event_participants", ["event_id"]],
  ["event_participants", ["user_id", "role"]],
  ["rounds", ["event_id"]],
  ["motions", ["event_id"]],
  ["teams", ["event_id"]],
  ["team_members", ["team_id"]],
  ["team_members", ["participant_id"]],
  ["rooms", ["round_id", "status"]],
  ["rooms", ["format_id"]],
  ["rooms", ["motion_id"]],
  ["room_teams", ["team_id"]],
  ["room_adjudicators", ["room_id", "role"]],
  ["room_adjudicators", ["participant_id"]],
  ["room_speakers", ["room_team_id"]],
  ["room_speakers", ["participant_id"]],
  ["scores", ["room_speaker_id"]],
  ["scores", ["room_adjudicator_id"]],
  ["feedbacks", ["room_id"]],
  ["feedbacks", ["adjudicator_id"]],
  ["feedbacks", ["issuer_participant_id"]],
  ["feedbacks", ["issuer_team_id"]],
  ["feedback_questions", ["event_id"]],
  ["feedback_answers", ["question_id"]],
  ["conflicts", ["event_id"]],
  ["conflicts", ["issuer_participant_id"]],
  ["conflicts", ["target_participant_id"]],
  ["conflicts", ["target_team_id"]],
];

const nameOf = (table, columns) => `idx_${table}_${columns.join("_")}`;

module.exports = {
  INDEXES,

  async up(queryInterface) {
    for (const [table, columns] of INDEXES) {
      const name = nameOf(table, columns);
      const cols = columns.map((c) => `"${c}"`).join(", ");
      await queryInterface.sequelize.query(
        `CREATE INDEX IF NOT EXISTS "${name}" ON "${table}" (${cols})`,
      );
    }
  },

  async down(queryInterface) {
    for (const [table, columns] of INDEXES) {
      await queryInterface.sequelize.query(
        `DROP INDEX IF EXISTS "${nameOf(table, columns)}"`,
      );
    }
  },
};
