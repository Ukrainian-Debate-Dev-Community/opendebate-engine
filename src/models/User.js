const { DataTypes } = require("sequelize");

module.exports = (sequelize) => {
  const User = sequelize.define(
    "User",
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      username: { type: DataTypes.STRING(64), allowNull: false },
      password: { type: DataTypes.STRING(255), allowNull: false },
      is_deleted: { type: DataTypes.BOOLEAN, defaultValue: false },
    },
    {
      tableName: "users",
      timestamps: true,
      createdAt: "created_at",
      updatedAt: "updated_at",
      indexes: [
        { unique: true, fields: ["username"] },
        {
          name: "idx_active_users",
          fields: ["id", "username"],
          where: { is_deleted: false },
        },
      ],
    },
  );

  User.associate = (models) => {
    // the person's roles (src/auth/permissions.js)
    User.hasMany(models.Grant, { foreignKey: "subject", constraints: false });
    User.hasMany(models.EventParticipant, {
      foreignKey: "user_id",
      onDelete: "SET NULL", // will become "guest"
    });
  };

  return User;
};
