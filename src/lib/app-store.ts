"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { guessKeyProvider } from "@/lib/providers";
import type { ContentMode, DiscoveredStyle, Provider } from "@/lib/types";

export type ApiKeys = Partial<Record<Provider, string>>;

// Từ 1280px (xl) bảng tuỳ chọn nằm cạnh ô viết bài; hẹp hơn thì nó là ngăn kéo che lên trên.
export const WIDE_SCREEN_QUERY = "(min-width: 1280px)";

export function isWideScreen() {
  return typeof window === "undefined" || window.matchMedia(WIDE_SCREEN_QUERY).matches;
}

interface AppState {
  selectedProjectId: string | null;
  sidebarOpen: boolean;
  sidebarCollapsed: boolean;
  optionsOpen: boolean;
  provider: Provider;
  model: string;
  apiKeys: ApiKeys;
  composerMode: ContentMode;
  pendingRewrite: { projectId: string; text: string } | null;
  selectedKolId: string | null;
  discoveredStyle: DiscoveredStyle | null;
  selectedSavedStyleId: string | null;
  styleSource: "manual" | "auto" | null;
  setSelectedProjectId: (id: string | null) => void;
  setSidebarOpen: (open: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setOptionsOpen: (open: boolean) => void;
  setProviderConfig: (provider: Provider, model: string) => void;
  setApiKeys: (apiKeys: ApiKeys) => void;
  setComposerMode: (mode: ContentMode) => void;
  setPendingRewrite: (value: { projectId: string; text: string } | null) => void;
  setSelectedKolId: (id: string | null) => void;
  setDiscoveredStyle: (style: DiscoveredStyle | null) => void;
  setSelectedSavedStyleId: (id: string | null) => void;
  setStyleSource: (source: "manual" | "auto" | null) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      selectedProjectId: null,
      sidebarOpen: false,
      sidebarCollapsed: false,
      optionsOpen: isWideScreen(),
      provider: "openai",
      model: "gpt-5.6-terra",
      apiKeys: {},
      composerMode: "new",
      pendingRewrite: null,
      selectedKolId: null,
      discoveredStyle: null,
      selectedSavedStyleId: null,
      styleSource: null,
      setSelectedProjectId: (selectedProjectId) => set({ selectedProjectId, sidebarOpen: false }),
      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      setOptionsOpen: (optionsOpen) => set({ optionsOpen }),
      setProviderConfig: (provider, model) => set({ provider, model }),
      setApiKeys: (apiKeys) => set({ apiKeys }),
      setComposerMode: (composerMode) => set({ composerMode }),
      setPendingRewrite: (pendingRewrite) => set({ pendingRewrite }),
      setSelectedKolId: (selectedKolId) => set({ selectedKolId }),
      setDiscoveredStyle: (discoveredStyle) => set({ discoveredStyle }),
      setSelectedSavedStyleId: (selectedSavedStyleId) => set({ selectedSavedStyleId }),
      setStyleSource: (styleSource) => set({ styleSource }),
    }),
    {
      name: "content-studio-preferences",
      version: 1,
      migrate: (persisted) => {
        const { apiKey, ...rest } = (persisted || {}) as Partial<AppState> & { apiKey?: string };
        const key = (apiKey || "").trim();
        return { ...rest, apiKeys: key ? { [guessKeyProvider(key, rest.provider || "openai")]: key } : {} } as AppState;
      },
      partialize: (state) => ({ provider: state.provider, model: state.model, apiKeys: state.apiKeys, selectedKolId: state.selectedKolId, discoveredStyle: state.discoveredStyle, selectedSavedStyleId: state.selectedSavedStyleId, styleSource: state.styleSource, sidebarCollapsed: state.sidebarCollapsed }),
    },
  ),
);

// API key của nhà cung cấp AI đang chọn.
export function selectActiveApiKey(state: AppState) {
  return state.apiKeys[state.provider] || "";
}
