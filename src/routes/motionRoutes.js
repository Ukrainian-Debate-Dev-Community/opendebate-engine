const express = require("express");
const router = express.Router({ mergeParams: true });
const motionController = require("../controllers/motionController");
const { allow } = require("../middleware/authMiddleware");

// inherited path /api/events/:eventId/motions
router.get("/", motionController.getMotions);
router.get("/:motionId", motionController.getMotionById);

router.post("/", allow("motions.manage"), motionController.createMotion);
router.put("/:motionId", allow("motions.manage"), motionController.updateMotion);
router.delete("/:motionId", allow("motions.manage"), motionController.deleteMotion);
router.patch(
  "/:motionId/restore",
  allow("motions.manage"),
  motionController.restoreMotion,
);

module.exports = router;
