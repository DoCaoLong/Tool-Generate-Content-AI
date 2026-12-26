"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { GenerationPayload } from "@/lib/generation-schema";

// Bài AI đã viết xong nhưng chưa lưu được vào lịch sử. Giữ ở trình duyệt đến khi lưu lại được hoặc người dùng bỏ.
export interface UnsavedGeneration {
  id: string;
  projectId: string;
  input: GenerationPayload;
  output: string;
  truncated: boolean;
  createdAt: string;
  reason: string;
  needsLogin: boolean;
}

interface UnsavedState {
  items: UnsavedGeneration[];
  add: (item: UnsavedGeneration) => void;
  fail: (id: string, reason: string, needsLogin: boolean) => void;
  remove: (id: string) => void;
  removeProject: (projectId: string) => void;
}

export const useUnsavedStore = create<UnsavedState>()(
  persist(
    (set) => ({
      items: [],
      add: (item) => set((state) => ({ items: [...state.items, item] })),
      fail: (id, reason, needsLogin) => set((state) => ({ items: state.items.map((item) => item.id === id ? { ...item, reason, needsLogin } : item) })),
      remove: (id) => set((state) => ({ items: state.items.filter((item) => item.id !== id) })),
      removeProject: (projectId) => set((state) => ({ items: state.items.filter((item) => item.projectId !== projectId) })),
    }),
    {
      name: "content-studio-unsaved",
      partialize: (state) => ({ items: state.items }),
      storage: {
        getItem: (name) => {
          try {
            return JSON.parse(localStorage.getItem(name) || "null");
          } catch {
            return null;
          }
        },
        setItem: (name, value) => {
          try {
            localStorage.setItem(name, JSON.stringify(value));
          } catch {
            // Hết chỗ lưu: bài vẫn còn trên màn hình đến khi tải lại trang.
          }
        },
        removeItem: (name) => {
          try {
            localStorage.removeItem(name);
          } catch {
            return;
          }
        },
      },
    },
  ),
);
