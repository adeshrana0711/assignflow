import mongoose from "mongoose";
const interviewSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true
  },
  role: {
    type: String,
    required: true
  },        // "Software Developer"
  prompt: {
    type: String,
    default: ""
  },         // teacher's instructions to the AI
  difficulty: {
    type: String,
    enum: ["easy", "medium", "hard"],
    default: "medium"
  },
  numQuestions: {
    type: Number,
    default: 5,
    min: 1,
    max: 15
  },
  dueDate: {
    type: Date,
    required: true
  },
  departmentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Department",
    required: true
  },
  professorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  },
  active: {
    type: Boolean,
    default: true
  },
}, { timestamps: true });
export default mongoose.model("Interview", interviewSchema);