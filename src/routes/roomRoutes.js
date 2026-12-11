const express = require("express");
const router = express.Router();
const roomController = require("../controllers/roomController");
const scoreController = require("../controllers/scoreController");
const feedbackController = require("../controllers/feedbackController");
const {
  verifyToken,
  allow,
  allowChairOr,
} = require("../middleware/authMiddleware");

router.use(verifyToken);

// any user can submit the feedback
router.post("/:roomId/feedback", feedbackController.submitFeedback);

router.delete("/:roomId", allow("draw.manage"), roomController.deleteRoom);
router.patch("/:roomId/restore", allow("draw.manage"), roomController.restoreRoom);
router.post("/:roomId/scores", allowChairOr("ballot.submit"), scoreController.submitScores);
// the adjudicator sets this room's motion (chair; owner/organiser fall-through)
router.post("/:roomId/motion", allowChairOr("motions.manage"), roomController.setRoomMotion);
// ...and moves or clears when the room's prep ends
router.patch("/:roomId/prep", allowChairOr("motions.manage"), roomController.setRoomPrep);
router.patch("/:roomId/confirm", allow("results.confirm"), scoreController.confirmRoom);
router.patch(
  "/:roomId/unconfirm",
  allow("results.confirm"),
  scoreController.unconfirmRoom,
);

module.exports = router;
