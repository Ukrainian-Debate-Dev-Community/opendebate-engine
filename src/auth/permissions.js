// The permission matrix: who may do what in a debate. One fixed table,
// the same on every engine instance - the "certified" part of the
// engine. A client decides who holds which role (it grants them); the
// engine decides what a role allows.
//
// Roles by scope:
// - instance: admin - may do everything on this instance
// - organisation: owner - everything in the organisation's events
// - event: tab_director (runs the event: settings, rounds, people, draw,
//   ballots, results, roles), adjudication_core (adjudicators, motions,
//   feedback)
// Room roles come from debate data, not grants: a room's chair submits
// its ballot and sets its motion (src/middleware/authMiddleware.js).
//
// Admin only, whatever the grants: rating an event (is_ranked),
// formats, owners, merging people.

const ROLES = {
  instance: ["admin"],
  organisation: ["owner"],
  event: ["tab_director", "adjudication_core"],
};

const ACTIONS = {
  // open an event in an organisation
  "event.create": ["owner"],
  // edit, archive or restore the event; its rounds
  "event.manage": ["owner", "tab_director"],
  // participants, teams, conflicts, check-in, eliminations
  "participants.manage": ["owner", "tab_director"],
  // rooms and allocation
  "draw.manage": ["owner", "tab_director", "adjudication_core"],
  // motions: set and release
  "motions.manage": ["owner", "tab_director", "adjudication_core"],
  // a ballot in any room (a room's chair may in their own)
  "ballot.submit": ["owner", "tab_director"],
  // confirm or unconfirm a room's results
  "results.confirm": ["owner", "tab_director"],
  // feedback questions; reading all feedback
  "feedback.manage": ["owner", "tab_director", "adjudication_core"],
  // hidden rounds, unreleased motions
  "hidden.view": ["owner", "tab_director", "adjudication_core"],
  // grant and revoke event roles
  "roles.grant": ["owner", "tab_director"],
  // edit the organisation itself
  "organisation.manage": ["owner"],
};

// whether these roles allow the action
const allows = (roles, action) => {
  const allowed = ACTIONS[action];
  if (!allowed) throw new Error(`Unknown action '${action}'.`);
  return roles.includes("admin") || roles.some((role) => allowed.includes(role));
};

module.exports = { ROLES, ACTIONS, allows };
