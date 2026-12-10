import mongoose from "mongoose";
const sessionSchema = new mongoose.Schema({
  interviewId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Interview",
    required: true
  },
  studentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  },
  status: {
    type:
      String,
    enum: ["in_progress", "completed"],
    default: "in_progress"
  },
  transcript: [{
    role: { type: String, enum: ["ai", "student"] },
    text: String,
    at: { type: Date, default: Date.now },
  }],
  videoUrl: {
    type: String,
    default: ""
  },
  aiScore: {
    type: Number,
    default: null
  },       
  aiFeedback: {
    type: String,
    default: ""
  },
  professorMarks: {
    type: Number,
    default: null
  }, 
  startedAt: { type: Date, default: Date.now },
  endedAt: Date,
}, { timestamps: true });
sessionSchema.index({ interviewId: 1, studentId: 1 }, { unique: true }); // one attempt
export default mongoose.model("InterviewSession", sessionSchema);