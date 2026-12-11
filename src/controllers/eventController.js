const { Op } = require("sequelize");
const { Event, Organisation, Round, EventParticipant, Format } = require("../models");
const AppError = require("../utils/AppError");
const { paginate } = require("../utils/pagination");
const { destroyOrArchive, restoreRecord } = require("../utils/lifecycle");
const { roundRooms } = require("../utils/roundRooms");

// rating an event (is_ranked) is an admin's decision, never the event's own
const requireAdminToRate = async (user) => {
  const { isAdmin } = require("../middleware/authMiddleware");
  if (!(await isAdmin(user))) {
    throw new AppError("Only an admin can set whether an event is rated (is_ranked).", 403);
  }
};

// a format from a request body by its code (BP, AUS, ...): its id, else 400
const formatIdOf = async (code) => {
  const format = await Format.findOne({ where: { code: String(code) } });
  if (!format) throw new AppError(`Unknown format '${code}'.`, 400);
  return format.id;
};

const checkEventAccess = async (req, res, next) => {
  try {
    // what the person holds here: roles, and every action they may take
    const { held } = require("../middleware/authMiddleware");
    const { effectiveActions } = require("../auth/permissions");
    const holding = await held(req.user, { eventId: req.params.eventId });
    const actions = effectiveActions(holding);

    res.status(200).json({
      status: "success",
      data: {
        isPrivileged: holding.roles.length > 0 || actions.length > 0,
        roles: holding.roles,
        actions,
      },
    });
  } catch (error) {
    next(error);
  }
};

const createEvent = async (req, res, next) => {
  try {
    const { name, start_date, end_date, is_ranked, format } = req.body;
    const organisation_id = req.params.organisationId;
    if (is_ranked) await requireAdminToRate(req.user);

    if (!name || !organisation_id) {
      throw new AppError("Please provide a name and an organisation_id.", 400);
    }

    const newEvent = await Event.create({
      organisation_id,
      name,
      start_date: start_date || null,
      end_date: end_date || null,
      status: "scheduled",
      is_ranked: is_ranked || false,
      format_id: format === undefined || format === null ? null : await formatIdOf(format),
    });

    res.status(201).json({ status: "success", data: newEvent });
  } catch (error) {
    next(error);
  }
};

// unauthenticated listing — opt-in ?limit/?page pagination like every
// other list endpoint (omitting limit returns the complete list)
const listPublicEvents = async (req, res, next) => {
  try {
    const { status, from, to } = req.query;

    if (status && !["scheduled", "in_progress", "completed"].includes(status)) {
      throw new AppError("Invalid status state.", 400);
    }

    const where = {};
    if (status) where.status = status;

    const startDateRange = {};
    if (from) {
      const fromDate = new Date(from);
      if (isNaN(fromDate.getTime())) {
        throw new AppError("Invalid from date.", 400);
      }
      startDateRange[Op.gte] = fromDate;
    }
    if (to) {
      const toDate = new Date(to);
      if (isNaN(toDate.getTime())) {
        throw new AppError("Invalid to date.", 400);
      }
      startDateRange[Op.lte] = toDate;
    }
    if (from || to) where.start_date = startDateRange;

    const events = await Event.findAll({
      where,
      attributes: [
        "id",
        "name",
        "start_date",
        "end_date",
        "status",
        "is_ranked",
        "format_id",
      ],
      include: [{ model: Organisation, attributes: ["id", "name"] }],
      order: [["id", "ASC"]],
      ...paginate(req.query),
    });

    res.status(200).json({ status: "success", data: events });
  } catch (error) {
    next(error);
  }
};

const getOrganisationEvents = async (req, res, next) => {
  try {
    const includeArchived = req.query.include_archived === "true";
    const events = await Event.findAll({
      where: { organisation_id: req.params.organisationId },
      paranoid: !includeArchived,
      order: [["id", "ASC"]],
      ...paginate(req.query),
    });

    res.status(200).json({ status: "success", data: events });
  } catch (error) {
    next(error);
  }
};

const getEventById = async (req, res, next) => {
  try {
    const event = await Event.findByPk(req.params.eventId);
    if (!event) throw new AppError("Event not found.", 404);

    res.status(200).json({ status: "success", data: event });
  } catch (error) {
    next(error);
  }
};

const updateEvent = async (req, res, next) => {
  try {
    const { name, start_date, end_date, status, is_ranked, format } = req.body;
    const event = await Event.findByPk(req.params.eventId);

    if (!event) throw new AppError("Event not found.", 404);

    if (status && !["scheduled", "in_progress", "completed"].includes(status)) {
      throw new AppError("Invalid status state.", 400);
    }

    event.name = name !== undefined ? name : event.name;
    event.start_date = start_date !== undefined ? start_date : event.start_date;
    event.end_date = end_date !== undefined ? end_date : event.end_date;
    if (status) event.status = status;
    if (is_ranked !== undefined && Boolean(is_ranked) !== event.is_ranked) {
      await requireAdminToRate(req.user);
      event.is_ranked = is_ranked;
    }
    if (format !== undefined) event.format_id = format === null ? null : await formatIdOf(format);

    await event.save();
    res.status(200).json({ status: "success", data: event });
  } catch (error) {
    next(error);
  }
};

const deleteEvent = async (req, res, next) => {
  try {
    const event = await Event.findByPk(req.params.eventId, {
      paranoid: false,
    });
    if (!event) throw new AppError("Event not found.", 404);

    const outcome = await destroyOrArchive(event, req);
    res.status(200).json({
      status: "success",
      message: `Event ${outcome} successfully.`,
    });
  } catch (error) {
    next(error);
  }
};

const restoreEvent = async (req, res, next) => {
  try {
    const event = await restoreRecord(Event, { id: req.params.eventId });
    res.status(200).json({ status: "success", data: event });
  } catch (error) {
    next(error);
  }
};

// An event's whole state in one call - the event, one round (?round=
// sequence, default 1), its participants and that round's rooms - in the
// same shapes as GET /events/:id, /events/:id/rounds,
// /events/:id/participants and /rounds/:id/rooms, which a client would
// otherwise call one after another for every page.
const getEventState = async (req, res, next) => {
  try {
    const eventId = req.params.eventId;
    const sequence = parseInt(req.query.round, 10) || 1;

    const event = await Event.findByPk(eventId);
    if (!event) throw new AppError("Event not found.", 404);

    const [round, participants] = await Promise.all([
      Round.findOne({ where: { event_id: eventId, sequence } }),
      EventParticipant.findAll({
        where: { event_id: eventId },
        attributes: { exclude: ["claim_token_hash"] }, // no tokens
        order: [["id", "ASC"]],
      }),
    ]);
    if (!round) throw new AppError("Round not found.", 404);

    const rooms = await roundRooms(round.id);

    res.status(200).json({
      status: "success",
      data: { event, round, participants, rooms },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  checkEventAccess,
  createEvent,
  listPublicEvents,
  getOrganisationEvents,
  getEventById,
  getEventState,
  updateEvent,
  deleteEvent,
  restoreEvent,
};
