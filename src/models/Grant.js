const { DataTypes } = require("sequelize");
const { ROLES } = require("../auth/permissions");

// A role a person (subject) holds: on the instance (admin), on an
// organisation (owner) or on an event (convenor, tab director,
// adjudication core). What each role may do: src/auth/permissions.js.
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
      role: { type: DataTypes.STRING(30), allowNull: false },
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
        roleFitsScope() {
          if (!(ROLES[this.scope] || []).includes(this.role)) {
            throw new Error(`A ${this.scope} grant cannot hold the role '${this.role}'.`);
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
