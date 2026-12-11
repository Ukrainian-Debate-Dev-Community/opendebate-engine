const express = require("express");
const router = express.Router({ mergeParams: true });
const feedbackQuestionController = require("../controllers/feedbackQuestionController");
const { allow } = require("../middleware/authMiddleware");

// inherited path /api/events/:eventId/feedback-questions
// anyone signed in reads the form; the event's owners/organisers edit it
router.get("/", feedbackQuestionController.getQuestions);
router.post("/", allow("feedback.manage"), feedbackQuestionController.createQuestion);
router.patch(
  "/:questionId",
  allow("feedback.manage"),
  feedbackQuestionController.updateQuestion,
);
router.delete(
  "/:questionId",
  allow("feedback.manage"),
  feedbackQuestionController.deleteQuestion,
);

module.exports = router;
