const { DataTypes } = require("sequelize");
const { ROLES, ACTIONS } = require("../auth/permissions");

// What a person (subject) holds: a role - admin on the instance, owner of
// an organisation, tab director of an event - or one action granted in an
// event. What each allows: src/auth/permissions.js.
module.exports = (sequelize) => {
  const Grant = sequelize.define(
    "Grant",
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      subject: { type: DataTypes.INTEGER, allowNull: false },
      scope: {
        type: DataTypes.STRING(20),
        allowNull: false,
        validate: { isIn: [Object.keys(ROLES)] },
      },
      scope_id: { type: DataTypes.INTEGER, allowNull: true },
      role: { type: DataTypes.STRING(30), allowNull: true },
      action: { type: DataTypes.STRING(40), allowNull: true },
    },
    {
      tableName: "grants",
      timestamps: true,
      createdAt: "created_at",
      updatedAt: "updated_at",
      indexes: [
        { name: "grants_scope", fields: ["scope", "scope_id"] },
        { name: "grants_subject", fields: ["subject"] },
      ],
      validate: {
        roleOrActionFitsScope() {
          if ((this.role == null) === (this.action == null)) {
            throw new Error("A grant holds a role or an action, not both.");
          }
          if (this.role != null && !(ROLES[this.scope] || []).includes(this.role)) {
            throw new Error(`A ${this.scope} grant cannot hold the role '${this.role}'.`);
          }
          if (this.action != null && (this.scope !== "event" || !ACTIONS.includes(this.action))) {
            throw new Error(`'${this.action}' is not an action granted in an event.`);
          }
          if ((this.scope === "instance") !== (this.scope_id == null)) {
            throw new Error("Only an instance grant has no scope_id.");
          }
        },
      },
    },
  );

  Grant.associate = (models) => {
    Grant.belongsTo(models.User, { foreignKey: "subject", constraints: false });
  };

  return Grant;
};
