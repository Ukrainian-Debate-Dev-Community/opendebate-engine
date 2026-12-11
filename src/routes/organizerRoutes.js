const express = require("express");
const router = express.Router({ mergeParams: true });
const organizerController = require("../controllers/organizerController");
const { allow } = require("../middleware/authMiddleware");

// inherited path /api/events/:eventId/organizers
router.get("/", organizerController.getEventOrganizers);

router.post("/", allow("roles.grant"), organizerController.addOrganizer);
router.delete(
  "/:targetUserId",
  allow("roles.grant"),
  organizerController.removeOrganizer,
);

module.exports = router;
