const {
  Room,
  RoomTeam,
  RoomSpeaker,
  RoomAdjudicator,
  EventParticipant,
  Format,
  Team,
  Motion,
  Score,
} = require("../models");

// A round's rooms with everything a draw or a ballot needs: format,
// motion, adjudicators, teams, speakers and their scores. Each list
// under a room loads in its own query (`separate`): one joined query
// would return adjudicators x teams x speakers x scores rows per room.
const roundRooms = (roundId) =>
  Room.findAll({
    where: { round_id: roundId },
    order: [["id", "ASC"]],
    include: [
      { model: Format, attributes: ["name", "code"], paranoid: false },
      {
        model: Motion,
        // created_at rides along so clients can show the prep clock
        attributes: [
          "id",
          "motion_text",
          "infoslide",
          "keyword",
          "is_released",
          "created_at",
        ],
        paranoid: false,
      },
      {
        model: RoomAdjudicator,
        separate: true,
        order: [["id", "ASC"]],
        attributes: ["id", "role", "room_id"],
        include: [
          {
            model: EventParticipant,
            paranoid: false,
            attributes: ["id", "display_name", "user_id"],
          },
        ],
      },
      {
        model: RoomTeam,
        separate: true,
        order: [["position", "ASC"]],
        attributes: ["id", "position", "rank", "room_id"],
        include: [
          {
            model: Team,
            attributes: ["id", "name", "is_temporary"],
            paranoid: false,
          },
          {
            model: RoomSpeaker,
            separate: true,
            order: [["id", "ASC"]],
            attributes: ["id", "rank", "is_iron", "room_team_id"],
            include: [
              {
                model: EventParticipant,
                attributes: ["id", "display_name"],
                paranoid: false,
              },
              // submitted score values ride along like ranks do, so
              // a gateway can prefill a ballot correction form
              {
                model: Score,
                separate: true,
                order: [["id", "ASC"]],
                attributes: ["value", "room_speaker_id"],
              },
            ],
          },
        ],
      },
    ],
  });

module.exports = { roundRooms };
