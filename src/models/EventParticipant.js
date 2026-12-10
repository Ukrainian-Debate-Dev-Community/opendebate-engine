const { DataTypes, Op } = require("sequelize");

module.exports = (sequelize) => {
  const EventParticipant = sequelize.define(
    "EventParticipant",
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      event_id: { type: DataTypes.INTEGER, allowNull: false },
      user_id: { type: DataTypes.INTEGER, allowNull: true }, // Nullable for guests
      display_name: { type: DataTypes.STRING(120), allowNull: false },
      role: {
        type: DataTypes.STRING(20),
        allowNull: false,
        validate: { isIn: [["speaker", "adjudicator"]] },
      },
      is_eliminated: { type: DataTypes.BOOLEAN, defaultValue: false },
      checked_in: { type: DataTypes.BOOLEAN, defaultValue: false },
      // the club the person represents at this event; null: independent
      organisation_id: { type: DataTypes.INTEGER, allowNull: true },
      claim_token_hash: { type: DataTypes.STRING(255), allowNull: true },
      claim_token_used_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: "event_participants",
      paranoid: true,
      deletedAt: "archived_at",
      timestamps: true,
      createdAt: "created_at",
      updatedAt: "updated_at",
      // one live place per person per event (guests' places have no user_id)
      indexes: [
        {
          name: "unique_live_participant_per_event",
          unique: true,
          fields: ["event_id", "user_id"],
          where: { user_id: { [Op.ne]: null }, archived_at: null },
        },
      ],
    },
  );

  // the guest claim hash never leaves the engine, whichever endpoint
  // serialises the participant
  EventParticipant.prototype.toJSON = function () {
    const values = { ...this.get({ plain: true }) };
    delete values.claim_token_hash;
    return values;
  };

  EventParticipant.associate = (models) => {
    EventParticipant.belongsTo(models.Event, { foreignKey: "event_id" });
    EventParticipant.belongsTo(models.User, { foreignKey: "user_id" });
    EventParticipant.belongsTo(models.Organisation, { foreignKey: "organisation_id" });
    EventParticipant.hasMany(models.TeamMember, {
      foreignKey: "participant_id",
      onDelete: "CASCADE",
    });
    EventParticipant.hasMany(models.RoomAdjudicator, {
      foreignKey: "participant_id",
      onDelete: "CASCADE",
    });
    EventParticipant.hasMany(models.RoomSpeaker, {
      foreignKey: "participant_id",
      onDelete: "CASCADE",
    });

    EventParticipant.hasMany(models.Conflict, {
      as: "IssuedConflicts",
      foreignKey: "issuer_participant_id",
      onDelete: "CASCADE",
    });

    EventParticipant.hasMany(models.Conflict, {
      as: "TargetedConflicts",
      foreignKey: "target_participant_id",
      onDelete: "CASCADE",
    });
  };

  return EventParticipant;
};
