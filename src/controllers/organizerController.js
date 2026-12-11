const { Grant, User, Event } = require("../models");
const AppError = require("../utils/AppError");
const { ROLES } = require("../auth/permissions");

// An event's roles are its event grants: tab director (runs the event)
// and adjudication core (src/auth/permissions.js says what each may do).
// /events/:eventId/roles grants and revokes either;
// /events/:eventId/organizers is the older name for tab directors.

const asRole = (grant) => ({
  id: grant.id,
  event_id: grant.scope_id,
  user_id: grant.subject,
  role: grant.role,
  User: grant.User ? { id: grant.User.id, username: grant.User.username } : null,
});

const listRoles = async (eventId, where = {}) =>
  (
    await Grant.findAll({
      where: { scope: "event", scope_id: Number(eventId), ...where },
      include: [{ model: User, attributes: ["id", "username"] }],
      order: [["id", "ASC"]],
    })
  ).map(asRole);

// a role in a running or coming event, for a person who exists
const grantRole = async (eventId, targetUserId, role) => {
  if (!targetUserId) throw new AppError("Please provide a targetUserId.", 400);
  if (!ROLES.event.includes(role)) {
    throw new AppError(`Unknown event role: ${ROLES.event.join(", ")}.`, 400);
  }

  const event = await Event.findByPk(eventId);
  if (!event || event.status == "completed") throw new AppError("Event not found.", 404);

  const user = await User.findByPk(targetUserId);
  if (!user || user.is_deleted) throw new AppError("User not found.", 404);

  const where = { scope: "event", scope_id: Number(eventId), subject: targetUserId, role };
  if (await Grant.findOne({ where })) {
    throw new AppError(`This user already holds the ${role} role in this event.`, 409);
  }
  return asRole(await Grant.create(where));
};

const revokeRole = async (eventId, targetUserId, role) => {
  const deleted = await Grant.destroy({
    where: { scope: "event", scope_id: Number(eventId), subject: targetUserId, role },
  });
  if (deleted === 0) {
    throw new AppError(`This user does not hold the ${role} role in this event.`, 404);
  }
};

// GET /events/:eventId/roles[?role=]
const getEventRoles = async (req, res, next) => {
  try {
    const where = req.query.role ? { role: req.query.role } : {};
    res.status(200).json({ status: "success", data: await listRoles(req.params.eventId, where) });
  } catch (error) {
    next(error);
  }
};

// POST /events/:eventId/roles { targetUserId, role }
const addEventRole = async (req, res, next) => {
  try {
    const data = await grantRole(req.params.eventId, req.body.targetUserId, req.body.role);
    res.status(201).json({ status: "success", message: "Role granted.", data });
  } catch (error) {
    next(error);
  }
};

// DELETE /events/:eventId/roles/:targetUserId/:role
const removeEventRole = async (req, res, next) => {
  try {
    const { eventId, targetUserId, role } = req.params;
    await revokeRole(eventId, targetUserId, role);
    res.status(200).json({ status: "success", message: "Role revoked." });
  } catch (error) {
    next(error);
  }
};

// the older organizer routes: tab directors
const getEventOrganizers = async (req, res, next) => {
  try {
    res.status(200).json({
      status: "success",
      data: await listRoles(req.params.eventId, { role: "tab_director" }),
    });
  } catch (error) {
    next(error);
  }
};

const addOrganizer = async (req, res, next) => {
  try {
    const data = await grantRole(req.params.eventId, req.body.targetUserId, "tab_director");
    res.status(201).json({
      status: "success",
      message: "Organiser role granted successfully.",
      data,
    });
  } catch (error) {
    if (error.statusCode === 409) {
      return next(new AppError("This user is already an organiser for this event.", 409));
    }
    next(error);
  }
};

const removeOrganizer = async (req, res, next) => {
  try {
    await revokeRole(req.params.eventId, req.params.targetUserId, "tab_director");
    res.status(200).json({ status: "success", message: "Organiser role revoked successfully." });
  } catch (error) {
    if (error.statusCode === 404) {
      return next(new AppError("This user is not an organiser for this event.", 404));
    }
    next(error);
  }
};

module.exports = {
  getEventRoles,
  addEventRole,
  removeEventRole,
  getEventOrganizers,
  addOrganizer,
  removeOrganizer,
};
