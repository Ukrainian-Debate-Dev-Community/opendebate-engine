const express = require("express");
const router = express.Router({ mergeParams: true });
const participantController = require("../controllers/eventParticipantController");
const { allow } = require("../middleware/authMiddleware");

// inherited path /api/events/:eventId/participants
router.get("/", participantController.getEventParticipants);
router.post("/", participantController.addParticipant);
router.put(
  "/:participantId",
  allow("participants.manage"),
  participantController.updateParticipant,
);
// auth handled in the controller (organiser or self)
router.patch("/:participantId/check-in", participantController.updateCheckIn);
router.delete(
  "/:participantId",
  allow("participants.manage"),
  participantController.removeParticipant,
);
router.patch(
  "/:participantId/restore",
  allow("participants.manage"),
  participantController.restoreParticipant,
);

module.exports = router;
