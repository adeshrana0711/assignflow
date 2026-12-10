import express from "express";
import { protect, professorOnly } from "../middlewares/auth.middleware.js";
import {
  getCreateForm,
  createInterview,
  listInterviews,
  getResults,
  getSessionDetail,
  overrideMarks,
  toggleInterview,
} from "../controllers/interview.professor.controller.js";

const router = express.Router();
router.use(protect, professorOnly);

router.get("/", listInterviews);
router.get("/form-data", getCreateForm);
router.post("/", createInterview);

// keep "sessions" routes before "/:id"
router.get("/sessions/:sid", getSessionDetail);
router.post("/sessions/:sid/marks", overrideMarks);

router.get("/:id", getResults);
router.post("/:id/toggle", toggleInterview);

export default router;