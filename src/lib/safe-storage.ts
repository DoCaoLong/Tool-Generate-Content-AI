import type { PersistStorage } from "zustand/middleware";

// localStorage cho Zustand persist. Bộ nhớ đầy hoặc bị chặn thì bỏ qua, không làm hỏng thao tác đang chạy.
export function safeStorage<T>(): PersistStorage<T> {
  return {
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
        return;
      }
    },
    removeItem: (name) => {
      try {
        localStorage.removeItem(name);
      } catch {
        return;
      }
    },
  };
}
