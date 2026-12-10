import mongoose from "mongoose";
import Interview from "../models/interview.model.js";
import InterviewSession from "../models/interviewSession.model.js";
import Department from "../models/department.model.js";
import User from "../models/user.model.js";

const escapeRegex = (s = "") => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const exactCI = (s) => new RegExp(`^${escapeRegex(String(s).trim())}$`, "i");

// Adds student totals, completion and average score to each interview
async function withStats(interviews) {
  const ids = interviews.map((i) => i._id);

  const stats = await InterviewSession.aggregate([
    { $match: { interviewId: { $in: ids } } },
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

  // cache student counts per department name
  const studentCount = new Map();
  const countFor = async (name) => {
    if (!name) return 0;
    if (!studentCount.has(name)) {
      studentCount.set(
        name,
        await User.countDocuments({ role: "student", department: exactCI(name) })
      );
    }
    return studentCount.get(name);
  };

  return Promise.all(
    interviews.map(async (iv) => {
      const s = statMap.get(String(iv._id)) || {};
      const totalStudents = await countFor(iv.departmentId?.name);
      const completed = s.completed || 0;
      return {
        ...iv,
        totalStudents,
        started: s.started || 0,
        completed,
        completionRate: totalStudents ? Math.round((completed / totalStudents) * 100) : 0,
        avgScore: s.avgScore != null ? Math.round(s.avgScore) : null,
      };
    })
  );
}

// Detail data shared by HOD and admin
async function buildDetail(interview) {
  const sessions = await InterviewSession.find({ interviewId: interview._id })
    .populate("studentId", "name email")
    .sort({ createdAt: -1 });

  const students = await User.find({
    role: "student",
    department: exactCI(interview.departmentId?.name || ""),
  }).select("name email");

  const started = new Set(sessions.map((s) => String(s.studentId?._id)));
  const notStarted = students.filter((st) => !started.has(String(st._id)));

  return { sessions, notStarted };
}

/* ============================ HOD ============================ */

// ---------- GET /hod/interviews ----------
export const hodInterviews = async (req, res) => {
  try {
    const dept = req.user.department
      ? await Department.findOne({ name: exactCI(req.user.department) })
      : null;

    if (!dept) {
      return res.json({
        department: null,
        interviews: [],
        summary: { total: 0, avgScore: null, avgCompletion: 0 },
      });
    }

    const raw = await Interview.find({ departmentId: dept._id })
      .populate("departmentId", "name")
      .populate("professorId", "name")
      .sort({ createdAt: -1 })
      .lean();

    const interviews = await withStats(raw);
    const scored = interviews.filter((i) => i.avgScore != null);

    const summary = {
      total: interviews.length,
      avgScore: scored.length
        ? Math.round(scored.reduce((a, i) => a + i.avgScore, 0) / scored.length)
        : null,
      avgCompletion: interviews.length
        ? Math.round(interviews.reduce((a, i) => a + i.completionRate, 0) / interviews.length)
        : 0,
    };

    res.json({ department: dept, interviews, summary });
  } catch (err) {
    console.error("HOD interviews error:", err);
    res.status(500).json({ error: "Error loading interviews" });
  }
};

// ---------- GET /hod/interviews/:id ----------
export const hodInterviewDetail = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Not found" });

    const dept = req.user.department
      ? await Department.findOne({ name: exactCI(req.user.department) })
      : null;
    if (!dept) return res.status(403).json({ error: "Access denied" });

    // HOD may only open interviews of THEIR department
    const interview = await Interview.findOne({ _id: req.params.id, departmentId: dept._id })
      .populate("departmentId", "name")
      .populate("professorId", "name email");
    if (!interview) return res.status(404).json({ error: "Interview not found" });

    const { sessions, notStarted } = await buildDetail(interview);
    res.json({ interview, sessions, notStarted });
  } catch (err) {
    console.error("HOD interview detail error:", err);
    res.status(500).json({ error: "Error loading interview" });
  }
};

/* ============================ ADMIN ============================ */

// ---------- GET /admin/interviews?department=<id> ----------
export const adminInterviews = async (req, res) => {
  try {
    const departments = await Department.find().sort({ name: 1 }).lean();

    const filter = {};
    const deptId = req.query.department;
    if (deptId && mongoose.isValidObjectId(deptId)) filter.departmentId = deptId;

    const raw = await Interview.find(filter)
      .populate("departmentId", "name")
      .populate("professorId", "name")
      .sort({ createdAt: -1 })
      .lean();

    const interviews = await withStats(raw);

    // per-department rollup for the summary cards
    const byDept = {};
    interviews.forEach((iv) => {
      const key = iv.departmentId?.name || "Unknown";
      byDept[key] = byDept[key] || { name: key, interviews: 0, completed: 0, scoreSum: 0, scored: 0 };
      byDept[key].interviews += 1;
      byDept[key].completed += iv.completed;
      if (iv.avgScore != null) {
        byDept[key].scoreSum += iv.avgScore;
        byDept[key].scored += 1;
      }
    });
    const deptSummary = Object.values(byDept).map((d) => ({
      name: d.name,
      interviews: d.interviews,
      completed: d.completed,
      avgScore: d.scored ? Math.round(d.scoreSum / d.scored) : null,
    }));

    res.json({
      departments,
      selectedDepartment: filter.departmentId ? String(filter.departmentId) : "",
      interviews,
      deptSummary,
      totals: {
        interviews: interviews.length,
        completed: interviews.reduce((a, i) => a + i.completed, 0),
      },
    });
  } catch (err) {
    console.error("Admin interviews error:", err);
    res.status(500).json({ error: "Error loading interviews" });
  }
};

// ---------- GET /admin/interviews/:id ----------
export const adminInterviewDetail = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Not found" });

    const interview = await Interview.findById(req.params.id)
      .populate("departmentId", "name")
      .populate("professorId", "name email");
    if (!interview) return res.status(404).json({ error: "Interview not found" });

    const { sessions, notStarted } = await buildDetail(interview);
    res.json({ interview, sessions, notStarted });
  } catch (err) {
    console.error("Admin interview detail error:", err);
    res.status(500).json({ error: "Error loading interview" });
  }
};