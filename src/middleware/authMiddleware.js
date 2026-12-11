const jwt = require("jsonwebtoken");
const { Op } = require("sequelize");
const {
  User,
  Room,
  Round,
  Team,
  Motion,
  Grant,
  RoomAdjudicator,
  EventParticipant,
  sequelize,
} = require("../models");
const AppError = require("../utils/AppError");
const { allows } = require("../auth/permissions");

// base Authenticator
const verifyToken = async (req, res, next) => {
  try {
    let token;
    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith("Bearer")
    ) {
      token = req.headers.authorization.split(" ")[1];
    }

    if (!token) {
      throw new AppError(
        "You are not logged in. Please provide a valid token.",
        401,
      );
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const currentUser = await User.findByPk(decoded.id);
    if (!currentUser || currentUser.is_deleted) {
      throw new AppError(
        "The user belonging to this token no longer exists.",
        401,
      );
    }

    // trust the `isAdmin` claim from the token; admin grant/revoke must re-issue.
    req.user = currentUser;
    req.user.isAdmin = !!decoded.isAdmin;

    next();
  } catch (error) {
    if (error.name === "TokenExpiredError") {
      return next(new AppError("Session expired. Please log in again.", 401));
    }
    if (error.name === "JsonWebTokenError") {
      return next(new AppError("Invalid authentication token.", 401));
    }
    next(error);
  }
};

// an admin: the client's admin claim, or an instance admin grant
const isAdmin = async (user) => {
  if (user.isAdmin) return true;
  const grant = await Grant.findOne({
    where: { subject: user.id, scope: "instance", role: "admin" },
    attributes: ["id"],
  });
  if (grant) user.isAdmin = true;
  return Boolean(grant);
};

// Admin strict
const restrictToAdmin = async (req, res, next) => {
  try {
    if (await isAdmin(req.user)) return next();
    throw new AppError(
      "You do not have permission to perform this action. Admin required.",
      403,
    );
  } catch (error) {
    next(error);
  }
};

// shared resolver — walks the available route params to the owning event.
// Memoised on `req` so a request that passes through multiple guards only pays once.
const resolveEventId = async (req) => {
  if (req._resolvedEventId !== undefined) return req._resolvedEventId;

  let eventId = req.params.eventId ? Number(req.params.eventId) : null;

  if (!eventId && req.params.roomId) {
    const room = await Room.findByPk(req.params.roomId, {
      include: [{ model: Round, paranoid: false }],
      paranoid: false,
    });
    if (!room) throw new AppError("Room not found.", 404);
    eventId = room.Round.event_id;
  } else if (!eventId && req.params.teamId) {
    const team = await Team.findByPk(req.params.teamId, { paranoid: false });
    if (!team) throw new AppError("Team not found.", 404);
    eventId = team.event_id;
  } else if (!eventId && req.params.roundId) {
    const round = await Round.findByPk(req.params.roundId, { paranoid: false });
    if (!round) throw new AppError("Round not found.", 404);
    eventId = round.event_id;
  } else if (!eventId && req.params.motionId) {
    const motion = await Motion.findByPk(req.params.motionId, { paranoid: false });
    if (!motion) throw new AppError("Motion not found.", 404);
    eventId = motion.event_id;
  } else if (!eventId && req.params.participantId) {
    const participant = await EventParticipant.findByPk(
      req.params.participantId,
      { paranoid: false },
    );
    if (!participant) throw new AppError("Participant not found.", 404);
    eventId = participant.event_id;
  }

  req._resolvedEventId = eventId;
  return eventId;
};

// What a person holds here - roles and actions from their event,
// organisation and instance grants - in one indexed query. null when the
// event (or organisation) does not exist; archived ones count.
const HELD = `
  SELECT
    ARRAY(SELECT g.role FROM grants g WHERE g.role IS NOT NULL AND ##) AS roles,
    ARRAY(SELECT g.action FROM grants g WHERE g.action IS NOT NULL AND ##) AS actions`;

const heldOnEvent = async (subject, eventId) => {
  const where = `g.subject = :subject AND (
    g.scope = 'instance'
    OR (g.scope = 'organisation' AND g.scope_id = e.organisation_id)
    OR (g.scope = 'event' AND g.scope_id = e.id))`;
  const [rows] = await sequelize.query(
    `${HELD.replaceAll("##", where)} FROM events e WHERE e.id = :eventId`,
    { replacements: { subject, eventId } },
  );
  return rows.length ? rows[0] : null;
};

const heldOnOrganisation = async (subject, organisationId) => {
  const where = `g.subject = :subject AND (
    g.scope = 'instance'
    OR (g.scope = 'organisation' AND g.scope_id = o.id))`;
  const [rows] = await sequelize.query(
    `${HELD.replaceAll("##", where)} FROM organisations o WHERE o.id = :organisationId`,
    { replacements: { subject, organisationId } },
  );
  return rows.length ? rows[0] : null;
};

// What the person holds on this event (or organisation): { roles,
// actions }; the admin claim counts as the admin role. 404 when unknown.
const held = async (user, { eventId, organisationId } = {}) => {
  const claim = user.isAdmin ? ["admin"] : [];
  if (eventId) {
    const found = await heldOnEvent(user.id, Number(eventId));
    if (found === null) throw new AppError("Event not found.", 404);
    return { roles: [...claim, ...found.roles], actions: found.actions };
  }
  if (organisationId) {
    const found = await heldOnOrganisation(user.id, Number(organisationId));
    if (found === null) throw new AppError("Organisation not found.", 404);
    return { roles: [...claim, ...found.roles], actions: found.actions };
  }
  return { roles: claim, actions: [] };
};

// May this person take the action (or see what it names) here?
const can = async (user, action, context = {}) => allows(await held(user, context), action);

// The events among `eventIds` (all in one organisation) where the person
// may take the action: all of them for an admin or an owner, else those
// their tab director role or granted actions allow. One query.
const eventsAllowing = async (user, action, organisationId, eventIds) => {
  if (eventIds.length === 0) return new Set();
  if (user.isAdmin) return new Set(eventIds);

  const grants = await Grant.findAll({
    where: {
      subject: user.id,
      [Op.or]: [
        { scope: "instance" },
        { scope: "organisation", scope_id: Number(organisationId) },
        { scope: "event", scope_id: eventIds },
      ],
    },
    attributes: ["scope", "scope_id", "role", "action"],
    raw: true,
  });

  const wide = grants.filter((g) => g.scope !== "event");
  if (wide.some((g) => allows({ roles: [g.role] }, action))) return new Set(eventIds);

  const byEvent = new Map();
  for (const g of grants.filter((g) => g.scope === "event")) {
    const h = byEvent.get(g.scope_id) || { roles: [], actions: [] };
    if (g.role) h.roles.push(g.role);
    if (g.action) h.actions.push(g.action);
    byEvent.set(g.scope_id, h);
  }
  return new Set([...byEvent].filter(([, h]) => allows(h, action)).map(([id]) => id));
};

// Route guard: the action on the route's event (found from any of its
// ids) or, on an organisation route, on the organisation.
const allow = (action) => async (req, res, next) => {
  try {
    if (req.user.isAdmin) return next();

    let context;
    if (req.params.organisationId && !req.params.eventId) {
      context = { organisationId: req.params.organisationId };
    } else {
      const eventId = await resolveEventId(req);
      if (!eventId) {
        throw new AppError("Could not determine the Event context for this route.", 400);
      }
      context = { eventId };
    }

    if (await can(req.user, action, context)) return next();
    throw new AppError(`Your role here does not allow this (${action}).`, 403);
  } catch (error) {
    next(error);
  }
};

// A room's chair, for their own room; anyone else as the action allows
// (the tab fixing a ballot when the chair cannot).
const allowChairOr = (action) => async (req, res, next) => {
  try {
    if (req.user.isAdmin) return next();

    const chairRecord = await RoomAdjudicator.findOne({
      where: { room_id: req.params.roomId, role: "chair" },
      include: [
        {
          model: EventParticipant,
          where: { user_id: req.user.id },
          required: true,
        },
      ],
    });
    if (chairRecord) return next();

    const eventId = await resolveEventId(req);
    if (await can(req.user, action, { eventId })) return next();

    throw new AppError(
      `Only the room's chair, or a role that allows it (${action}), can do this.`,
      403,
    );
  } catch (error) {
    next(error);
  }
};

module.exports = {
  verifyToken,
  restrictToAdmin,
  isAdmin,
  allow,
  allowChairOr,
  held,
  can,
  eventsAllowing,
};
