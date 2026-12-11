const { Event, EventParticipant } = require("../models");
const { Op } = require("sequelize");
const { paginate } = require("../utils/pagination");

const getUserEvents = async (req, res, next) => {
  try {
    const now = new Date();
    const when = req.query.when;
    const whereEvent =
      when === "upcoming"
        ? {
            status: { [Op.in]: ["scheduled", "in_progress"] },
            [Op.or]: [{ end_date: { [Op.gte]: now } }, { end_date: null }],
          }
        : when === "past"
          ? {
              [Op.or]: [{ status: "completed" }, { end_date: { [Op.lt]: now } }],
            }
          : undefined;

    const places = await EventParticipant.findAll({
      where: { user_id: req.user.id },
      attributes: ["role"],
      include: [{ model: Event, where: whereEvent, required: true }],
      order: [
        [Event, "start_date", when === "upcoming" ? "ASC" : "DESC"],
        [Event, "id", when === "upcoming" ? "ASC" : "DESC"],
      ],
      ...paginate(req.query),
    });

    res.status(200).json({
      status: "success",
      data: places.map((p) => ({ role: p.role, event: p.Event })),
    });
  } catch (error) {
    next(error);
  }
};

// The engine keeps no accounts: people are its client's user ids
// (src/auth/clientToken.js). What is left here is a person's events.
module.exports = {
  getUserEvents,
};
