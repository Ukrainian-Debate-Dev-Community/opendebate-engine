"use strict";

// Who may do what lives in one table: grants (subject, scope, scope_id,
// role or action). A row holds a role (admin, owner, tab_director) or one
// action granted in an event. It replaces admins, owners and organizers:
// - admins     -> (user, instance, -, admin)
// - owners     -> (user, organisation, organisation_id, owner)
// - organizers -> (user, event, event_id, tab_director)
// src/auth/permissions.js says what each role and action allows; one
// indexed query reads what a person holds for an event.
// A subject is the person's id; no foreign key to users, since the
// client's own user ids become the subjects later (R2.3c-2).
const ACTIONS = [
  "event.manage",
  "participants.manage",
  "draw.manage",
  "motions.manage",
  "ballot.submit",
  "results.confirm",
  "feedback.manage",
  "roles.grant",
];
// COALESCE: a check that comes out NULL would pass, and a NULL role or
// action makes the comparisons NULL - so NULL counts as a refusal
const ROLE_FITS = `COALESCE(
  (role IS NULL) <> (action IS NULL)
  AND (
    (scope = 'instance' AND scope_id IS NULL AND role = 'admin')
    OR (scope = 'organisation' AND scope_id IS NOT NULL AND role = 'owner')
    OR (scope = 'event' AND scope_id IS NOT NULL AND (
      role = 'tab_director'
      OR action IN (${ACTIONS.map((a) => `'${a}'`).join(", ")})))),
  false)`;

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("grants", {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      subject: { type: Sequelize.INTEGER, allowNull: false },
      scope: { type: Sequelize.STRING(20), allowNull: false },
      scope_id: { type: Sequelize.INTEGER, allowNull: true },
      role: { type: Sequelize.STRING(30), allowNull: true },
      action: { type: Sequelize.STRING(40), allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.NOW },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.NOW },
    });
    await queryInterface.sequelize.query(
      `ALTER TABLE grants ADD CONSTRAINT grants_role_fits CHECK (${ROLE_FITS})`,
    );
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX grants_unique ON grants (subject, scope, COALESCE(scope_id, 0), COALESCE(role, ''), COALESCE(action, ''))`,
    );
    await queryInterface.sequelize.query(`CREATE INDEX grants_scope ON grants (scope, scope_id)`);
    await queryInterface.sequelize.query(`CREATE INDEX grants_subject ON grants (subject)`);

    await queryInterface.sequelize.query(`
      INSERT INTO grants (subject, scope, scope_id, role, created_at, updated_at)
      SELECT user_id, 'instance', NULL, 'admin', COALESCE(granted_at, now()), now() FROM admins
      UNION ALL
      SELECT user_id, 'organisation', organisation_id, 'owner', COALESCE(granted_at, now()), now() FROM owners
      UNION ALL
      SELECT user_id, 'event', event_id, 'tab_director', COALESCE(granted_at, now()), now() FROM organizers
      ON CONFLICT DO NOTHING
    `);

    await queryInterface.dropTable("organizers");
    await queryInterface.dropTable("owners");
    await queryInterface.dropTable("admins");
  },

  async down(queryInterface, Sequelize) {
    const user = {
      type: Sequelize.INTEGER,
      allowNull: false,
      references: { model: "users", key: "id" },
      onDelete: "CASCADE",
    };
    await queryInterface.createTable("admins", {
      user_id: { ...user, primaryKey: true },
      granted_at: { type: Sequelize.DATE, defaultValue: Sequelize.NOW },
    });
    await queryInterface.createTable("owners", {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: user,
      organisation_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: "organisations", key: "id" },
        onDelete: "CASCADE",
      },
      granted_at: { type: Sequelize.DATE, defaultValue: Sequelize.NOW },
    });
    await queryInterface.createTable("organizers", {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      user_id: user,
      event_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: "events", key: "id" },
        onDelete: "CASCADE",
      },
      granted_at: { type: Sequelize.DATE, defaultValue: Sequelize.NOW },
    });
    // only grants that fit the old tables (and whose people still exist)
    await queryInterface.sequelize.query(`
      INSERT INTO admins (user_id, granted_at)
      SELECT DISTINCT g.subject, min(g.created_at) FROM grants g JOIN users u ON u.id = g.subject
      WHERE g.scope = 'instance' GROUP BY g.subject;
      INSERT INTO owners (user_id, organisation_id, granted_at)
      SELECT g.subject, g.scope_id, g.created_at FROM grants g
      JOIN users u ON u.id = g.subject JOIN organisations o ON o.id = g.scope_id
      WHERE g.scope = 'organisation';
      INSERT INTO organizers (user_id, event_id, granted_at)
      SELECT g.subject, g.scope_id, g.created_at FROM grants g
      JOIN users u ON u.id = g.subject JOIN events e ON e.id = g.scope_id
      WHERE g.scope = 'event' AND g.role = 'tab_director';
    `);
    await queryInterface.dropTable("grants");
  },
};
