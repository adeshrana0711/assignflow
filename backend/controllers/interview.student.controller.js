import Interview from "../models/interview.model.js";
import InterviewSession from "../models/interviewSession.model.js";
import Department from "../models/department.model.js";
import Notification from "../models/notification.model.js";
import { nextQuestion, evaluate } from "../utils/ai.js";
import { cloudinary } from "../utils/cloudinary.js";

const escapeRegex = (s = "") => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const exactCI = (s) => new RegExp(`^${escapeRegex(String(s).trim())}$`, "i");

const MAX_ANSWER_LENGTH = 3000;

// Turns an AI/provider/DB error into a clear message (details only outside production)
function aiErrorMessage(err, fallback) {
  const status = err?.status;
  let msg = fallback;
  if (status === 429) msg = "The AI is busy right now (rate limit). Wait a minute and try again.";
  else if (status === 401 || status === 403) msg = "The AI service rejected the API key. Ask the admin to check it.";
  else if (status === 404) msg = "The AI model was not found. Ask the admin to check the model name.";
  else if (err?.name === "APIConnectionTimeoutError") msg = "The AI took too long to reply. Please try again.";
  if (process.env.NODE_ENV !== "production" || process.env.SHOW_ERROR_DETAILS === "true") {
    msg += ` [${status || err?.name || "error"}: ${String(err?.message || "").slice(0, 160)}]`;
  }
  return msg;
}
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

/* ---------------------------------------------------------
   Helpers: the interview is driven by the transcript.
   Question number = number of student answers + 1  (never the
   number of AI messages, so a duplicate can't make it jump).
--------------------------------------------------------- */
const studentCount = (session) => session.transcript.filter((t) => t.role === "student").length;
const lastEntry = (session) => session.transcript[session.transcript.length - 1];

// Generates the next AI question and saves it ATOMICALLY: if a parallel/duplicate
// request already added the next entry, nothing is added twice.
async function pushQuestion(session, interview) {
  const len = session.transcript.length;
  const question = await nextQuestion(interview, session.transcript, studentCount(session) + 1);

  const updated = await InterviewSession.findOneAndUpdate(
    { _id: session._id, status: "in_progress", transcript: { $size: len } },
    { $push: { transcript: { role: "ai", text: question, at: new Date() } } },
    { new: true }
  );
  if (updated) return { session: updated, question };

  // lost the race -> use whatever the winner saved
  const fresh = await InterviewSession.findById(session._id);
  const last = lastEntry(fresh);
  return { session: fresh, question: last?.role === "ai" ? last.text : question };
}

const questionPayload = (session, interview, question) => ({
  sessionId: session._id,
  question,
  questionNo: studentCount(session) + 1,
  total: interview.numQuestions,
});

// ---------- POST /api/student/interviews/:id/start ----------
// Returns { sessionId, question, questionNo, total }. Safe to call again (resume).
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
        if (e.code === 11000) {
          session = await InterviewSession.findOne({
            interviewId: interview._id,
            studentId: req.user._id,
          });
        } else throw e;
      }
    }

    // Resume: a question is already waiting for an answer
    const last = lastEntry(session);
    if (last?.role === "ai") {
      return res.json({ ...questionPayload(session, interview, last.text), resumed: true });
    }

    // Empty transcript (first question) OR last answer was saved but the AI failed
    const r = await pushQuestion(session, interview);
    return res.json(questionPayload(r.session, interview, r.question));
  } catch (err) {
    console.error("Start interview error:", err?.status, err?.message, err);
    return res.status(502).json({ error: aiErrorMessage(err, "Could not start the interview. Please try again.") });
  }
};

// ---------- GET /api/student/interviews/sessions/:sid/state ----------
// Lets the browser re-sync after a timeout / refresh / error.
export const getSessionState = async (req, res) => {
  try {
    const session = await InterviewSession.findOne({
      _id: req.params.sid,
      studentId: req.user._id,
    });
    if (!session) return res.status(404).json({ error: "Session not found." });

    const interview = await Interview.findById(session.interviewId);
    const last = lastEntry(session);

    res.json({
      done: session.status === "completed",
      question: session.status === "in_progress" && last?.role === "ai" ? last.text : null,
      awaitingAi: session.status === "in_progress" && last?.role === "student",
      questionNo: studentCount(session) + 1,
      total: interview?.numQuestions || 0,
    });
  } catch (err) {
    console.error("Session state error:", err);
    res.status(500).json({ error: "Could not load the interview state." });
  }
};

// ---------- POST /api/student/interviews/sessions/:sid/answer ----------
// Body: { text, questionNo }
export const answer = async (req, res) => {
  try {
    const text = String(req.body.text || "").trim().slice(0, MAX_ANSWER_LENGTH);
    const forQuestion = Number(req.body.questionNo) || 0;

    let session = await InterviewSession.findOne({
      _id: req.params.sid,
      studentId: req.user._id,
    });
    if (!session || session.status !== "in_progress") {
      return res.status(400).json({ error: "Invalid or finished session." });
    }

    const interview = await Interview.findById(session.interviewId);
    if (!interview) return res.status(404).json({ error: "Interview not found." });

    const last = lastEntry(session);

    if (last?.role === "ai") {
      // A question is waiting -> this request must be the answer to THAT question
      if (!text) return res.status(400).json({ error: "Answer cannot be empty." });
      if (forQuestion && forQuestion !== studentCount(session) + 1) {
        return res.status(409).json({ error: "This question has already moved on.", stale: true });
      }

      const len = session.transcript.length;
      const updated = await InterviewSession.findOneAndUpdate(
        { _id: session._id, status: "in_progress", transcript: { $size: len } },
        { $push: { transcript: { role: "student", text, at: new Date() } } },
        { new: true }
      );
      if (!updated) {
        return res.status(409).json({ error: "Answer already received.", stale: true });
      }
      session = updated;
    } else if (last?.role !== "student") {
      return res.status(409).json({ error: "No question is waiting for an answer.", stale: true });
    }
    // else: last is the student's answer (AI failed before) -> just retry the AI step

    const answered = studentCount(session);

    // ---- all questions answered -> evaluate and finish ----
    if (answered >= interview.numQuestions) {
      const result = await evaluate(interview, session.transcript);
      const extra = [
        result.strengths?.length ? `Strengths: ${result.strengths.join("; ")}` : "",
        result.weaknesses?.length ? `Areas to improve: ${result.weaknesses.join("; ")}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const finished = await InterviewSession.findOneAndUpdate(
        { _id: session._id, status: "in_progress" },
        {
          $set: {
            status: "completed",
            endedAt: new Date(),
            aiScore: Math.max(0, Math.min(100, Math.round(Number(result.score) || 0))),
            aiFeedback: [result.feedback, extra].filter(Boolean).join("\n\n"),
          },
        },
        { new: true }
      );

      if (finished) {
        await Notification.create({
          userId: interview.professorId,
          message: `${req.user.name} completed the AI interview "${interview.title}"`,
          type: "general",
          sender: req.user._id,
        });
      }
      return res.json({ done: true });
    }

    // ---- next question ----
    const r = await pushQuestion(session, interview);
    return res.json({ done: false, ...questionPayload(r.session, interview, r.question) });
  } catch (err) {
    console.error("Answer error:", err?.status, err?.message, err);
    return res.status(502).json({ error: aiErrorMessage(err, "The AI could not respond. Please try again.") });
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