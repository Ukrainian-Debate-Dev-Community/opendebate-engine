// Who may do what in a debate: the same rules on every engine instance -
// the "certified" part of the engine. A client decides who holds what
// (it grants it); the engine decides what that allows.
//
// A grant is a role or a single action:
// - roles: admin (the instance: everything), owner (an organisation:
//   everything in it), tab_director (an event: everything in it)
// - actions: granted one by one to anyone else, per event (ACTIONS)
// A room's chair submits that room's ballot and sets its motion from the
// draw itself, without a grant (src/middleware/authMiddleware.js).
//
// What stays hidden (unreleased motions, silent rounds' results) is seen
// by those whose work needs it (SEES); nobody is granted "seeing" alone.
//
// Admin only, whatever the grants: rating an event (is_ranked), owners,
// formats, merging people.

const ROLES = {
  instance: ["admin"],
  organisation: ["owner"],
  event: ["tab_director"],
};

// the actions granted one by one, in one event
const ACTIONS = [
  "event.manage", // the event, its settings and rounds
  "participants.manage", // people, teams, conflicts, check-in
  "draw.manage", // the draw: rooms, seats, judges
  "motions.manage", // set and release motions
  "ballot.submit", // enter or fix a ballot in any room
  "results.confirm", // confirm or unconfirm results
  "feedback.manage", // feedback questions; read all feedback
  "roles.grant", // give others the actions one holds
];

// owners and admins only (no event to grant them in)
const ORGANISATION_ACTIONS = ["event.create", "organisation.manage"];

// what is hidden, and the actions whose work needs to see it
const SEES = {
  "see.motions": ["motions.manage"],
  "see.results": ["draw.manage", "ballot.submit", "results.confirm"],
};

const known = (check) =>
  ACTIONS.includes(check) || ORGANISATION_ACTIONS.includes(check) || check in SEES;

// Whether what a person holds here allows the check: `held` is
// { roles: [...], actions: [...] } from their grants on this event, its
// organisation and the instance.
const allows = ({ roles = [], actions = [] }, check) => {
  if (!known(check)) throw new Error(`Unknown action '${check}'.`);
  if (roles.includes("admin") || roles.includes("owner")) return true;
  if (ORGANISATION_ACTIONS.includes(check)) return false;
  if (roles.includes("tab_director")) return true;
  if (check in SEES) return SEES[check].some((a) => actions.includes(a));
  return actions.includes(check);
};

// every action a person holds here, as the API reports it
const effectiveActions = (held) => ACTIONS.filter((a) => allows(held, a));

module.exports = { ROLES, ACTIONS, ORGANISATION_ACTIONS, SEES, allows, effectiveActions };
