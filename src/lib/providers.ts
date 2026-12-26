import type { Provider } from "@/lib/types";

export const providerLabels: Record<Provider, string> = {
  openai: "OpenAI",
  gemini: "Gemini",
  deepseek: "DeepSeek",
  anthropic: "Anthropic",
  xai: "xAI",
  openrouter: "OpenRouter",
};

export const providerModels: Record<Provider, string[]> = {
  openai: ["gpt-5.6-terra", "gpt-5.6", "gpt-5-mini", "gpt-4o-mini"],
  gemini: ["gemini-3.5-flash", "gemini-2.5-flash", "gemini-2.5-pro"],
  deepseek: ["deepseek-v4-flash", "deepseek-v4-pro", "deepseek-chat"],
  anthropic: ["claude-opus-5", "claude-sonnet-5", "claude-fable-5"],
  xai: ["grok-4.6", "grok-4.5", "grok-4.3"],
  openrouter: ["openrouter/auto", "~openai/gpt-latest", "~anthropic/claude-sonnet-latest", "~google/gemini-flash-latest", "deepseek/deepseek-chat"],
};

export const providers = Object.keys(providerLabels) as Provider[];

// Bản cũ chỉ lưu một key chung. Đoán key đó thuộc nhà cung cấp nào theo tiền tố, không rõ thì theo nhà cung cấp đang chọn.
export function guessKeyProvider(apiKey: string, current: Provider): Provider {
  if (apiKey.startsWith("sk-ant-")) return "anthropic";
  if (apiKey.startsWith("sk-or-")) return "openrouter";
  if (apiKey.startsWith("xai-")) return "xai";
  if (apiKey.startsWith("AIza")) return "gemini";
  if (apiKey.startsWith("sk-")) return current === "deepseek" ? "deepseek" : "openai";
  return current;
}
