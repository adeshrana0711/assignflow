import Interview from "../models/interview.model.js";
import InterviewSession from "../models/interviewSession.model.js";
import Department from "../models/department.model.js";
import Notification from "../models/notification.model.js";
import { nextQuestion, evaluate } from "../utils/ai.js";
import { cloudinary } from "../utils/cloudinary.js";

const escapeRegex = (s = "") => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const exactCI = (s) => new RegExp(`^${escapeRegex(String(s).trim())}$`, "i");

const MAX_ANSWER_LENGTH = 3000;
const VIDEO_FOLDER = "assignflow/interviews";

// Never send the teacher's private AI prompt to the student
const toPublic = (iv) => {
  const o = iv.toObject ? iv.toObject() : { ...iv };
  delete o.prompt;
  return o;
};

// Loads an interview ONLY if it belongs to the student's department
async function getAccessibleInterview(user, interviewId) {
  if (!user.department) return null;
  const dept = await Department.findOne({ name: exactCI(user.department) });
  if (!dept) return null;
  return Interview.findOne({ _id: interviewId, departmentId: dept._id, active: true });
}

// ---------- GET /api/student/interviews ----------
export const listInterviews = async (req, res) => {
  try {
    const dept = req.user.department
      ? await Department.findOne({ name: exactCI(req.user.department) })
      : null;

    const interviews = dept
      ? await Interview.find({ departmentId: dept._id, active: true })
          .select("-prompt")
          .populate("professorId", "name")
          .sort({ dueDate: 1 })
          .lean()
      : [];

    const sessions = await InterviewSession.find({
      studentId: req.user._id,
      interviewId: { $in: interviews.map((i) => i._id) },
    })
      .select("interviewId status aiScore professorMarks")
      .lean();
    const sessionMap = new Map(sessions.map((s) => [String(s.interviewId), s]));

    const now = new Date();
    const rows = interviews.map((iv) => {
      const s = sessionMap.get(String(iv._id));
      let state = "pending";
      if (s?.status === "completed") state = "completed";
      else if (s?.status === "in_progress") state = "in_progress";
      else if (iv.dueDate < now) state = "expired";
      return {
        ...iv,
        state,
        aiScore: s?.aiScore ?? null,
        professorMarks: s?.professorMarks ?? null,
      };
    });

    res.json({ interviews: rows });
  } catch (err) {
    console.error("Student interviews list error:", err);
    res.status(500).json({ error: "Error loading interviews" });
  }
};

// ---------- GET /api/student/interviews/:id ----------
// Info for the interview room (before starting)
export const getInterview = async (req, res) => {
  try {
    const interview = await getAccessibleInterview(req.user, req.params.id);
    if (!interview) return res.status(404).json({ error: "Interview not found" });

    const session = await InterviewSession.findOne({
      interviewId: interview._id,
      studentId: req.user._id,
    }).select("status videoUrl");

    const expired = !session && interview.dueDate < new Date();

    res.json({
      interview: toPublic(interview),
      status: session ? session.status : expired ? "expired" : "pending",
      hasVideo: !!session?.videoUrl,
    });
  } catch (err) {
    console.error("Get interview error:", err);
    res.status(500).json({ error: "Error loading interview" });
  }
};

// ---------- POST /api/student/interviews/:id/start ----------
// Returns { sessionId, question }. Safe to call again to resume.
export const startInterview = async (req, res) => {
  try {
    const interview = await getAccessibleInterview(req.user, req.params.id);
    if (!interview) return res.status(404).json({ error: "Interview not found." });

    let session = await InterviewSession.findOne({
      interviewId: interview._id,
      studentId: req.user._id,
    });

    if (session?.status === "completed") {
      return res.status(400).json({ error: "You have already completed this interview." });
    }
    if (!session && interview.dueDate < new Date()) {
      return res.status(403).json({ error: "This interview is past its due date." });
    }

    if (!session) {
      try {
        session = await InterviewSession.create({
          interviewId: interview._id,
          studentId: req.user._id,
        });
      } catch (e) {
        // unique index race (double click): load the one that won
        if (e.code === 11000) {
          session = await InterviewSession.findOne({
            interviewId: interview._id,
            studentId: req.user._id,
          });
        } else throw e;
      }
    }

    const answered = session.transcript.filter((t) => t.role === "student").length;

    // Resume: re-send the last AI question that has no answer yet
    const last = session.transcript[session.transcript.length - 1];
    if (last?.role === "ai") {
      return res.json({
        sessionId: session._id,
        question: last.text,
        questionNo: answered + 1,
        total: interview.numQuestions,
        resumed: true,
      });
    }

    const question = await nextQuestion(interview, session.transcript, 1);
    session.transcript.push({ role: "ai", text: question });
    await session.save();

    return res.json({
      sessionId: session._id,
      question,
      questionNo: 1,
      total: interview.numQuestions,
    });
  } catch (err) {
    console.error("Start interview error:", err);
    return res.status(502).json({ error: "Could not start the interview. Please try again." });
  }
};

// ---------- POST /api/student/interviews/sessions/:sid/answer ----------
export const answer = async (req, res) => {
  try {
    const text = String(req.body.text || "").trim().slice(0, MAX_ANSWER_LENGTH);
    if (!text) return res.status(400).json({ error: "Answer cannot be empty." });

    const session = await InterviewSession.findOne({
      _id: req.params.sid,
      studentId: req.user._id,
    });
    if (!session || session.status !== "in_progress") {
      return res.status(400).json({ error: "Invalid or finished session." });
    }

    // Only accept an answer when the AI is waiting for one (blocks double submit)
    const last = session.transcript[session.transcript.length - 1];
    if (last?.role !== "ai") {
      return res.status(409).json({ error: "No question is waiting for an answer." });
    }

    const interview = await Interview.findById(session.interviewId);
    if (!interview) return res.status(404).json({ error: "Interview not found." });

    session.transcript.push({ role: "student", text });
    const asked = session.transcript.filter((t) => t.role === "ai").length;

    // All questions answered -> evaluate and finish
    if (asked >= interview.numQuestions) {
      const result = await evaluate(interview, session.transcript);
      const extra = [
        result.strengths?.length ? `Strengths: ${result.strengths.join("; ")}` : "",
        result.weaknesses?.length ? `Areas to improve: ${result.weaknesses.join("; ")}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      session.status = "completed";
      session.endedAt = new Date();
      session.aiScore = Math.max(0, Math.min(100, Math.round(Number(result.score) || 0)));
      session.aiFeedback = [result.feedback, extra].filter(Boolean).join("\n\n");
      await session.save();

      await Notification.create({
        userId: interview.professorId,
        message: `${req.user.name} completed the AI interview "${interview.title}"`,
        type: "general",
        sender: req.user._id,
      });

      return res.json({ done: true });
    }

    const question = await nextQuestion(interview, session.transcript, asked + 1);
    session.transcript.push({ role: "ai", text: question });
    await session.save();

    return res.json({
      done: false,
      question,
      questionNo: asked + 1,
      total: interview.numQuestions,
    });
  } catch (err) {
    console.error("Answer error:", err);
    return res.status(502).json({ error: "The AI could not respond. Please try again." });
  }
};

// ---------- GET /api/student/interviews/sessions/:sid/video-signature ----------
// The browser uploads the recording DIRECTLY to Cloudinary (works on Vercel).
export const getVideoSignature = async (req, res) => {
  try {
    const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
    if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
      return res.status(500).json({ error: "Video storage is not configured." });
    }

    const session = await InterviewSession.findOne({
      _id: req.params.sid,
      studentId: req.user._id,
    });
    if (!session) return res.status(404).json({ error: "Session not found." });
    if (session.videoUrl) return res.status(409).json({ error: "Video already uploaded." });

    const timestamp = Math.round(Date.now() / 1000);
    const publicId = `${VIDEO_FOLDER}/${session._id}`;
    const signature = cloudinary.utils.api_sign_request(
      { public_id: publicId, timestamp },
      CLOUDINARY_API_SECRET
    );

    res.json({
      uploadUrl: `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/video/upload`,
      apiKey: CLOUDINARY_API_KEY,
      timestamp,
      publicId,
      signature,
    });
  } catch (err) {
    console.error("Video signature error:", err);
    res.status(500).json({ error: "Could not prepare video upload." });
  }
};

// ---------- POST /api/student/interviews/sessions/:sid/video ----------
// Body: { videoUrl }  (the secure_url Cloudinary returned)
export const saveVideo = async (req, res) => {
  try {
    const videoUrl = String(req.body.videoUrl || "");

    const session = await InterviewSession.findOne({
      _id: req.params.sid,
      studentId: req.user._id,
    });
    if (!session) return res.status(404).json({ error: "Session not found." });
    if (session.videoUrl) return res.status(409).json({ error: "Video already uploaded." });

    // Only accept OUR Cloudinary account and THIS session's file
    const expectedPrefix = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/video/upload/`;
    if (
      !videoUrl.startsWith(expectedPrefix) ||
      !videoUrl.includes(`${VIDEO_FOLDER}/${session._id}`)
    ) {
      return res.status(400).json({ error: "Invalid video URL." });
    }

    session.videoUrl = videoUrl;
    await session.save();
    return res.json({ ok: true });
  } catch (err) {
    console.error("Save video error:", err);
    return res.status(500).json({ error: "Could not save video." });
  }
};

// ---------- GET /api/student/interviews/:id/result ----------
export const getResult = async (req, res) => {
  try {
    const interview = await getAccessibleInterview(req.user, req.params.id);
    if (!interview) return res.status(404).json({ error: "Interview not found" });

    const session = await InterviewSession.findOne({
      interviewId: interview._id,
      studentId: req.user._id,
      status: "completed",
    });
    if (!session) return res.status(404).json({ error: "No completed attempt found." });

    res.json({ interview: toPublic(interview), session });
  } catch (err) {
    console.error("Interview result error:", err);
    res.status(500).json({ error: "Error loading result" });
  }
};