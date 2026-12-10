import express from "express";
import { protect, hodOnly, adminOnly } from "../middlewares/auth.middleware.js";
import {
  hodInterviews,
  hodInterviewDetail,
  adminInterviews,
  adminInterviewDetail,
} from "../controllers/interview.overview.controller.js";

export const hodInterviewRouter = express.Router();
hodInterviewRouter.use(protect, hodOnly);
hodInterviewRouter.get("/", hodInterviews);
hodInterviewRouter.get("/:id", hodInterviewDetail);

export const adminInterviewRouter = express.Router();
adminInterviewRouter.use(protect, adminOnly);
adminInterviewRouter.get("/", adminInterviews);
adminInterviewRouter.get("/:id", adminInterviewDetail);