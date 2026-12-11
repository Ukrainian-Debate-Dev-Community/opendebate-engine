const express = require("express");
const router = express.Router();
const userController = require("../controllers/userController");
const statsController = require("../controllers/statsController");
const participantController = require("../controllers/eventParticipantController");
const { verifyToken } = require("../middleware/authMiddleware");

// a person is the client's user id: no register, login or account here
router.use(verifyToken);

// the signed-in person's events (?when=upcoming|past)
router.get("/events", userController.getUserEvents);

// stats and identity
router.get("/:id/stats", statsController.getUserStats);
router.post(
  "/claim-participant/:participantId",
  participantController.claimIdentity,
);

module.exports = router;
