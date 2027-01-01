import type { StagedUploadFile } from "@/lib/types";

export const LARGE_UPLOAD_FILE_THRESHOLD = 100;
export const LARGE_UPLOAD_BYTES_THRESHOLD = 12 * 1024 * 1024; // 12 MB
export const DEFAULT_STEP_MAX_FILES = 100;
export const DEFAULT_STEP_MAX_BYTES = 10 * 1024 * 1024; // 10 MB per step
export const STEP_SIZE_OPTIONS = [50, 100, 150] as const;

export type UploadChunkStatus = "pending" | "uploading" | "done" | "error";

export interface UploadStepChunk {
  index: number;
  stepNumber: number;
  files: StagedUploadFile[];
  totalBytes: number;
  status: UploadChunkStatus;
  uploadedCount: number;
  commitSha?: string;
  commitUrl?: string;
  error?: string;
}

export function shouldUseStepUpload(
  files: StagedUploadFile[],
  forceEnabled = false
): boolean {
  if (files.length <= 1) return false;
  if (forceEnabled) return true;
  if (files.length > LARGE_UPLOAD_FILE_THRESHOLD) return true;
  let total = 0;
  for (const f of files) total += f.size;
  return total > LARGE_UPLOAD_BYTES_THRESHOLD;
}

export function splitFilesIntoUploadSteps(
  files: StagedUploadFile[],
  maxFilesPerStep = DEFAULT_STEP_MAX_FILES,
  maxBytesPerStep = DEFAULT_STEP_MAX_BYTES
): UploadStepChunk[] {
  const safeMaxFiles = Math.max(10, Math.min(250, Math.floor(maxFilesPerStep)));
  const steps: UploadStepChunk[] = [];
  let currentFiles: StagedUploadFile[] = [];
  let currentBytes = 0;

  for (const f of files) {
    if (
      currentFiles.length >= safeMaxFiles ||
      (currentFiles.length > 0 && currentBytes + f.size > maxBytesPerStep)
    ) {
      steps.push({
        index: steps.length,
        stepNumber: steps.length + 1,
        files: currentFiles,
        totalBytes: currentBytes,
        status: "pending",
        uploadedCount: 0,
      });
      currentFiles = [];
      currentBytes = 0;
    }
    currentFiles.push(f);
    currentBytes += f.size;
  }

  if (currentFiles.length > 0) {
    steps.push({
      index: steps.length,
      stepNumber: steps.length + 1,
      files: currentFiles,
      totalBytes: currentBytes,
      status: "pending",
      uploadedCount: 0,
    });
  }

  return steps;
}
