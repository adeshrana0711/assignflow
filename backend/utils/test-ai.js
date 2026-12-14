// Quick check of your AI settings.  Run from the backend folder:  node test-ai.js
import "dotenv/config";
import { nextQuestion, evaluate } from "./utils/ai.js";

const show = (k) => (process.env[k] ? "set" : "MISSING");
console.log("OPENAI_API_KEY:", show("OPENAI_API_KEY"));
console.log("OPENAI_MODEL:", process.env.OPENAI_MODEL || "MISSING");
console.log("OPENAI_BASE_URL:", process.env.OPENAI_BASE_URL || "(not set -> real OpenAI)");
console.log("OPENAI_REASONING_EFFORT:", process.env.OPENAI_REASONING_EFFORT || "(not set)");

const iv = { role: "MERN developer", difficulty: "easy", prompt: "", numQuestions: 2 };

try {
  console.time("question");
  const q = await nextQuestion(iv, [], 1);
  console.timeEnd("question");
  console.log("\nAI question:", q);

  console.time("evaluation");
  const r = await evaluate(iv, [
    { role: "ai", text: q },
    { role: "student", text: "I am not sure, I think it is related to the database." },
  ]);
  console.timeEnd("evaluation");
  console.log("\nAI evaluation:", r);
  console.log("\nOK - the AI connection works.");
} catch (e) {
  console.error("\nFAILED");
  console.error("status :", e?.status);
  console.error("name   :", e?.name);
  console.error("message:", e?.message);
  if (e?.error) console.error("detail :", JSON.stringify(e.error).slice(0, 400));
  process.exit(1);
}