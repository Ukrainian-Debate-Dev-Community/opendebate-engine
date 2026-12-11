const { Grant, User, Event } = require("../models");
const AppError = require("../utils/AppError");
const { ACTIONS, allows } = require("../auth/permissions");
const { held } = require("../middleware/authMiddleware");

// An event's grants: the tab director role (everything in the event) or
// single actions, person by person (src/auth/permissions.js). Nobody
// grants or revokes what they do not hold themselves; the tab director
// role only by someone who runs the event as much (an admin, an owner, a
// tab director). /events/:eventId/organizers is the older name for tab
// directors.

const inEvent = (eventId) => ({ scope: "event", scope_id: Number(eventId) });

// who holds what in the event, one entry per person
const listGrants = async (eventId, where = {}) => {
  const grants = await Grant.findAll({
    where: { ...inEvent(eventId), ...where },
    include: [{ model: User, attributes: ["id", "username"] }],
    order: [["id", "ASC"]],
  });
  const people = new Map();
  for (const g of grants) {
    const person = people.get(g.subject) || {
      user_id: g.subject,
      User: g.User ? { id: g.User.id, username: g.User.username } : null,
      roles: [],
      actions: [],
    };
    if (g.role) person.roles.push(g.role);
    if (g.action) person.actions.push(g.action);
    people.set(g.subject, person);
  }
  return [...people.values()];
};

const runsTheEvent = (holding) => allows(holding, "event.manage") && holding.roles.length > 0;

// what the request asks to grant or revoke, checked against what the
// granter holds: [{ role } | { action }]
const askedFor = async (req, { role, actions }) => {
  const asked = [];
  if (role !== undefined && role !== null) {
    if (role !== "tab_director") throw new AppError("The only event role is tab_director.", 400);
    asked.push({ role });
  }
  for (const action of actions || []) {
    if (!ACTIONS.includes(action)) {
      throw new AppError(`Unknown action '${action}'. Actions: ${ACTIONS.join(", ")}.`, 400);
    }
    asked.push({ action });
  }
  if (asked.length === 0) throw new AppError("Give a role or a list of actions.", 400);

  const holding = await held(req.user, { eventId: req.params.eventId });
  for (const item of asked) {
    const mayGive = item.role ? runsTheEvent(holding) : allows(holding, item.action);
    if (!mayGive) {
      throw new AppError(
        `You cannot grant or revoke what you do not hold yourself (${item.role || item.action}).`,
        403,
      );
    }
  }
  return asked;
};

const grantTo = async (req, targetUserId, wanted) => {
  if (!targetUserId) throw new AppError("Please provide a targetUserId.", 400);
  const asked = await askedFor(req, wanted);

  const event = await Event.findByPk(req.params.eventId);
  if (!event || event.status == "completed") throw new AppError("Event not found.", 404);
  const user = await User.findByPk(targetUserId);
  if (!user || user.is_deleted) throw new AppError("User not found.", 404);

  let added = 0;
  for (const item of asked) {
    const where = { ...inEvent(event.id), subject: Number(targetUserId), ...item };
    if (!(await Grant.findOne({ where }))) {
      await Grant.create(where);
      added += 1;
    }
  }
  if (added === 0) throw new AppError("This user already holds all of that in this event.", 409);
  return (await listGrants(event.id, { subject: Number(targetUserId) }))[0];
};

const revokeFrom = async (req, targetUserId, wanted) => {
  const asked = await askedFor(req, wanted);
  let removed = 0;
  for (const item of asked) {
    removed += await Grant.destroy({
      where: { ...inEvent(req.params.eventId), subject: Number(targetUserId), ...item },
    });
  }
  if (removed === 0) throw new AppError("This user holds none of that in this event.", 404);
};

// GET /events/:eventId/grants
const getEventGrants = async (req, res, next) => {
  try {
    res.status(200).json({ status: "success", data: await listGrants(req.params.eventId) });
  } catch (error) {
    next(error);
  }
};

// POST /events/:eventId/grants { targetUserId, role: "tab_director" } or
// { targetUserId, actions: [...] }
const addEventGrants = async (req, res, next) => {
  try {
    const data = await grantTo(req, req.body.targetUserId, req.body);
    res.status(201).json({ status: "success", message: "Granted.", data });
  } catch (error) {
    next(error);
  }
};

// DELETE /events/:eventId/grants/:targetUserId[?role=tab_director][?action=...]
// - without either: everything the person holds in the event
const removeEventGrants = async (req, res, next) => {
  try {
    const { targetUserId } = req.params;
    let wanted = { role: req.query.role, actions: req.query.action ? [req.query.action] : [] };
    if (!req.query.role && !req.query.action) {
      const [person] = await listGrants(req.params.eventId, { subject: Number(targetUserId) });
      if (!person) throw new AppError("This user holds nothing in this event.", 404);
      wanted = { role: person.roles[0], actions: person.actions };
    }
    await revokeFrom(req, targetUserId, wanted);
    res.status(200).json({ status: "success", message: "Revoked." });
  } catch (error) {
    next(error);
  }
};

// the older organizer routes: tab directors
const getEventOrganizers = async (req, res, next) => {
  try {
    res.status(200).json({
      status: "success",
      data: await listGrants(req.params.eventId, { role: "tab_director" }),
    });
  } catch (error) {
    next(error);
  }
};

const addOrganizer = async (req, res, next) => {
  try {
    const data = await grantTo(req, req.body.targetUserId, { role: "tab_director" });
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
    await revokeFrom(req, req.params.targetUserId, { role: "tab_director" });
    res.status(200).json({ status: "success", message: "Organiser role revoked successfully." });
  } catch (error) {
    if (error.statusCode === 404) {
      return next(new AppError("This user is not an organiser for this event.", 404));
    }
    next(error);
  }
};

module.exports = {
  getEventGrants,
  addEventGrants,
  removeEventGrants,
  getEventOrganizers,
  addOrganizer,
  removeOrganizer,
};
