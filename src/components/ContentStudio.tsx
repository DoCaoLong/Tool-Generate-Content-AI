"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, Compass, Copy, FileText, Folder, Menu, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Pencil, Plus, RotateCcw, Send, SlidersHorizontal, Sparkles, Trash2, TriangleAlert, UserRound, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { FormProvider, useForm, useFormContext, useWatch } from "react-hook-form";
import { z } from "zod";
import { usePathname, useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import AuthScreen from "@/components/AuthScreen";
import DiscoverPanel from "@/components/DiscoverPanel";
import NucleusPanel from "@/components/NucleusPanel";
import HelpPage from "@/components/HelpPage";
import KOLStylePicker from "@/components/KOLStylePicker";
import StyleQuickPicker from "@/components/StyleQuickPicker";
import ProfileMenu from "@/components/ProfileMenu";
import ProfilePage from "@/components/ProfilePage";
import SettingsPage from "@/components/SettingsPage";
import StyleLibraryPage from "@/components/StyleLibraryPage";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { generateWithProvider } from "@/lib/api-client";
import { rememberModel, useAiSettings } from "@/lib/ai-settings-client";
import { isWideScreen, selectActiveApiKey, useAppStore, WIDE_SCREEN_QUERY } from "@/lib/app-store";
import { clearDrafts, readDraft, writeDraft } from "@/lib/drafts";
import { generationInputSchema, MAX_SOURCE_LENGTH, type GenerationPayload } from "@/lib/generation-schema";
import { apiRequest, ApiError } from "@/lib/http";
import { buildContentPrompt, writingAngles } from "@/lib/prompt-builder";
import { WeeklyPostsChip } from "@/components/NucleusPostProgress";
import { countPostsThisWeek, matchNucleusCampaign } from "@/lib/post-limit";
import { fetchNucleusWeeklyLimits, nucleusCacheOptions, nucleusKeys } from "@/lib/nucleus-query";
import { getKOLStyle } from "@/lib/kol-styles";
import { styleDisplayName } from "@/lib/project-style-label";
import { forgetBrowserAccessCode } from "@/lib/sorsa-access";
import { displayWritingStyle, emptyWritingStyle, writingStyleChosen, writingStyleEqual } from "@/lib/writing-style";
import { applyWritingStyle, bindWritingProject, commitWritingStyle, saveProjectWritingStyle } from "@/lib/writing-style-client";
import { providerLabels, providerModels, providers } from "@/lib/providers";
import { useUnsavedStore, type UnsavedGeneration } from "@/lib/unsaved-store";
import { prefetchNucleusList } from "@/lib/nucleus-query";
import type { ApiKeys, DiscoveredTweet, Generation, Project, ProjectContentOptions, ProjectWritingStyle, Provider, SavedStyle, UserProfile } from "@/lib/types";

const REWRITE_TOPIC = "Viết lại nội dung đã nhập.";

const formSchema = z.object({
  mode: z.enum(["new", "rewrite"]),
  kolStyle: z.object({ id: z.string(), name: z.string(), instruction: z.string() }).nullable(),
  discoveredStyle: z.object({ username: z.string(), projectName: z.string(), samples: z.array(z.object({ id: z.string(), text: z.string() })) }).nullable(),
  libraryStyle: z.object({ id: z.string(), name: z.string(), instruction: z.string(), samples: z.array(z.object({ id: z.string(), text: z.string() })) }).nullable(),
  topic: z.string().trim(),
  sourceText: z.string(),
  rules: z.string(),
  documents: z.string(),
  keywords: z.string(),
  language: z.string(),
  tone: z.string(),
  length: z.string(),
  customInstructions: z.string(),
  writeFromLatest: z.boolean(),
  angle: z.string(),
  creativity: z.string(),
  latestMention: z.string(),
  provider: z.enum(["openai", "gemini", "deepseek", "anthropic", "xai", "openrouter"]),
  model: z.string().min(1),
  apiKey: z.string().min(1, "Bạn cần nhập API key."),
}).superRefine((values, context) => {
  if (values.mode === "rewrite") {
    if (!values.sourceText.trim()) context.addIssue({ code: "custom", path: ["sourceText"], message: "Hãy dán nội dung cần viết lại vào ô nhập." });
    return;
  }
  const hasStyle = Boolean(values.kolStyle || values.discoveredStyle || values.libraryStyle);
  const hasMaterial = Boolean(values.rules.trim() || values.documents.trim() || hasStyle);
  if (!values.topic.trim() && !hasMaterial) {
    context.addIssue({ code: "custom", path: ["topic"], message: "Vui lòng nhập chủ đề hoặc ý tưởng." });
  }
});

function fallbackTopic(values: Pick<ComposerValues, "mode" | "rules" | "documents" | "kolStyle" | "discoveredStyle" | "libraryStyle">) {
  if (values.mode === "rewrite") return REWRITE_TOPIC;
  const hasRules = Boolean(values.rules.trim() || values.documents.trim());
  const hasStyle = Boolean(values.kolStyle || values.discoveredStyle || values.libraryStyle);
  if (hasRules && hasStyle) return "Viết theo rule, tài liệu và bám sát phong cách đã chọn.";
  if (hasRules) return "Viết theo rule và tài liệu đã có.";
  if (hasStyle) return "Viết bám sát phong cách đã chọn.";
  return "";
}

type ComposerValues = z.infer<typeof formSchema>;

// Dữ liệu sẽ lưu vào lịch sử. Ném lỗi khi server chắc chắn từ chối, để không gọi AI rồi mất bài.
function generationPayload(values: ComposerValues): GenerationPayload {
  const parsed = generationInputSchema.safeParse({ ...values, topic: values.topic.trim() || fallbackTopic(values) });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message || "Nội dung chưa hợp lệ.");
  return parsed.data;
}

function saveGeneration(projectId: string, item: Pick<UnsavedGeneration, "input" | "output" | "truncated">) {
  return apiRequest<{ generation: Generation }>(`/api/projects/${projectId}/generations`, { method: "POST", body: JSON.stringify({ input: item.input, output: item.output, truncated: item.truncated }) });
}

function isSessionExpired(error: unknown) {
  return error instanceof ApiError && error.status === 401;
}

const projectOptionFieldNames: Array<keyof ProjectContentOptions> = ["keywords", "rules", "documents", "language", "tone", "length", "customInstructions", "writeFromLatest", "latestMention"];
const tuningSelectClass = "h-10 w-full rounded-xl border border-slate-200 bg-white pl-3 text-sm font-normal text-slate-800 outline-none focus:border-emerald-400";
const quickSelectClass = "h-8 w-full truncate rounded-lg border border-slate-200 bg-slate-50 pl-2 pr-6 text-[11px] text-slate-700 outline-none focus:border-emerald-400";
const toneOptions = [
  ["natural", "Tự nhiên"],
  ["professional", "Chuyên nghiệp"],
  ["casual", "Gần gũi"],
  ["educational", "Giáo dục"],
  ["storytelling", "Kể chuyện"],
  ["persuasive", "Thuyết phục"],
  ["inspirational", "Truyền cảm hứng"],
  ["witty", "Hóm hỉnh"],
  ["authoritative", "Uy tín chuyên gia"],
  ["empathetic", "Đồng cảm"],
  ["bold", "Táo bạo"],
  ["analytical", "Phân tích"],
  ["concise", "Ngắn gọn"],
  ["luxurious", "Sang trọng"],
  ["provocative", "Gợi tranh luận"],
] as const;

function projectOptionsFromForm(values: ComposerValues): ProjectContentOptions {
  return {
    keywords: values.keywords,
    rules: values.rules,
    documents: values.documents,
    language: values.language,
    tone: values.tone,
    length: values.length,
    customInstructions: values.customInstructions,
    writeFromLatest: values.writeFromLatest,
    latestMention: values.latestMention,
  };
}

export default function ContentStudio() {
  const me = useQuery({ queryKey: ["me"], queryFn: () => apiRequest<{ user: UserProfile }>("/api/auth/me") });

  if (me.isLoading) return <div className="grid min-h-screen place-items-center bg-[#f7f7f4]"><Sparkles className="h-7 w-7 animate-pulse text-emerald-600" /></div>;
  if (me.error instanceof ApiError && me.error.status === 401) return <AuthScreen />;
  if (!me.data) return <div className="grid min-h-screen place-items-center px-6 text-center text-sm text-red-600">{me.error?.message || "Không thể kết nối tới backend."}</div>;

  return <Workspace user={me.data.user} />;
}

function Workspace({ user }: { user: UserProfile }) {
  const queryClient = useQueryClient();
  useEffect(() => { forgetBrowserAccessCode(); }, []);
  const pathname = usePathname();
  const router = useRouter();
  const storedProjectId = useAppStore((state) => state.selectedProjectId);
  const setSelectedProjectId = useAppStore((state) => state.setSelectedProjectId);
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);
  const setSidebarOpen = useAppStore((state) => state.setSidebarOpen);
  const sidebarCollapsed = useAppStore((state) => state.sidebarCollapsed);
  const setSidebarCollapsed = useAppStore((state) => state.setSidebarCollapsed);
  const optionsOpen = useAppStore((state) => state.optionsOpen);
  const setOptionsOpen = useAppStore((state) => state.setOptionsOpen);
  const composerMode = useAppStore((state) => state.composerMode);
  const setComposerMode = useAppStore((state) => state.setComposerMode);
  const selectedKolId = useAppStore((state) => state.selectedKolId);
  const discoveredStyle = useAppStore((state) => state.discoveredStyle);
  const selectedSavedStyleId = useAppStore((state) => state.selectedSavedStyleId);
  useEffect(() => {
    // Thu hẹp cửa sổ hoặc xoay máy: đóng bảng tuỳ chọn để nó không che ô viết bài.
    const query = window.matchMedia(WIDE_SCREEN_QUERY);
    const onChange = (event: MediaQueryListEvent) => { if (!event.matches) setOptionsOpen(false); };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [setOptionsOpen]);
  const removeUnsavedProject = useUnsavedStore((state) => state.removeProject);
  const [homeWriting] = useState(() => {
    const state = useAppStore.getState();
    const chosen = Boolean(state.selectedKolId || state.selectedSavedStyleId || state.discoveredStyle);
    const style: ProjectWritingStyle | null = chosen && state.styleSource !== "auto" ? {
      kolId: state.selectedKolId,
      savedStyleId: state.selectedSavedStyleId,
      discovered: state.discoveredStyle,
      source: "manual",
    } : null;
    return { projectId: state.selectedProjectId, style };
  });
  const [createOpen, setCreateOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: () => apiRequest<{ projects: Project[] }>("/api/projects") });
  const stylesQuery = useQuery({ queryKey: ["styles"], queryFn: () => apiRequest<{ styles: SavedStyle[] }>("/api/styles") });
  const aiSettings = useAiSettings();
  const projects = useMemo(() => projectsQuery.data?.projects || [], [projectsQuery.data?.projects]);
  const savedStyles = useMemo(() => stylesQuery.data?.styles || [], [stylesQuery.data?.styles]);
  const projectRoute = pathname.match(/^\/projects\/([^/]+)(?:\/(new|rewrite))?$/);
  const routeProjectId = projectRoute?.[1] || null;
  const routeMode = projectRoute?.[2] as "new" | "rewrite" | undefined;
  const selectedProjectId = routeProjectId || storedProjectId;
  const activeProject = projects.find((project) => project.id === selectedProjectId) || null;
  const isProjectRoute = pathname.startsWith("/projects");
  const isDiscoverRoute = pathname === "/discover";
  const isNucleusRoute = pathname === "/nucleus" || pathname.startsWith("/nucleus/");
  const isStylesRoute = pathname === "/styles";
  const isSettingsRoute = pathname === "/settings";
  const isProfileRoute = pathname === "/profile";
  const isHelpRoute = pathname === "/help";
  const stylesReady = Boolean(stylesQuery.data);
  const migrateStyle = activeProject && !activeProject.writingStyle && activeProject.id === homeWriting.projectId ? homeWriting.style : null;
  const activeWritingStyle = activeProject ? displayWritingStyle(activeProject, savedStyles, migrateStyle, stylesReady) : null;
  const selectedSavedStyle = savedStyles.find((style) => style.id === (isProjectRoute && activeProject ? activeWritingStyle?.savedStyleId : selectedSavedStyleId)) || null;
  const sidebarKolId = isProjectRoute && activeProject ? activeWritingStyle?.kolId || null : selectedKolId;
  const sidebarDiscovered = isProjectRoute && activeProject ? activeWritingStyle?.discovered || null : discoveredStyle;

  useEffect(() => {
    if (!isProjectRoute || projectsQuery.isPending || !projectsQuery.data) return;
    if (projects.length && !activeProject) {
      setSelectedProjectId(projects[0].id);
      router.replace(`/projects/${projects[0].id}/${composerMode}`);
    }
    if (!projects.length) {
      if (selectedProjectId) setSelectedProjectId(null);
      setOptionsOpen(false);
    }
  }, [activeProject, composerMode, isProjectRoute, projects, projectsQuery.data, projectsQuery.isPending, router, selectedProjectId, setOptionsOpen, setSelectedProjectId]);

  useEffect(() => {
    if (!isProjectRoute || !activeProject) return;
    if (routeMode && routeMode !== composerMode) setComposerMode(routeMode);
    if (!routeMode) router.replace(`/projects/${activeProject.id}/${composerMode}`);
  }, [activeProject, composerMode, isProjectRoute, routeMode, router, setComposerMode]);

  useEffect(() => {
    bindWritingProject(isProjectRoute ? activeProject?.id || storedProjectId : storedProjectId);
  }, [activeProject?.id, isProjectRoute, storedProjectId]);

  useEffect(() => {
    if (!isProjectRoute || !activeProject || !stylesQuery.data) return;
    const migrate = !activeProject.writingStyle && activeProject.id === homeWriting.projectId ? homeWriting.style : null;
    const desired = displayWritingStyle(activeProject, savedStyles, migrate, true);
    const stored = activeProject.writingStyle ?? null;
    if (desired && !writingStyleEqual(stored, desired)) {
      void saveProjectWritingStyle(queryClient, activeProject.id, desired);
    } else if (!desired && writingStyleChosen(stored)) {
      void saveProjectWritingStyle(queryClient, activeProject.id, emptyWritingStyle());
    }
    const state = useAppStore.getState();
    const applied: ProjectWritingStyle | null = state.selectedKolId || state.selectedSavedStyleId || state.discoveredStyle ? {
      kolId: state.selectedKolId,
      savedStyleId: state.selectedSavedStyleId,
      discovered: state.discoveredStyle,
      source: state.styleSource === "auto" ? "auto" : "manual",
    } : null;
    if (!writingStyleEqual(applied, desired)) applyWritingStyle(desired);
  }, [activeProject, homeWriting, isProjectRoute, queryClient, savedStyles, stylesQuery.data]);

  const logout = useMutation({
    mutationFn: () => apiRequest<{ ok: true }>("/api/auth/logout", { method: "POST" }),
    onSuccess: () => { queryClient.clear(); window.location.reload(); },
  });

  const removeProject = useMutation({
    mutationFn: (id: string) => apiRequest<{ ok: true }>(`/api/projects/${id}`, { method: "DELETE" }),
    onSuccess: (_, id) => { clearDrafts(id); removeUnsavedProject(id); if (selectedProjectId === id) { setSelectedProjectId(null); router.push("/projects"); } setProjectToDelete(null); queryClient.invalidateQueries({ queryKey: ["projects"] }); },
  });

  return (
    <div className="h-screen overflow-hidden bg-[#f7f7f4] text-slate-900">
      {sidebarOpen && <button aria-label="Đóng danh sách dự án" className="fixed inset-0 z-30 bg-black/35 md:hidden" onClick={() => setSidebarOpen(false)} />}
      <aside className={`fixed inset-y-0 left-0 z-40 flex flex-col overflow-visible bg-[#171717] text-white transition-[width,transform] duration-200 md:translate-x-0 ${sidebarOpen ? "translate-x-0" : "-translate-x-full"} ${sidebarCollapsed ? "w-[280px] md:w-[72px]" : "w-[280px]"}`}>
        <div className={`flex h-16 items-center ${sidebarCollapsed ? "justify-center px-2 md:px-0" : "justify-between px-4"}`}>
          <div className="flex items-center gap-2.5 font-semibold"><Image src="/icon.png" alt="Content Studio" width={32} height={32} priority className="h-8 w-8 rounded-lg object-cover" /><span className={sidebarCollapsed ? "md:hidden" : undefined}>Content Studio</span></div>
          <button className={`rounded-lg p-2 text-slate-400 hover:bg-white/10 md:hidden ${sidebarCollapsed ? "hidden" : ""}`} onClick={() => setSidebarOpen(false)}><ChevronLeft className="h-5 w-5" /></button>
        </div>
        <div className={`pb-4 ${sidebarCollapsed ? "px-3 md:px-2" : "px-3"}`}>
          <div className="space-y-1">
            <button type="button" aria-label="Dự án mới" title={sidebarCollapsed ? "Dự án mới" : undefined} className={`flex h-11 w-full items-center rounded-xl text-sm transition-colors ${sidebarCollapsed ? "justify-center px-0" : "gap-3 px-3 text-left"} text-slate-300 hover:bg-white/5 hover:text-white`} onClick={() => setCreateOpen(true)}><Plus className="h-4 w-4 shrink-0" /><span className={`flex-1 ${sidebarCollapsed ? "md:hidden" : ""}`}>Dự án mới</span></button>
            <KOLStylePicker selectedId={sidebarKolId} customStyle={sidebarDiscovered} selectedSavedStyle={selectedSavedStyle} collapsed={sidebarCollapsed} />
            <button title={sidebarCollapsed ? "Khám phá" : undefined} className={`flex h-11 w-full items-center rounded-xl text-sm transition-colors ${sidebarCollapsed ? "justify-center px-0" : "gap-3 px-3 text-left"} ${isDiscoverRoute ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5 hover:text-white"}`} onClick={() => { router.push("/discover"); setSidebarOpen(false); }}><Compass className="h-4 w-4 shrink-0 text-emerald-400" /><span className={`flex-1 ${sidebarCollapsed ? "md:hidden" : ""}`}>Khám phá</span></button>
            <button title={sidebarCollapsed ? "Nucleus" : undefined} className={`flex h-11 w-full items-center rounded-xl text-sm transition-colors ${sidebarCollapsed ? "justify-center px-0" : "gap-3 px-3 text-left"} ${isNucleusRoute ? "bg-white/10 text-white" : "text-slate-300 hover:bg-white/5 hover:text-white"}`} onMouseEnter={() => prefetchNucleusList(queryClient)} onFocus={() => prefetchNucleusList(queryClient)} onClick={() => { router.push("/nucleus"); setSidebarOpen(false); }}><Image src="/nucleus-logo.png" alt="Nucleus" width={18} height={18} className="h-4 w-4 shrink-0 rounded-sm object-contain" /><span className={`flex-1 ${sidebarCollapsed ? "md:hidden" : ""}`}>Nucleus</span>{!sidebarCollapsed && <span className="rounded-full bg-cyan-400/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">InfoFi</span>}</button>
          </div>
        </div>
        <div className={`sidebar-projects flex-1 overflow-y-auto ${sidebarCollapsed ? "px-3 md:px-2" : "px-3"}`}>
          <p className={`px-2 pb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 ${sidebarCollapsed ? "md:hidden" : ""}`}>Dự án của bạn</p>
          <div className="space-y-1">
            {projects.map((project) => (
              <div key={project.id} className={`group flex h-11 items-center rounded-xl ${selectedProjectId === project.id ? "bg-white/10" : "hover:bg-white/5"}`}>
                <button title={sidebarCollapsed ? project.name : undefined} className={`flex h-full min-w-0 flex-1 items-center text-left ${sidebarCollapsed ? "justify-center px-0" : "gap-3 px-3"}`} onClick={() => { setSelectedProjectId(project.id); router.push(`/projects/${project.id}/${composerMode}`); setSidebarOpen(false); }}>
                  <ProjectNavIcon src={project.imageUrl} />
                  <span className={`block truncate text-sm ${sidebarCollapsed ? "md:hidden" : ""}`}>{project.name}</span>
                </button>
                <div className={`mr-2 flex shrink-0 items-center opacity-100 transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100 ${sidebarCollapsed ? "md:hidden" : ""}`}>
                  <button aria-label={`Đổi tên ${project.name}`} className="rounded-md p-1.5 text-slate-500 hover:bg-white/10 hover:text-white" onClick={() => setEditingProject(project)}><Pencil className="h-3.5 w-3.5" /></button>
                  <button aria-label={`Xoá ${project.name}`} className="rounded-md p-1.5 text-slate-500 hover:bg-white/10 hover:text-red-300" onClick={() => setProjectToDelete(project)}><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
          </div>
        </div>
        <ProfileMenu user={user} onLogout={() => logout.mutate()} collapsed={sidebarCollapsed} />
      </aside>

      <div className={`flex h-full flex-col transition-[margin] duration-200 ${sidebarCollapsed ? "md:ml-[72px]" : "md:ml-[280px]"} ${isProjectRoute && activeProject && optionsOpen ? "xl:mr-[340px]" : ""}`}>
        <header className="relative flex h-16 shrink-0 items-center justify-between border-b border-slate-200/80 bg-[#f7f7f4]/90 px-4 backdrop-blur md:px-6">
          <div className="flex min-w-0 items-center gap-3"><button className="rounded-lg p-2 hover:bg-slate-200 md:hidden" onClick={() => setSidebarOpen(true)}><Menu className="h-5 w-5" /></button><button className="hidden rounded-lg p-2 hover:bg-slate-200 md:grid" aria-label={sidebarCollapsed ? "Mở rộng menu" : "Thu gọn menu"} title={sidebarCollapsed ? "Mở rộng menu" : "Thu gọn menu"} onClick={() => setSidebarCollapsed(!sidebarCollapsed)}>{sidebarCollapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}</button><div className={`min-w-0 ${isProjectRoute ? "hidden sm:block" : ""}`}><h1 className="max-w-52 truncate text-sm font-semibold">{isProjectRoute ? activeProject?.name || "Dự án" : isDiscoverRoute ? "Khám phá phong cách" : isNucleusRoute ? "Nucleus" : isStylesRoute ? "Thư viện phong cách" : isSettingsRoute ? "Cài đặt" : isProfileRoute ? "Hồ sơ" : "Trợ giúp"}</h1>{isProjectRoute && activeProject?.description && <p className="hidden max-w-44 truncate text-xs text-slate-500 lg:block">{activeProject.description}</p>}</div></div>
          {isProjectRoute && <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 rounded-full border border-slate-200/80 bg-slate-200/60 p-1 shadow-xs" role="tablist" aria-label="Chế độ tạo nội dung">
            <button type="button" role="tab" aria-selected={composerMode === "new"} className={`min-w-[94px] rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${composerMode === "new" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-800"}`} onClick={() => { setComposerMode("new"); if (activeProject) router.push(`/projects/${activeProject.id}/new`); }}>Viết mới</button>
            <button type="button" role="tab" aria-selected={composerMode === "rewrite"} className={`min-w-[94px] rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${composerMode === "rewrite" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-800"}`} onClick={() => { setComposerMode("rewrite"); if (activeProject) router.push(`/projects/${activeProject.id}/rewrite`); }}>Viết lại</button>
          </div>}
          {isProjectRoute && activeProject ? <button className="rounded-lg p-2 text-slate-500 hover:bg-slate-200 hover:text-slate-900" aria-label="Bật tắt bảng tuỳ chọn" onClick={() => setOptionsOpen(!optionsOpen)}>{optionsOpen ? <PanelRightClose className="h-5 w-5" /> : <PanelRightOpen className="h-5 w-5" />}</button> : <span />}
        </header>
        {isDiscoverRoute ? <DiscoverPanel /> : isNucleusRoute ? <NucleusPanel /> : isStylesRoute ? <StyleLibraryPage /> : isSettingsRoute ? aiSettings.isPending ? <PageLoader /> : <SettingsPage key={aiSettings.dataUpdatedAt} /> : isProfileRoute ? <ProfilePage user={user} /> : isHelpRoute ? <HelpPage /> : projectsQuery.isPending || aiSettings.isPending || (isProjectRoute && !activeProject && Boolean(selectedProjectId)) ? <PageLoader /> : activeProject ? <ComposerWorkspace key={activeProject.id} project={activeProject} optionsOpen={optionsOpen} savedStyle={selectedSavedStyle} writingStyle={activeWritingStyle} /> : <EmptyProjects onCreate={() => setCreateOpen(true)} />}
      </div>
      <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} />
      <RenameProjectDialog project={editingProject} onClose={() => setEditingProject(null)} />
      <ConfirmDialog
        open={Boolean(projectToDelete)}
        title="Xoá dự án"
        description={`Xoá dự án “${projectToDelete?.name}” và toàn bộ lịch sử? Hành động này không hoàn tác.`}
        confirmLabel="Xoá"
        destructive
        loading={removeProject.isPending}
        onConfirm={() => { if (projectToDelete) removeProject.mutate(projectToDelete.id); }}
        onOpenChange={(open) => { if (!open && !removeProject.isPending) setProjectToDelete(null); }}
      />
    </div>
  );
}

function PageLoader() {
  return <div className="grid flex-1 place-items-center"><Sparkles className="h-7 w-7 animate-pulse text-emerald-600" /></div>;
}

function EmptyProjects({ onCreate }: { onCreate: () => void }) {
  return <div className="grid flex-1 place-items-center px-6"><div className="max-w-md text-center"><div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-100 text-emerald-700"><FileText className="h-6 w-6" /></div><h2 className="mt-5 text-2xl font-semibold tracking-tight">Tạo dự án đầu tiên</h2><p className="mt-2 text-sm leading-6 text-slate-500">Mỗi dự án giữ riêng brief, các tuỳ chọn và toàn bộ nội dung bạn đã tạo.</p><Button className="mt-6 rounded-xl bg-slate-950 text-white hover:bg-slate-800" onClick={onCreate}><Plus className="mr-2 h-4 w-4" />Tạo dự án</Button></div></div>;
}

function CreateProjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const setSelectedProjectId = useAppStore((state) => state.setSelectedProjectId);
  const setOptionsOpen = useAppStore((state) => state.setOptionsOpen);
  const form = useForm<{ name: string; description: string }>({ defaultValues: { name: "", description: "" } });
  const mutation = useMutation({
    mutationFn: (values: { name: string; description: string }) => apiRequest<{ project: Project }>("/api/projects", { method: "POST", body: JSON.stringify(values) }),
    onSuccess: async ({ project }) => { await queryClient.invalidateQueries({ queryKey: ["projects"] }); setSelectedProjectId(project.id); setOptionsOpen(isWideScreen()); router.push(`/projects/${project.id}/new`); form.reset(); onOpenChange(false); },
  });
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="rounded-2xl sm:max-w-md"><DialogHeader><DialogTitle>Tạo dự án mới</DialogTitle><DialogDescription>Dự án giúp bạn gom nội dung và lịch sử theo từng chủ đề.</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={form.handleSubmit((values) => mutation.mutate(values))}><label className="block text-sm font-medium">Tên dự án<Input autoFocus className="mt-2 rounded-xl" placeholder="Ví dụ: Chuỗi bài ra mắt sản phẩm" {...form.register("name", { required: true, maxLength: 80 })} /></label><label className="block text-sm font-medium">Mô tả <span className="font-normal text-slate-400">(không bắt buộc)</span><Textarea className="mt-2 min-h-24 rounded-xl" placeholder="Mục tiêu hoặc bối cảnh ngắn..." {...form.register("description", { maxLength: 240 })} /></label>{mutation.error && <p className="text-sm text-red-600">{mutation.error.message}</p>}<DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Huỷ</Button><Button className="bg-slate-950 text-white hover:bg-slate-800" disabled={mutation.isPending}>{mutation.isPending ? "Đang tạo..." : "Tạo dự án"}</Button></DialogFooter></form></DialogContent></Dialog>;
}

function RenameProjectDialog({ project, onClose }: { project: Project | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const form = useForm<{ name: string }>({ defaultValues: { name: "" } });
  useEffect(() => {
    if (project) form.reset({ name: project.name });
  }, [form, project]);
  const mutation = useMutation({
    mutationFn: ({ id, name, description }: { id: string; name: string; description: string }) => apiRequest<{ project: Project }>(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify({ name, description }) }),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["projects"] }); onClose(); },
  });
  const close = () => { if (!mutation.isPending) { mutation.reset(); onClose(); } };
  return <Dialog open={Boolean(project)} onOpenChange={(open) => { if (!open) close(); }}><DialogContent className="rounded-2xl sm:max-w-md"><DialogHeader><DialogTitle>Đổi tên dự án</DialogTitle><DialogDescription>Tên mới sẽ được cập nhật trong danh sách dự án và thanh tiêu đề.</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={form.handleSubmit(({ name }) => project && mutation.mutate({ id: project.id, name: name.trim(), description: project.description }))}><label className="block text-sm font-medium">Tên dự án<Input autoFocus className="mt-2 rounded-xl" {...form.register("name", { required: "Hãy nhập tên dự án.", maxLength: { value: 80, message: "Tên dự án tối đa 80 ký tự." }, validate: (value) => Boolean(value.trim()) || "Hãy nhập tên dự án." })} /></label>{(form.formState.errors.name || mutation.error) && <p className="text-sm text-red-600">{mutation.error?.message || form.formState.errors.name?.message}</p>}<DialogFooter><Button type="button" variant="outline" disabled={mutation.isPending} onClick={close}>Huỷ</Button><Button className="bg-slate-950 text-white hover:bg-slate-800" disabled={mutation.isPending}>{mutation.isPending ? "Đang lưu..." : "Lưu tên mới"}</Button></DialogFooter></form></DialogContent></Dialog>;
}

function ComposerWorkspace({ project, optionsOpen, savedStyle, writingStyle }: { project: Project; optionsOpen: boolean; savedStyle: SavedStyle | null; writingStyle: ProjectWritingStyle | null }) {
  const queryClient = useQueryClient();
  const savedProvider = useAppStore((state) => state.provider);
  const savedModel = useAppStore((state) => state.model);
  const activeApiKey = useAppStore(selectActiveApiKey);
  const aiSettings = useAiSettings();
  const apiKeys = useAppStore((state) => state.apiKeys);
  const composerMode = useAppStore((state) => state.composerMode);
  const selectedKolId = writingStyle?.kolId || null;
  const discoveredStyle = writingStyle?.discovered || null;
  const setProviderConfig = useAppStore((state) => state.setProviderConfig);
  const promptQuery = useQuery({ queryKey: ["prompt-styles"], queryFn: () => apiRequest<{ styles: Array<{ id: string; name: string; style?: string; content: string }> }>("/api/prompt-styles") });
  const selectedKOL = promptQuery.data?.styles.find((style) => style.id === selectedKolId) || getKOLStyle(selectedKolId);
  const styleLabel = savedStyle ? styleDisplayName(savedStyle) : selectedKOL?.name || (discoveredStyle ? `@${discoveredStyle.username}` : null);
  const [optionsSaveState, setOptionsSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [fetchingLatest, setFetchingLatest] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [latestNote, setLatestNote] = useState<string | null>(null);
  const form = useForm<ComposerValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { mode: composerMode, kolStyle: selectedKOL ? { id: selectedKOL.id, name: selectedKOL.name, instruction: selectedKOL.style || selectedKOL.content } : null, discoveredStyle, libraryStyle: savedStyle ? { id: savedStyle.id, name: styleLabel || savedStyle.name, instruction: savedStyle.instruction, samples: savedStyle.samples } : null, topic: readDraft(project.id, "new"), sourceText: composerMode === "rewrite" ? readDraft(project.id, "rewrite") : "", angle: "auto", creativity: "balanced", ...project.contentOptions, provider: savedProvider, model: providerModels[savedProvider].includes(savedModel) ? savedModel : providerModels[savedProvider][0], apiKey: activeApiKey },
  });
  const pendingRewrite = useAppStore((state) => state.pendingRewrite);
  const setPendingRewrite = useAppStore((state) => state.setPendingRewrite);
  useEffect(() => {
    // Bài chọn từ Radar: điền sẵn nội dung nguồn khi mở chế độ Viết lại của đúng dự án.
    if (!pendingRewrite || pendingRewrite.projectId !== project.id || composerMode !== "rewrite") return;
    const text = pendingRewrite.text.slice(0, MAX_SOURCE_LENGTH);
    form.setValue("sourceText", text, { shouldValidate: true });
    writeDraft(project.id, "rewrite", text);
    setPendingRewrite(null);
  }, [composerMode, form, pendingRewrite, project.id, setPendingRewrite]);
  useEffect(() => {
    form.setValue("mode", composerMode, { shouldValidate: true });
    if (composerMode === "new") form.setValue("sourceText", "");
    else if (!form.getValues("sourceText")) form.setValue("sourceText", readDraft(project.id, "rewrite"));
  }, [composerMode, form, project.id]);
  useEffect(() => {
    form.setValue("kolStyle", selectedKOL ? { id: selectedKOL.id, name: selectedKOL.name, instruction: selectedKOL.style || selectedKOL.content } : null);
  }, [form, selectedKOL]);
  useEffect(() => {
    form.setValue("discoveredStyle", discoveredStyle);
  }, [discoveredStyle, form]);
  useEffect(() => {
    form.setValue("libraryStyle", savedStyle ? { id: savedStyle.id, name: styleLabel || savedStyle.name, instruction: savedStyle.instruction, samples: savedStyle.samples } : null);
  }, [form, savedStyle, styleLabel]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let hasPendingChanges = false;
    let active = true;

    const persistOptions = async (showStatus: boolean) => {
      const contentOptions = projectOptionsFromForm(form.getValues());
      if (showStatus && active) setOptionsSaveState("saving");
      try {
        await apiRequest<{ contentOptions: ProjectContentOptions }>(`/api/projects/${project.id}/options`, { method: "PATCH", body: JSON.stringify(contentOptions) });
        queryClient.setQueryData<{ projects: Project[] }>(["projects"], (current) => current ? { projects: current.projects.map((item) => item.id === project.id ? { ...item, contentOptions } : item) } : current);
        if (showStatus && active) setOptionsSaveState("saved");
      } catch {
        if (showStatus && active) setOptionsSaveState("error");
      }
    };

    const unsubscribe = form.subscribe({
      name: projectOptionFieldNames,
      formState: { values: true },
      callback: () => {
      hasPendingChanges = true;
      setOptionsSaveState("saving");
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        hasPendingChanges = false;
        void persistOptions(true);
      }, 600);
      },
    });

    return () => {
      active = false;
      unsubscribe();
      if (timer) clearTimeout(timer);
      if (hasPendingChanges) void persistOptions(false);
    };
  }, [form, project.id, queryClient]);
  const history = useQuery({
    queryKey: ["generations", project.id],
    queryFn: () => apiRequest<{ generations: Generation[] }>(`/api/projects/${project.id}/generations`),
  });
  const items = history.data?.generations || [];
  const listRef = useRef<HTMLDivElement>(null);
  const [pendingTurn, setPendingTurn] = useState<{ topic: string; mode: "new" | "rewrite"; source: string; startedAt: number } | null>(null);
  const pendingVisible = Boolean(pendingTurn && !items.some((item) => item.input.topic === pendingTurn.topic && new Date(item.createdAt).getTime() >= pendingTurn.startedAt - 2000));
  const fromLatest = useWatch({ control: form.control, name: "writeFromLatest" });
  const latestMentionValue = useWatch({ control: form.control, name: "latestMention" }) || "";
  const latestMentionHandle = latestMentionValue.trim().replace(/^@/, "");
  const latestMentionValid = /^[A-Za-z0-9_]{1,15}$/.test(latestMentionHandle);
  const latestMentionQuery = `@${latestMentionHandle}`;
  const activeProvider = useWatch({ control: form.control, name: "provider" });
  const activeModel = useWatch({ control: form.control, name: "model" });
  const allUnsaved = useUnsavedStore((state) => state.items);
  const unsavedItems = useMemo(() => allUnsaved.filter((item) => item.projectId === project.id), [allUnsaved, project.id]);
  const addUnsaved = useUnsavedStore((state) => state.add);
  const generating = useIsMutating({ mutationKey: ["generate", project.id] }) > 0;
  const activeKeywords = useWatch({ control: form.control, name: "keywords" });
  const projectDocuments = useWatch({ control: form.control, name: "documents" }) || "";
  const weeklyCampaigns = useQuery({ queryKey: nucleusKeys.weeklyLimits(), queryFn: fetchNucleusWeeklyLimits, ...nucleusCacheOptions, staleTime: 30 * 60_000 });
  const weeklyLimit = useMemo(() => matchNucleusCampaign(weeklyCampaigns.data?.campaigns || [], { name: project.name, documents: projectDocuments })?.limit ?? null, [weeklyCampaigns.data, project.name, projectDocuments]);
  const weeklyCount = countPostsThisWeek(items.map((item) => item.createdAt));
  const keywordChips = useMemo(() => Array.from(new Set(activeKeywords.split(/[\n,]/).map((keyword) => keyword.trim()).filter(Boolean))), [activeKeywords]);

  const generate = useMutation({
    mutationKey: ["generate", project.id],
    mutationFn: async (values: ComposerValues) => {
      const payload = generationPayload(values);
      setProviderConfig(values.provider, values.model);
      // Phiên hết hạn thì dừng ở đây, trước khi tốn tiền gọi AI.
      await apiRequest("/api/auth/me").catch((error) => {
        if (isSessionExpired(error)) throw new ApiError("Phiên đăng nhập đã hết hạn. Nội dung bạn nhập vẫn được giữ lại.", 401);
        throw error instanceof ApiError ? error : new Error("Không kết nối được tới máy chủ. Hãy kiểm tra mạng rồi thử lại.");
      });
      const recentOpenings = items.slice(-3).map((item) => item.output.trim().slice(0, 140));
      const prompt = buildContentPrompt({ ...payload, topic: values.topic.trim(), angle: values.angle, creativity: values.creativity, recentOpenings });
      const result = await generateWithProvider(values.provider, { apiKey: values.apiKey, model: values.model, prompt });
      if (!result.success || !result.content) throw new Error(result.error || "Không thể tạo nội dung.");
      const generated = { input: payload, output: result.content, truncated: Boolean(result.truncated) };
      try {
        await saveGeneration(project.id, generated);
      } catch (error) {
        // Bài đã viết xong thì không được mất: giữ lại trên máy để người dùng sao chép hoặc lưu lại.
        const createdAt = new Date().toISOString();
        addUnsaved({ ...generated, id: `${createdAt}-${Math.random().toString(36).slice(2, 8)}`, projectId: project.id, createdAt, reason: error instanceof ApiError ? error.message : "Không kết nối được tới máy chủ.", needsLogin: isSessionExpired(error) });
      }
    },
    onMutate: (values) => {
      setPendingTurn({ topic: values.topic.trim() || fallbackTopic(values), mode: values.mode, source: values.sourceText, startedAt: Date.now() });
      // Ở tab Viết lại, ô nhập chứa bài gốc; ở tab Viết mới, ô nhập chứa chủ đề.
      const field = composerMode === "rewrite" ? "sourceText" : "topic";
      form.setValue(field, "");
      form.clearErrors(field);
      writeDraft(project.id, composerMode, "");
      return { mode: composerMode, text: composerMode === "rewrite" ? values.sourceText : values.topic };
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["generations", project.id] });
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      setPendingTurn(null);
    },
    onError: (_error, _values, submitted) => {
      setPendingTurn(null);
      // Trả nội dung đã gửi về ô nhập, trừ khi người dùng đã gõ nội dung khác trong lúc chờ.
      if (!submitted || readDraft(project.id, submitted.mode)) return;
      writeDraft(project.id, submitted.mode, submitted.text);
      const field = submitted.mode === "rewrite" ? "sourceText" : "topic";
      if (!form.getValues(field).trim()) form.setValue(field, submitted.text);
    },
  });

  useEffect(() => {
    const node = listRef.current;
    if (!node) return;
    requestAnimationFrame(() => node.scrollTo({ top: node.scrollHeight, behavior: "smooth" }));
  }, [items.length, unsavedItems.length, generating, pendingVisible]);

  const topicField = form.register("topic", { onChange: (event) => writeDraft(project.id, "new", event.target.value) });
  const sourceField = form.register("sourceText", { onChange: (event) => writeDraft(project.id, "rewrite", event.target.value) });
  const submitForm = form.handleSubmit((values) => {
    const submitted = composerMode === "rewrite" ? { ...values, topic: "" } : values;
    try {
      generationPayload(submitted);
    } catch (error) {
      setComposerError(error instanceof Error ? error.message : "Nội dung chưa hợp lệ.");
      return;
    }
    generate.mutate(submitted);
  });
  const submitCompose = async (event?: React.BaseSyntheticEvent) => {
    event?.preventDefault();
    if (generating || fetchingLatest) return;
    setComposerError(null);
    setLatestNote(null);
    if (!fromLatest || !latestMentionHandle || composerMode !== "new") return submitForm();
    if (!latestMentionValid) {
      setComposerError("@mention chưa hợp lệ. Hãy nhập username X của tài khoản, ví dụ @PlayOnMint.");
      return;
    }
    setFetchingLatest(true);
    try {
      const data = await apiRequest<{ tweets: DiscoveredTweet[] }>("/api/discover", { method: "POST", body: JSON.stringify({ username: latestMentionHandle, order: "latest" }) });
      const latest = data.tweets[0];
      if (!latest) {
        // Tài khoản chưa có bài: vẫn viết mới từ rule, tài liệu và phong cách đã chọn.
        setLatestNote(`${latestMentionQuery} chưa có bài đăng nào, đã viết mới từ rule, tài liệu và phong cách đã chọn.`);
        await submitForm();
        return;
      }
      form.setValue("mode", "rewrite");
      form.setValue("sourceText", latest.text);
      try {
        await submitForm();
      } finally {
        form.setValue("mode", composerMode);
        form.setValue("sourceText", "");
      }
    } catch (error) {
      setComposerError(error instanceof Error ? error.message : "Không thể lấy bài mới nhất.");
    } finally {
      setFetchingLatest(false);
    }
  };

  const errorText = composerError || generate.error?.message || form.formState.errors.topic?.message || form.formState.errors.sourceText?.message || null;

  return <FormProvider {...form}><form className="flex min-h-0 flex-1 flex-col" onSubmit={submitCompose}>
    <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-8 sm:px-8"><div className="mx-auto max-w-3xl space-y-8">
      {!history.isLoading && items.length === 0 && unsavedItems.length === 0 && !pendingVisible && !generating && <div className="py-16 text-center"><div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-white shadow-sm ring-1 ring-slate-200"><Sparkles className="h-6 w-6 text-emerald-600" /></div><h2 className="mt-5 text-2xl font-semibold tracking-tight">Bạn muốn viết gì hôm nay?</h2><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">Nhập chủ đề hoặc ý tưởng. Nếu đã có rule, tài liệu hoặc style, có thể gửi trống.</p></div>}
      {items.map((item) => <HistoryTurn key={item.id} item={item} />)}
      {unsavedItems.map((item) => <UnsavedTurn key={item.id} item={item} />)}
      {pendingVisible && pendingTurn && <UserBubble topic={pendingTurn.topic} source={pendingTurn.source} mode={pendingTurn.mode} styleLabel={styleLabel} meta={turnMeta(form.getValues())} />}
      {generating && <div className="flex items-center gap-3 text-sm text-slate-500"><span className="grid h-6 w-6 place-items-center rounded-lg bg-emerald-400 text-slate-950"><Sparkles className="h-3.5 w-3.5" /></span>Đang tạo nội dung...</div>}
    </div></div>
    <div className="shrink-0 px-4 pb-5 sm:px-8"><div className="mx-auto max-w-3xl">
      <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-[0_8px_30px_rgba(15,23,42,0.08)]">
        <div className="mx-2 mb-1 flex flex-wrap items-center gap-1.5">
          <StyleQuickPicker hidden={Boolean(selectedKOL || discoveredStyle || savedStyle)} />
          {(selectedKOL || discoveredStyle || savedStyle) && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 py-1 pl-2.5 pr-1 text-[11px] font-medium text-emerald-700"><UserRound className="h-3 w-3" />Style: {styleLabel}<button type="button" aria-label="Bỏ phong cách" className="ml-0.5 grid h-4 w-4 place-items-center rounded-full text-emerald-700/70 hover:bg-emerald-100 hover:text-emerald-900" onClick={() => { commitWritingStyle(queryClient, null, project.id); form.setValue("kolStyle", null); form.setValue("discoveredStyle", null); form.setValue("libraryStyle", null); }}><X className="h-3 w-3" /></button></span>}
          {latestMentionHandle && composerMode === "new" && <button type="button" aria-pressed={fromLatest} title={`Lấy bài mới nhất do ${latestMentionQuery} đăng rồi viết lại theo phong cách đã chọn`} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ${fromLatest ? "bg-emerald-600 text-white ring-emerald-600" : "bg-white text-emerald-700 ring-emerald-200 hover:bg-emerald-50"}`} onClick={() => { form.setValue("writeFromLatest", !fromLatest); setComposerError(null); }}><Compass className="h-3 w-3" />Viết từ bài mới nhất</button>}
          {keywordChips.slice(0, 6).map((keyword) => <span key={keyword} className="inline-flex max-w-48 items-center truncate rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-700" title={keyword}>Từ khóa: {keyword}</span>)}
          {keywordChips.length > 6 && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500">+{keywordChips.length - 6}</span>}
          {weeklyLimit !== null && <WeeklyPostsChip count={weeklyCount} limit={weeklyLimit} />}
        </div>
        <Textarea key={composerMode} aria-label={composerMode === "rewrite" ? "Nội dung cần viết lại" : "Chủ đề hoặc ý tưởng"} className={`${composerMode === "rewrite" ? "min-h-[132px]" : "min-h-[76px]"} resize-none border-0 bg-transparent p-2 text-[15px] shadow-none focus-visible:ring-0`} placeholder={composerMode === "rewrite" ? "Dán nội dung cần viết lại vào đây. Muốn dặn thêm cách viết, dùng mục Hướng dẫn thêm ở Tuỳ chọn nội dung." : "Nhập chủ đề hoặc ý tưởng. Để trống nếu muốn dùng rule, tài liệu và style."} {...(composerMode === "rewrite" ? sourceField : topicField)} onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void submitCompose(); } }} />
        <ComposerToolbar
          provider={activeProvider}
          model={activeModel}
          apiKeys={apiKeys}
          onModelChange={(provider, model) => { form.setValue("provider", provider); form.setValue("model", model); form.setValue("apiKey", apiKeys[provider] || ""); form.clearErrors("apiKey"); setProviderConfig(provider, model); rememberModel(provider, model); }}
          disabled={generating || fetchingLatest}
          submitLabel={fetchingLatest ? "Đang lấy bài..." : composerMode === "rewrite" ? "Viết lại" : "Tạo nội dung"}
        />
      </div>
      {latestNote && !errorText && <p className="mt-2 text-sm text-slate-500">{latestNote}</p>}
      {errorText && <p className="mt-2 text-sm text-red-600">{errorText}{isSessionExpired(generate.error) && !composerError && <button type="button" className="ml-2 font-semibold underline" onClick={() => window.location.reload()}>Đăng nhập lại</button>}</p>}
      {!activeApiKey && aiSettings.isError && <p className="mt-2 text-center text-xs text-red-600">Không tải được API key đã lưu trong tài khoản. <button type="button" className="font-semibold underline" onClick={() => void aiSettings.refetch()}>Thử lại</button></p>}
      {!activeApiKey && !aiSettings.isError && <p className={`mt-2 text-center text-xs ${form.formState.errors.apiKey ? "text-red-600" : "text-slate-500"}`}>Chưa có API key cho {providerLabels[activeProvider]}. <Link href="/settings" className="font-semibold underline">Mở Cài đặt</Link> để nhập, nội dung đang gõ vẫn được giữ.</p>}
    </div></div>
  </form>{optionsOpen && <OptionsPanel saveState={optionsSaveState} />}</FormProvider>;
}

function ComposerToolbar({ provider, model, apiKeys, onModelChange, disabled, submitLabel }: { provider: Provider; model: string; apiKeys: ApiKeys; onModelChange: (provider: Provider, model: string) => void; disabled: boolean; submitLabel: string }) {
  const { register, control } = useFormContext<ComposerValues>();
  const [tuningOpen, setTuningOpen] = useState(false);
  const angle = useWatch({ control, name: "angle" });
  const creativity = useWatch({ control, name: "creativity" });
  const tuned = angle !== "auto" || creativity !== "balanced";
  const toolbarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tuningOpen) return;
    const closeOutside = (event: PointerEvent) => { if (!toolbarRef.current?.querySelector("[data-tuning]")?.contains(event.target as Node)) setTuningOpen(false); };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [tuningOpen]);
  return <div ref={toolbarRef} className="relative mt-2 flex flex-wrap items-center gap-1.5 [container-type:inline-size]" onKeyDown={(event) => { if (event.key === "Escape") setTuningOpen(false); }}>
    <NativeSelect aria-label="Model AI" title={`${providerLabels[provider]} · ${model}`} wrapperClassName="block w-[116px] shrink-0" className={`${quickSelectClass} font-medium`} value={`${provider}|${model}`} onChange={(event) => { const [nextProvider, nextModel] = event.target.value.split("|"); onModelChange(nextProvider as Provider, nextModel); }}>
      {providers.map((item) => <optgroup key={item} label={apiKeys[item] ? providerLabels[item] : `${providerLabels[item]} (chưa có key)`}>{providerModels[item].map((name) => <option key={name} value={`${item}|${name}`}>{name}</option>)}</optgroup>)}
    </NativeSelect>
    <NativeSelect aria-label="Ngôn ngữ" wrapperClassName="block w-[88px] shrink-0" className={quickSelectClass} {...register("language")}><option value="vi">Tiếng Việt</option><option value="en">English</option><option value="zh">中文</option><option value="ja">日本語</option><option value="ko">한국어</option></NativeSelect>
    <NativeSelect aria-label="Giọng điệu" wrapperClassName="block w-[112px] shrink-0" className={quickSelectClass} {...register("tone")}>{toneOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</NativeSelect>
    <NativeSelect aria-label="Độ dài" wrapperClassName="block w-[62px] shrink-0" className={quickSelectClass} {...register("length")}><option value="short">Ngắn</option><option value="medium">Vừa</option><option value="long">Dài</option></NativeSelect>
    <div data-tuning className="contents"><button type="button" aria-label="Góc viết và mức sáng tạo" title="Góc viết và mức sáng tạo" aria-expanded={tuningOpen} className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2 text-[11px] ${tuned ? "border-emerald-300 bg-emerald-50 font-medium text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"}`} onClick={() => setTuningOpen(!tuningOpen)}><SlidersHorizontal className="h-3.5 w-3.5" /><span className="hidden [@container_(min-width:640px)]:inline">Góc viết</span></button>
    {tuningOpen && <div className="absolute bottom-full right-0 z-30 mb-2 w-[min(280px,100%)] space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl">
        <label className="block text-xs font-medium text-slate-700">Góc viết<NativeSelect wrapperClassName="mt-1.5 block" className={tuningSelectClass} {...register("angle")}><option value="auto">Tự động (đổi mỗi bài)</option>{writingAngles.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</NativeSelect></label>
        <label className="block text-xs font-medium text-slate-700">Mức sáng tạo<NativeSelect wrapperClassName="mt-1.5 block" className={tuningSelectClass} {...register("creativity")}><option value="low">Bám sát phong cách</option><option value="balanced">Cân bằng</option><option value="high">Sáng tạo hơn</option></NativeSelect></label>
      </div>}</div>
    <Button className="ml-auto h-8 shrink-0 rounded-lg bg-slate-950 px-3 text-xs text-white hover:bg-slate-800" disabled={disabled}><Send className="mr-1.5 h-3.5 w-3.5" />{submitLabel}</Button>
  </div>;
}

function UserBubble({ topic, source, mode, styleLabel, meta }: { topic: string; source?: string; mode: "new" | "rewrite"; styleLabel: string | null; meta: string }) {
  return <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-slate-200/80 px-4 py-3"><div className="mb-1 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500"><span>{mode === "rewrite" ? "Viết lại" : "Viết mới"}</span>{styleLabel && <><span>·</span><span className="text-emerald-700">Style {styleLabel}</span></>}</div>{(topic !== REWRITE_TOPIC || !source) && <p className="whitespace-pre-wrap text-sm leading-6">{topic}</p>}{mode === "rewrite" && source && <p className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-6">{source}</p>}<p className="mt-2 text-[11px] text-slate-500">{meta}</p></div>;
}

function turnMeta(input: { language: string; tone: string; model: string }) {
  return `${input.language.toUpperCase()} · ${toneOptions.find(([value]) => value === input.tone)?.[1] || input.tone} · ${input.model}`;
}

function turnStyleLabel(input: Pick<GenerationPayload, "libraryStyle" | "kolStyle" | "discoveredStyle">) {
  return input.libraryStyle?.name || input.kolStyle?.name || (input.discoveredStyle ? `@${input.discoveredStyle.username}` : null);
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <button className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-200 hover:text-slate-700" type="button" onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}><Copy className="h-3.5 w-3.5" />{copied ? "Đã sao chép" : "Sao chép"}</button>;
}

function AnswerHeader({ createdAt }: { createdAt: string }) {
  return <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-500"><span className="grid h-6 w-6 place-items-center rounded-lg bg-emerald-400 text-slate-950"><Sparkles className="h-3.5 w-3.5" /></span>Content Studio <span className="font-normal text-slate-400">{new Date(createdAt).toLocaleString("vi-VN")}</span></div>;
}

function TruncatedNotice() {
  return <p className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />Bài có thể chưa viết hết vì AI chạm giới hạn độ dài. Hãy chọn độ dài ngắn hơn hoặc model khác rồi tạo lại.</p>;
}

function HistoryTurn({ item }: { item: Generation }) {
  return <article className="space-y-5"><UserBubble topic={item.input.topic} source={item.input.sourceText} mode={item.input.mode} styleLabel={turnStyleLabel(item.input)} meta={turnMeta(item.input)} /><div><AnswerHeader createdAt={item.createdAt} /><div className="whitespace-pre-wrap text-[15px] leading-7 text-slate-800">{item.output}</div>{item.truncated && <TruncatedNotice />}<div className="mt-3"><CopyButton text={item.output} /></div></div></article>;
}

// Bài đã viết xong nhưng chưa vào lịch sử (hết phiên đăng nhập, mất mạng...).
function UnsavedTurn({ item }: { item: UnsavedGeneration }) {
  const queryClient = useQueryClient();
  const fail = useUnsavedStore((state) => state.fail);
  const remove = useUnsavedStore((state) => state.remove);
  const retry = useMutation({
    mutationFn: () => saveGeneration(item.projectId, item),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["generations", item.projectId] });
      remove(item.id);
    },
    onError: (error) => fail(item.id, error instanceof ApiError ? error.message : "Không kết nối được tới máy chủ.", isSessionExpired(error)),
  });
  const { mutate: retrySave } = retry;
  const autoRetried = useRef(false);
  useEffect(() => {
    // Mở lại trang (thường là vừa đăng nhập lại): tự lưu một lần. Bài vừa lỗi xong thì để người dùng quyết định.
    if (autoRetried.current || Date.now() - new Date(item.createdAt).getTime() < 5000) return;
    autoRetried.current = true;
    retrySave();
  }, [item.createdAt, retrySave]);
  return <article className="space-y-5"><UserBubble topic={item.input.topic} source={item.input.sourceText} mode={item.input.mode} styleLabel={turnStyleLabel(item.input)} meta={turnMeta(item.input)} /><div>
    <AnswerHeader createdAt={item.createdAt} />
    <div className="whitespace-pre-wrap text-[15px] leading-7 text-slate-800">{item.output}</div>
    {item.truncated && <TruncatedNotice />}
    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-800">
      <p><strong className="font-semibold">Bài này chưa lưu vào lịch sử.</strong> {item.reason} Bài đang được giữ trên trình duyệt này.</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {item.needsLogin
          ? <button type="button" className="inline-flex items-center rounded-lg bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-700" onClick={() => window.location.reload()}>Đăng nhập lại</button>
          : null}
        <button type="button" className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold disabled:opacity-60 ${item.needsLogin ? "text-amber-800 hover:bg-amber-100" : "bg-amber-600 text-white hover:bg-amber-700"}`} disabled={retry.isPending} onClick={() => retry.mutate()}><RotateCcw className="h-3.5 w-3.5" />{retry.isPending ? "Đang lưu..." : "Lưu lại"}</button>
        <CopyButton text={item.output} />
        <button type="button" className="rounded-lg px-2 py-1 text-amber-800 hover:bg-amber-100" onClick={() => remove(item.id)}>Bỏ bài này</button>
      </div>
    </div>
  </div></article>;
}

function OptionsPanel({ saveState }: { saveState: "idle" | "saving" | "saved" | "error" }) {
  const { register } = useFormContext<ComposerValues>();
  const setOptionsOpen = useAppStore((state) => state.setOptionsOpen);
  return <><button type="button" aria-label="Đóng tuỳ chọn nội dung" className="fixed inset-0 z-40 bg-black/35 xl:hidden" onClick={() => setOptionsOpen(false)} /><aside className="fixed inset-y-0 right-0 z-50 w-[min(340px,100vw)] overflow-y-auto border-l border-slate-200 bg-white px-5 py-5 shadow-2xl xl:z-20 xl:shadow-none"><div className="mb-6 flex items-start justify-between gap-4"><div><div className="flex items-center gap-2"><h2 className="font-semibold">Tuỳ chọn nội dung</h2>{saveState !== "idle" && <span className={`text-[10px] font-medium ${saveState === "error" ? "text-red-500" : saveState === "saved" ? "text-emerald-600" : "text-slate-400"}`}>{saveState === "saving" ? "Đang lưu..." : saveState === "saved" ? "Đã lưu" : "Lưu thất bại"}</span>}</div><p className="mt-1 text-xs leading-5 text-slate-500">Tự động lưu riêng cho dự án này.</p></div><button type="button" aria-label="Đóng" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-900 xl:hidden" onClick={() => setOptionsOpen(false)}><X className="h-4 w-4" /></button></div><div className="space-y-5">
    <Field label="Từ khoá bắt buộc"><Input className="rounded-xl" placeholder="SEO, sản phẩm, thương hiệu" {...register("keywords")} /></Field>
    <Field label="@mention (tài khoản lấy bài mới nhất)"><Input className="rounded-xl" placeholder="@PlayOnMint" autoComplete="off" {...register("latestMention")} /><span className="mt-1.5 block text-xs font-normal leading-5 text-slate-400">Điền username X của tài khoản (người dùng hoặc dự án) thì ô chat hiện tuỳ chọn “Viết từ bài mới nhất”. Bật lên sẽ lấy bài mới nhất do tài khoản này đăng rồi viết lại.</span></Field>
    <Field label="Rule bắt buộc"><Textarea className="min-h-24 rounded-xl" placeholder="Ví dụ: không dùng emoji, không nhắc đối thủ, luôn có CTA ở cuối..." {...register("rules")} /></Field>
    <Field label="Tài liệu tham khảo"><Textarea className="min-h-32 rounded-xl" placeholder="Dán thông tin sản phẩm, báo cáo, dữ liệu hoặc tài liệu nền..." {...register("documents")} /></Field>
    <Field label="Hướng dẫn thêm"><Textarea className="min-h-24 rounded-xl" placeholder="Ví dụ: mở đầu bằng một câu hỏi..." {...register("customInstructions")} /></Field>
  </div></aside></>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-sm font-medium text-slate-700"><span className="mb-2 block">{label}</span>{children}</label>;
}

function ProjectNavIcon({ src }: { src?: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <Folder className="h-4 w-4 shrink-0 text-slate-400" />;
  return <img src={src} alt="" referrerPolicy="no-referrer" className="h-5 w-5 shrink-0 rounded object-cover" onError={() => setFailed(true)} />; // eslint-disable-line @next/next/no-img-element
}
