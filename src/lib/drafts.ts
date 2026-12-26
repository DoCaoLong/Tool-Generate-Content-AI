import type { ContentMode } from "@/lib/types";

// Nội dung đang gõ, giữ riêng theo dự án và chế độ để không mất khi đổi tab, sang trang khác hoặc tải lại.
function draftKey(projectId: string, mode: ContentMode) {
  return `content-studio-draft:${projectId}:${mode}`;
}

export function readDraft(projectId: string, mode: ContentMode) {
  try {
    return localStorage.getItem(draftKey(projectId, mode)) || "";
  } catch {
    return "";
  }
}

export function writeDraft(projectId: string, mode: ContentMode, text: string) {
  try {
    if (text) localStorage.setItem(draftKey(projectId, mode), text);
    else localStorage.removeItem(draftKey(projectId, mode));
  } catch {
    // Trình duyệt chặn hoặc hết chỗ lưu: vẫn gõ bình thường, chỉ không giữ được bản nháp.
  }
}

export function clearDrafts(projectId: string) {
  writeDraft(projectId, "new", "");
  writeDraft(projectId, "rewrite", "");
}
