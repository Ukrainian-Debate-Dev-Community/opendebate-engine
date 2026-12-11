const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const Organisation = sequelize.define(
    "Organisation",
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      name: { type: DataTypes.STRING(120), allowNull: false },
      type: {
        type: DataTypes.STRING(20),
        defaultValue: "personal",
        validate: { isIn: [["academic", "personal"]] },
      },
      status: {
        type: DataTypes.STRING(20),
        defaultValue: "active",
        validate: { isIn: [["active", "inactive"]] },
      },
      online: { type: DataTypes.BOOLEAN, defaultValue: false },
      link: { type: DataTypes.STRING(255), allowNull: true },
    },
    {
      tableName: "organisations",
      paranoid: true,
      deletedAt: "archived_at",
      timestamps: true,
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  );

  Organisation.associate = (models) => {
    // its owners: the owner grants on it
    Organisation.belongsToMany(models.User, {
      through: { model: models.Grant, scope: { scope: "organisation", role: "owner" }, unique: false },
      as: "Owners",
      foreignKey: "scope_id",
      otherKey: "subject",
      constraints: false,
    });
    Organisation.hasMany(models.Event, {
      foreignKey: "organisation_id",
      onDelete: "RESTRICT",
    });
  };

  return Organisation;
};
