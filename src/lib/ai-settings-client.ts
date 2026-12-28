"use client";

import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useAppStore } from "@/lib/app-store";
import { apiRequest } from "@/lib/http";
import { providers } from "@/lib/providers";
import type { AiSettings, ApiKeys, Provider, UserProfile } from "@/lib/types";

const ENDPOINT = "/api/auth/ai-settings";

function applySettings(settings: AiSettings) {
  useAppStore.setState({ apiKeys: settings.keys, ...(settings.provider && settings.model ? { provider: settings.provider, model: settings.model } : {}) });
}

function putSettings(input: { provider: Provider; model: string; keys?: ApiKeys }) {
  return apiRequest<AiSettings>(ENDPOINT, { method: "PUT", body: JSON.stringify(input) });
}

async function loadAiSettings() {
  const { provider, model, legacyApiKeys } = useAppStore.getState();
  let settings: AiSettings;
  try {
    settings = await apiRequest<AiSettings>(ENDPOINT);
  } catch (error) {
    useAppStore.setState({ apiKeys: legacyApiKeys });
    throw error;
  }

  // Bản cũ lưu key trên trình duyệt: chuyển lên tài khoản những key tài khoản chưa có, xong thì xoá khỏi trình duyệt.
  const missing: ApiKeys = {};
  for (const item of providers) if (legacyApiKeys[item] && !settings.keys[item]) missing[item] = legacyApiKeys[item];
  if (Object.keys(missing).length) {
    try {
      settings = await putSettings({ provider: settings.provider || provider, model: settings.model || model, keys: missing });
    } catch {
      // Chưa chuyển được thì vẫn dùng key trên trình duyệt, lần mở sau thử lại.
      applySettings({ ...settings, keys: { ...missing, ...settings.keys } });
      return true;
    }
  }
  applySettings(settings);
  useAppStore.setState({ legacyApiKeys: {} });
  return true;
}

// Tải provider, model và API key của tài khoản vào app-store, một lần mỗi khi mở app.
// Lỗi thì chờ người dùng bấm Thử lại: tự tải lại khi mount sẽ lặp mãi, vì trang ẩn nội dung trong lúc tải.
export function useAiSettings() {
  return useQuery({ queryKey: ["ai-settings"], queryFn: loadAiSettings, staleTime: Infinity, gcTime: Infinity, retry: 1, retryOnMount: false });
}

export async function saveAiSettings(input: { provider: Provider; model: string; keys: ApiKeys }) {
  applySettings(await putSettings(input));
}

// Đổi model ngay ở ô viết bài: nhớ theo tài khoản, lỗi mạng thì bỏ qua vì lựa chọn vẫn dùng được ở phiên này.
export function rememberModel(provider: Provider, model: string) {
  void putSettings({ provider, model }).catch(() => undefined);
}

// Đăng nhập tài khoản khác trong cùng tab: bỏ key và dữ liệu đã tải của tài khoản trước.
export function startAccount(queryClient: QueryClient, data: { user: UserProfile }) {
  queryClient.removeQueries({ type: "inactive", predicate: (query) => query.queryKey[0] !== "me" });
  useAppStore.setState({ apiKeys: {} });
  queryClient.setQueryData(["me"], data);
}
