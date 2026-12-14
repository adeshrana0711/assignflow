import express from "express";
import { protect, studentOnly } from "../middlewares/auth.middleware.js";
import {
  listInterviews,
  getInterview,
  startInterview,
  answer,
  getSessionState,
  getVideoSignature,
  saveVideo,
  getResult,
} from "../controllers/interview.student.controller.js";

const router = express.Router();
router.use(protect, studentOnly);

router.get("/", listInterviews);

// "sessions" routes before "/:id"
router.post("/sessions/:sid/answer", answer);
router.get("/sessions/:sid/state", getSessionState);
router.get("/sessions/:sid/video-signature", getVideoSignature);
router.post("/sessions/:sid/video", saveVideo);

router.get("/:id", getInterview);
router.post("/:id/start", startInterview);
router.get("/:id/result", getResult);

export default router;