const express = require("express");
const router = express.Router();
const roomController = require("../controllers/roomController");
const roundController = require("../controllers/roundController");
const {
  verifyToken,
  allow,
} = require("../middleware/authMiddleware");

router.use(verifyToken);

// rounds
router.get("/:roundId", roundController.getRoundById);
router.put("/:roundId", allow("event.manage"), roundController.updateRound);
router.delete("/:roundId", allow("event.manage"), roundController.deleteRound);
router.patch(
  "/:roundId/restore",
  allow("event.manage"),
  roundController.restoreRound,
);

// rooms
router.get("/:roundId/rooms", roomController.getRoundRooms);
router.post("/:roundId/rooms", allow("draw.manage"), roomController.createRoom);

module.exports = router;
