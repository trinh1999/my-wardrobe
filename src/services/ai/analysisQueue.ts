import { db } from "../database";
import { toPlainData } from "../cloneable";
import { analyzeClothing } from "./clothingAnalysis";
import { buildProfile, clothingWithAnalysis } from "./profiles";
import { AiError } from "./errors";
import type { AnalysisJob, AiModel, AiProvider } from "./types";
const JOB_ID = "wardrobe-analysis";
const stamp = () => new Date().toISOString();
export async function loadAnalysisJob() {
  const job = await db.analysisJobs.get(JOB_ID);
  if (job?.state === "running") {
    job.state = "paused";
    await db.analysisJobs.put(toPlainData(job));
  }
  return job;
}
export async function createAnalysisJob(ids: string[], model: AiModel) {
  const job: AnalysisJob = {
    id: JOB_ID,
    model,
    state: "paused",
    tasks: [...new Set(ids)].map((id) => ({ id, state: "pending" })),
    updatedAt: stamp(),
  };
  await db.analysisJobs.put(toPlainData(job));
  return job;
}
export async function retryAnalysisErrors(job: AnalysisJob) {
  for (const t of job.tasks)
    if (t.state === "error") {
      t.state = "pending";
      delete t.error;
    }
  job.state = "paused";
  await db.analysisJobs.put(toPlainData(job));
  return job;
}
export async function runAnalysisJob(
  job: AnalysisJob,
  provider: AiProvider,
  signal: AbortSignal,
  onChange: (job: AnalysisJob) => void = () => {},
  stopState: () => "paused" | "cancelled" = () => "paused",
) {
  if (job.notBefore && job.notBefore > Date.now())
    throw new Error(
      "Chưa đến thời gian tiếp tục sau giới hạn quota. Hãy chờ Retry-After.",
    );
  const save = async () => {
    job.updatedAt = stamp();
    await db.analysisJobs.put(toPlainData(job));
    onChange(toPlainData(job));
  };
  job.state = "running";
  await save();
  for (const task of job.tasks) {
    if (signal.aborted) {
      job.state = stopState();
      break;
    }
    if (task.state !== "pending") continue;
    try {
      const c = await db.clothes.get(task.id);
      if (!c) throw new Error("Món đồ đã bị xóa.");
      const profile = await buildProfile(c);
      let updated = c;
      if (profile.status !== "ready") {
        const analysis = await analyzeClothing(
          c.processedImage ?? c.image,
          provider,
          job.model,
          signal,
          false,
          c.aiCrop,
        );
        if (signal.aborted) throw new AiError("cancel", "Đã hủy phân tích.");
        updated = await clothingWithAnalysis(c, analysis);
      }
      await db.transaction("rw", db.clothes, db.analysisJobs, async () => {
        const latest = await db.clothes.get(c.id);
        if (
          !latest ||
          latest.updatedAt !== c.updatedAt ||
          latest.image.size !== c.image.size ||
          JSON.stringify(latest.aiCrop) !== JSON.stringify(c.aiCrop)
        )
          throw new Error(
            "Món đồ đã thay đổi; hãy thử lại để không ghi đè chỉnh sửa.",
          );
        await db.clothes.update(
          c.id,
          toPlainData({ ai: updated.ai, profile: updated.profile ?? profile }),
        );
        task.state = "done";
        delete task.error;
        job.updatedAt = stamp();
        await db.analysisJobs.put(toPlainData(job));
      });
      onChange(toPlainData(job));
    } catch (error) {
      if (
        signal.aborted ||
        (error instanceof AiError && error.kind === "cancel")
      ) {
        job.state = stopState();
        break;
      }
      task.error =
        error instanceof AiError
          ? error.message
          : error instanceof Error
            ? error.message
            : "Không phân tích được món đồ.";
      if (error instanceof AiError && error.kind === "quota") {
        job.state = "quota";
        job.notBefore = error.retryAt;
        await save();
        return job;
      }
      task.state = "error";
      if (
        error instanceof AiError &&
        ["auth", "model", "network", "timeout", "server", "schema"].includes(
          error.kind,
        )
      ) {
        job.state = "paused";
        await save();
        return job;
      }
      await save();
    }
  }
  if (job.state === "running")
    job.state = job.tasks.some((t) => t.state === "pending")
      ? "paused"
      : "complete";
  await save();
  return job;
}
