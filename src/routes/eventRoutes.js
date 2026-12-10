const express = require("express");
const router = express.Router();
const eventController = require("../controllers/eventController");
const organizerController = require("../controllers/organizerController");
const roundController = require("../controllers/roundController");
const feedbackController = require("../controllers/feedbackController");
const teamController = require("../controllers/teamController");
const standingsController = require("../controllers/standingsController");
const statsController = require("../controllers/statsController");
const eventParticipantController = require("../controllers/eventParticipantController");
const {
  verifyToken,
  allow,
} = require("../middleware/authMiddleware");

// child routers
const motionRoutes = require("./motionRoutes");
const participantRoutes = require("./eventParticipantRoutes");
const organizerRoutes = require("./organizerRoutes");
const conflictRoutes = require("./conflictRoutes");
const feedbackQuestionRoutes = require("./feedbackQuestionRoutes");

// public listing — registered before verifyToken so it stays unauthenticated
router.get("/", eventController.listPublicEvents);

router.use(verifyToken);

// pass the eventId down
router.use("/:eventId/motions", motionRoutes);
router.use("/:eventId/participants", participantRoutes);
router.use("/:eventId/organizers", organizerRoutes);
router.use("/:eventId/conflicts", conflictRoutes);
router.use("/:eventId/feedback-questions", feedbackQuestionRoutes);

router.get("/:eventId/access", eventController.checkEventAccess);

// the event's roles (grants): convenor, tab director, adjudication core
router.get("/:eventId/roles", organizerController.getEventRoles);
router.post("/:eventId/roles", allow("roles.grant"), organizerController.addEventRole);
router.delete(
  "/:eventId/roles/:targetUserId/:role",
  allow("roles.grant"),
  organizerController.removeEventRole,
);

// creating round and reading all
router.get("/:eventId/rounds", roundController.getEventRounds);
router.post("/:eventId/rounds", allow("event.manage"), roundController.createRound);

// release all rounds
router.patch(
  "/:eventId/rounds/release-all",
  allow("results.confirm"),
  roundController.releaseAllRounds,
);

// get all feedback entries
router.get(
  "/:eventId/feedback",
  allow("feedback.manage"),
  feedbackController.getEventFeedback,
);

// bulk elimination (team and participants)
router.patch(
  "/:eventId/eliminations",
  allow("participants.manage"),
  eventParticipantController.updateEliminations,
);

// bulk check-in (participants)
router.patch(
  "/:eventId/check-ins",
  allow("participants.manage"),
  eventParticipantController.updateCheckIns,
);

// get speaker/team standings
router.get("/:eventId/standings/teams", standingsController.getTeamStandings);
router.get(
  "/:eventId/standings/speakers",
  standingsController.getSpeakerStandings,
);

// calculated
router.get(
  "/:eventId/standings/calculated/teams",
  standingsController.getCalculatedTeamStandings,
);
router.get(
  "/:eventId/standings/calculated/speakers",
  standingsController.getCalculatedSpeakerStandings,
);

// statistics (read-auth like standings)
router.get("/:eventId/stats/speakers", statsController.getSpeakerStats);
router.get("/:eventId/stats/teams", statsController.getTeamStats);
router.get("/:eventId/stats/adjudicators", statsController.getAdjudicatorStats);

// teams
router.get("/:eventId/teams", teamController.getEventTeams);
router.get(
  "/:eventId/teams/auto-generate",
  allow("participants.manage"),
  teamController.generateRandomTeams,
);
router.post("/:eventId/teams", allow("participants.manage"), teamController.createTeam);
router.put(
  "/:eventId/teams/:teamId",
  allow("participants.manage"),
  teamController.updateTeam,
);
router.delete(
  "/:eventId/teams/:teamId",
  allow("participants.manage"),
  teamController.deleteTeam,
);
router.patch(
  "/:eventId/teams/:teamId/restore",
  allow("participants.manage"),
  teamController.restoreTeam,
);

// event CRUD
router.get(
  "/organisation/:organisationId",
  eventController.getOrganisationEvents,
);
// the whole state of an event for one page: event, round, participants, rooms
router.get("/:eventId/state", eventController.getEventState);
// registered after /organisation/:organisationId so that literal path wins
router.get("/:eventId", eventController.getEventById);
router.post("/:organisationId", allow("event.create"), eventController.createEvent);
router.put("/:eventId", allow("event.manage"), eventController.updateEvent);
router.delete("/:eventId", allow("event.manage"), eventController.deleteEvent);
router.patch(
  "/:eventId/restore",
  allow("event.manage"),
  eventController.restoreEvent,
);

module.exports = router;
