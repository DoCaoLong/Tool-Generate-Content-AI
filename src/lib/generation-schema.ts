import { z } from "zod";

// Dùng chung cho client và server: client kiểm tra trước khi gọi AI để bài đã viết xong luôn lưu được vào lịch sử.
export const MAX_SOURCE_LENGTH = 30000;

const sampleSchema = z.object({ id: z.string().max(100), text: z.string().max(5000) });

export const generationInputSchema = z.object({
  mode: z.enum(["new", "rewrite"]).default("new"),
  kolStyle: z.object({
    id: z.string().max(100),
    name: z.string().max(100),
    instruction: z.string().max(20000),
  }).nullable().default(null),
  discoveredStyle: z.object({
    username: z.string().max(30),
    projectName: z.string().max(120),
    samples: z.array(sampleSchema).max(20),
  }).nullable().default(null),
  libraryStyle: z.object({
    id: z.string().max(100),
    name: z.string().max(120),
    instruction: z.string().max(5000),
    samples: z.array(sampleSchema).max(20),
  }).nullable().default(null),
  topic: z.string().trim().min(1, "Vui lòng nhập chủ đề hoặc ý tưởng.").max(5000, "Chủ đề tối đa 5.000 ký tự."),
  sourceText: z.string().max(MAX_SOURCE_LENGTH, "Nội dung cần viết lại tối đa 30.000 ký tự.").default(""),
  rules: z.string().max(5000, "Rule bắt buộc tối đa 5.000 ký tự.").default(""),
  documents: z.string().max(50000, "Tài liệu tham khảo tối đa 50.000 ký tự.").default(""),
  keywords: z.string().max(1000, "Từ khoá bắt buộc tối đa 1.000 ký tự.").default(""),
  language: z.string().max(40),
  tone: z.string().max(60),
  length: z.string().max(40),
  customInstructions: z.string().max(4000, "Hướng dẫn thêm tối đa 4.000 ký tự.").default(""),
  provider: z.enum(["openai", "gemini", "deepseek", "anthropic", "xai", "openrouter"]),
  model: z.string().max(100),
});

export type GenerationPayload = z.infer<typeof generationInputSchema>;
