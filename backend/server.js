import express from "express";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";

dotenv.config();

import connectDB from "./config/db.config.js";

import authRoutes from "./routes/auth.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import userRoutes from "./routes/user.routes.js";
import studentRoutes from "./routes/student.routes.js";
import professorRoutes from "./routes/professor.routes.js";
import hodRoutes from "./routes/hod.routes.js";
import assignmentRoutes from "./routes/assignment.routes.js";

/* AI Interview routes */
import interviewProfessorRoutes from "./routes/interview.professor.routes.js";
import interviewStudentRoutes from "./routes/interview.student.routes.js";
import { hodInterviewRouter,adminInterviewRouter } from "./routes/interview.overview.routes.js";

const app = express();

connectDB(); /*connect database*/


app.use(express.json());
app.use(express.urlencoded({extended: true,}));
app.use(cookieParser());


app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "AssignFlow backend is running",
  });
});


app.use("/auth",authRoutes);


/* =====================================================
   AI INTERVIEWS
   (must stay ABOVE the role routers below, otherwise
   /api/student catches /api/student/interviews first)
===================================================== */

app.use("/api/professor/interviews", interviewProfessorRoutes);
app.use("/api/student/interviews", interviewStudentRoutes);
app.use("/api/hod/interviews", hodInterviewRouter);
app.use("/api/admin/interviews", adminInterviewRouter);


app.use("/api/admin",adminRoutes); /*admin routes*/

app.use( "/api/admin/users",userRoutes);


app.use("/api/student",studentRoutes); /*student */


app.use("/api/professor",professorRoutes); /* professor */

app.use("/api/hod",hodRoutes); /* Hod */

app.use("/api/assignments",assignmentRoutes); /* assignments */


app.use("/api", (req, res) => {
  res.status(404).json({
    error: "API route not found",
    path: req.originalUrl,
  });
});


if (process.env.NODE_ENV !== "production") {
  const PORT = process.env.PORT || 5000;

  app.listen(PORT, () => {
    console.log(
      `Server running on http://localhost:${PORT}`
    );
  });
}


export default app;