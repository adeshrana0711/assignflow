import mongoose from "mongoose";
import Interview from "../models/interview.model.js";
import InterviewSession from "../models/interviewSession.model.js";
import Department from "../models/department.model.js";
import User from "../models/user.model.js";
import Notification from "../models/notification.model.js";
import { sendEmail } from "../utils/email.js";

const escapeRegex = (s = "") => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const exactCI = (s) => new RegExp(`^${escapeRegex(String(s).trim())}$`, "i");

// ---------- GET /api/professor/interviews/form-data ----------
export const getCreateForm = async (req, res) => {
  try {
    const departments = await Department.find().sort({ name: 1 });
    res.json({
      departments,
      defaultDepartmentName: req.user.department || "",
    });
  } catch (err) {
    console.error("Interview create form error:", err);
    res.status(500).json({ error: "Error loading form" });
  }
};

// ---------- POST /professor/interviews ----------
export const createInterview = async (req, res) => {
  try {
    const { title, role, prompt, difficulty, numQuestions, dueDate, departmentId } = req.body;

    if (!title?.trim() || !role?.trim() || !dueDate || !departmentId) {
      return res.status(400).json({ error: "Title, role, due date and department are required." });
    }
    if (!mongoose.isValidObjectId(departmentId)) {
      return res.status(400).json({ error: "Invalid department." });
    }

    const due = new Date(dueDate);
    if (Number.isNaN(due.getTime()) || due <= new Date()) {
      return res.status(400).json({ error: "Due date must be in the future." });
    }

    const dept = await Department.findById(departmentId);
    if (!dept) return res.status(404).json({ error: "Department not found." });

    const count = Math.min(Math.max(parseInt(numQuestions) || 5, 1), 15);
    const level = ["easy", "medium", "hard"].includes(difficulty) ? difficulty : "medium";

    const interview = await Interview.create({
      title: title.trim(),
      role: role.trim(),
      prompt: (prompt || "").trim(),
      difficulty: level,
      numQuestions: count,
      dueDate: due,
      departmentId: dept._id,
      professorId: req.user._id,
    });

    // Notify every student of that department
    const students = await User.find({
      role: "student",
      department: exactCI(dept.name),
    }).select("name email");

    if (students.length) {
      await Notification.insertMany(
        students.map((s) => ({
          userId: s._id,
          message: `New AI interview assigned: ${interview.title} (due ${due.toLocaleDateString("en-GB")})`,
          type: "interview",
          sender: req.user._id,
        }))
      );

      // Emails are best-effort: a failure must not break creation
      Promise.allSettled(
        students.map((s) =>
          sendEmail({
            to: s.email,
            subject: `AssignFlow: New AI interview - ${interview.title}`,
            html: `<p>Hi ${s.name},</p>
                   <p>Your professor <b>${req.user.name}</b> assigned an AI interview for the role <b>${interview.role}</b>.</p>
                   <p>Questions: ${count} | Due: ${due.toLocaleString("en-GB")}</p>
                   <p>Log in to AssignFlow and open <b>AI Interviews</b> to start. You will need a camera and microphone.</p>`,
          })
        )
      ).then((results) => {
        const failed = results.filter((r) => r.status === "rejected").length;
        if (failed) console.warn(`Interview emails: ${failed} failed`);
      });
    }

    return res.status(201).json({ ok: true, id: interview._id, notified: students.length });
  } catch (err) {
    console.error("Create interview error:", err);
    return res.status(500).json({ error: "Could not create interview." });
  }
};

// ---------- GET /professor/interviews ----------
export const listInterviews = async (req, res) => {
  try {
    const interviews = await Interview.find({ professorId: req.user._id })
      .populate("departmentId", "name")
      .sort({ createdAt: -1 })
      .lean();

    const stats = await InterviewSession.aggregate([
      { $match: { interviewId: { $in: interviews.map((i) => i._id) } } },
      {
        $group: {
          _id: "$interviewId",
          started: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
          avgScore: { $avg: "$aiScore" },
        },
      },
    ]);
    const statMap = new Map(stats.map((s) => [String(s._id), s]));

    const rows = await Promise.all(
      interviews.map(async (iv) => {
        const totalStudents = await User.countDocuments({
          role: "student",
          department: exactCI(iv.departmentId?.name || ""),
        });
        const s = statMap.get(String(iv._id)) || {};
        return {
          ...iv,
          totalStudents,
          started: s.started || 0,
          completed: s.completed || 0,
          avgScore: s.avgScore != null ? Math.round(s.avgScore) : null,
        };
      })
    );

    res.json({ interviews: rows });
  } catch (err) {
    console.error("List interviews error:", err);
    res.status(500).json({ error: "Error loading interviews" });
  }
};

// ---------- GET /professor/interviews/:id ----------
export const getResults = async (req, res) => {
  try {
    const interview = await Interview.findOne({
      _id: req.params.id,
      professorId: req.user._id,
    }).populate("departmentId", "name");
    if (!interview) return res.status(404).json({ error: "Interview not found" });

    const sessions = await InterviewSession.find({ interviewId: interview._id })
      .populate("studentId", "name email")
      .sort({ createdAt: -1 });

    const students = await User.find({
      role: "student",
      department: exactCI(interview.departmentId?.name || ""),
    }).select("name email");

    const sessionByStudent = new Map(sessions.map((s) => [String(s.studentId?._id), s]));
    const notStarted = students.filter((st) => !sessionByStudent.has(String(st._id)));

    res.json({ interview, sessions, notStarted });
  } catch (err) {
    console.error("Interview results error:", err);
    res.status(500).json({ error: "Error loading results" });
  }
};

// ---------- GET /professor/interviews/sessions/:sid ----------
export const getSessionDetail = async (req, res) => {
  try {
    const session = await InterviewSession.findById(req.params.sid).populate(
      "studentId",
      "name email department"
    );
    if (!session) return res.status(404).json({ error: "Session not found" });

    const interview = await Interview.findOne({
      _id: session.interviewId,
      professorId: req.user._id,
    });
    if (!interview) return res.status(403).json({ error: "Access denied" });

    res.json({ interview, session });
  } catch (err) {
    console.error("Session detail error:", err);
    res.status(500).json({ error: "Error loading session" });
  }
};

// ---------- POST /professor/interviews/sessions/:sid/marks ----------
export const overrideMarks = async (req, res) => {
  try {
    const marks = Number(req.body.marks);
    if (!Number.isFinite(marks) || marks < 0 || marks > 100) {
      return res.status(400).json({ error: "Marks must be between 0 and 100." });
    }

    const session = await InterviewSession.findById(req.params.sid);
    if (!session) return res.status(404).json({ error: "Session not found." });

    const interview = await Interview.findOne({
      _id: session.interviewId,
      professorId: req.user._id,
    });
    if (!interview) return res.status(403).json({ error: "Access denied." });
    if (session.status !== "completed") {
      return res.status(400).json({ error: "Interview not completed yet." });
    }

    session.professorMarks = marks;
    await session.save();

    await Notification.create({
      userId: session.studentId,
      message: `Your AI interview "${interview.title}" was graded: ${marks}/100`,
      type: "general",
      sender: req.user._id,
    });

    return res.json({ ok: true, marks });
  } catch (err) {
    console.error("Override marks error:", err);
    return res.status(500).json({ error: "Could not save marks." });
  }
};

// ---------- POST /professor/interviews/:id/toggle ----------
export const toggleInterview = async (req, res) => {
  try {
    const interview = await Interview.findOne({
      _id: req.params.id,
      professorId: req.user._id,
    });
    if (!interview) return res.status(404).json({ error: "Interview not found." });

    interview.active = !interview.active;
    await interview.save();
    return res.json({ ok: true, active: interview.active });
  } catch (err) {
    console.error("Toggle interview error:", err);
    return res.status(500).json({ error: "Could not update interview." });
  }
};