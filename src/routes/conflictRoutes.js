const express = require("express");
const router = express.Router({ mergeParams: true });
const conflictController = require("../controllers/conflictController");
const {
  verifyToken,
  allow,
} = require("../middleware/authMiddleware");

router.use(verifyToken);
router.use(allow("participants.manage"));

router.route("/").get(conflictController.getEventConflicts);
router.route("/").post(conflictController.createConflict);

router.route("/:conflictId").delete(conflictController.deleteConflict);
router.patch("/:conflictId/restore", conflictController.restoreConflict);

module.exports = router;
