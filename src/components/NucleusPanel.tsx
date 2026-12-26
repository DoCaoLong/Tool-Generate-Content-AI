"use client";

/* eslint-disable @next/next/no-img-element -- Nucleus S3 URLs load more reliably as native img than via the Next optimizer. */

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowUp, CalendarRange, ChevronDown, ExternalLink, FileText, Globe, LayoutGrid, List, LoaderCircle, Lock, Plus, Search, Users } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { PostLimitBadge, PostProgressCard, useWeeklyPostCount } from "@/components/NucleusPostProgress";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { isWideScreen, useAppStore } from "@/lib/app-store";
import { apiRequest } from "@/lib/http";
import { extractWeeklyPostLimit } from "@/lib/post-limit";
import { applyNucleusOptions, findExistingStudioProject, nucleusFieldLabels, nucleusXUsername } from "@/lib/nucleus-brief";
import { fetchNucleusDetail, fetchNucleusDetailDescription, fetchNucleusList, fetchNucleusWeeklyLimits, isAboutRewardsTitle, nucleusCacheOptions, nucleusDetailParam, nucleusKeys, nucleusListNextPageParam, prefetchNucleusDetail } from "@/lib/nucleus-query";
import type { NucleusProject, Project } from "@/lib/types";

type NucleusStatusFilter = "ALL" | "OPEN" | "CLOSED";
type NucleusSortKey = "name" | "status" | "start" | "end";
type NucleusListView = "list" | "grid";

const statusFilters: Array<{ id: NucleusStatusFilter; label: string }> = [
  { id: "OPEN", label: "Đang mở" },
  { id: "ALL", label: "Tất cả" },
  { id: "CLOSED", label: "Đã đóng" },
];

const sortColumns: Array<{ key: NucleusSortKey; label: string }> = [
  { key: "name", label: "Tên" },
  { key: "status", label: "Trạng thái" },
  { key: "start", label: "Bắt đầu (UTC)" },
  { key: "end", label: "Kết thúc (UTC)" },
];

const NUCLEUS_FALLBACK_SRC = "/nucleus-fallback.svg";
const platformLabels: Record<string, string> = {
  x: "X",
  twitter: "X",
  discord: "Discord",
  telegram: "Telegram",
  official_website: "Website",
  website: "Website",
};

function formatDate(value: string | null) {
  if (!value) return null;
  const iso = /Z|[+-]\d{2}:\d{2}$/.test(value) ? value : `${value}Z`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

const utcMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parseNucleusTime(value: string | null) {
  if (!value) return null;
  const iso = /Z|[+-]\d{2}:\d{2}$/.test(value) ? value : `${value}Z`;
  const time = new Date(iso).getTime();
  return Number.isNaN(time) ? null : time;
}

function formatUtc(value: string | null) {
  const time = parseNucleusTime(value);
  if (time === null) return "—";
  const date = new Date(time);
  const hours = String(date.getUTCHours()).padStart(2, "0");
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${utcMonths[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}, ${hours}:${minutes} UTC`;
}

function formatRange(start: string | null, end: string | null) {
  const from = formatDate(start);
  const to = formatDate(end);
  if (from && to) return `${from} → ${to}`;
  if (from) return `Từ ${from}`;
  if (to) return `Đến ${to}`;
  return "Chưa có lịch";
}

function statusLabel(status: string) {
  if (status === "OPEN") return "Đang mở";
  if (status === "CLOSED") return "Đã đóng";
  return status;
}

function statusClass(status: string) {
  if (status === "OPEN") return "border-emerald-200/80 bg-emerald-50 text-emerald-700";
  if (status === "CLOSED") return "border-slate-200 bg-slate-100 text-slate-600";
  return "border-amber-200/80 bg-amber-50 text-amber-700";
}

function fieldLabel(key: string) {
  return nucleusFieldLabels[key] || key.replace(/_/g, " ");
}

function filterNucleusProjects(projects: NucleusProject[], search: string, status: NucleusStatusFilter) {
  const query = search.trim().toLowerCase();
  return projects.filter((project) => {
    if (status !== "ALL" && project.status !== status) return false;
    if (!query) return true;
    return project.name.toLowerCase().includes(query);
  });
}

function sortNucleusProjects(projects: NucleusProject[], sort: { key: NucleusSortKey; dir: "asc" | "desc" } | null) {
  if (!sort) return projects;
  const sign = sort.dir === "asc" ? 1 : -1;
  const statusRank = (status: string) => (status === "OPEN" ? 0 : status === "CLOSED" ? 1 : 2);
  return projects
    .map((project, index) => ({ project, index }))
    .sort((left, right) => {
      if (sort.key === "name") return left.project.name.localeCompare(right.project.name) * sign || left.index - right.index;
      if (sort.key === "status") return (statusRank(left.project.status) - statusRank(right.project.status)) * sign || left.index - right.index;
      const leftTime = parseNucleusTime(sort.key === "start" ? left.project.startTime : left.project.endTime);
      const rightTime = parseNucleusTime(sort.key === "start" ? right.project.startTime : right.project.endTime);
      if (leftTime === null && rightTime === null) return left.index - right.index;
      if (leftTime === null) return 1;
      if (rightTime === null) return -1;
      return (leftTime - rightTime) * sign || left.index - right.index;
    })
    .map((item) => item.project);
}

function rewardPreview(fields: Record<string, string>) {
  return fields.contribution_reward || fields.reputation_reward || fields.reward_amount || fields.reward_type || fields.reward_type_1 || null;
}

// Giá trị thưởng ngắn gọn dưới tên chiến dịch: "$70,000 · Token Airdrop".
function rewardLine(fields: Record<string, string>) {
  const amount = fields.contribution_reward || fields.reward_amount || fields.reputation_reward || "";
  const type = fields.reward_type || fields.reward_type_1 || "";
  if (amount && type && !amount.toLowerCase().includes(type.toLowerCase())) return `${amount} · ${type}`;
  return amount || type || null;
}

function postLimitText(project: NucleusProject, limits: Record<string, number | null> | undefined, loading: boolean) {
  if (project.status !== "OPEN") return "—";
  const limit = limits?.[project.id];
  if (typeof limit === "number") return `${limit}/tuần`;
  return loading ? "…" : "—";
}

function NucleusImg({ src, alt, className }: { src?: string | null; alt: string; className?: string }) {
  return <NucleusImgInner key={src || "fallback"} src={src} alt={alt} className={className} />;
}

function NucleusImgInner({ src, alt, className }: { src?: string | null; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  return <img src={!src || failed ? NUCLEUS_FALLBACK_SRC : src} alt={alt} referrerPolicy="no-referrer" className={className} onError={() => setFailed(true)} />;
}

const NUCLEUS_DETAIL_HTML_CLASS = "border-t border-slate-100 px-4 py-4 text-sm leading-6 text-slate-700 [&_a]:text-cyan-700 [&_a]:underline [&_h1]:mb-2 [&_h1]:text-base [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mb-2 [&_h3]:font-semibold [&_li]:my-1 [&_ol]:mb-3 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mb-3 [&_strong]:font-semibold [&_table]:mb-3 [&_table]:w-full [&_td]:border [&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-slate-200 [&_th]:px-2 [&_th]:py-1 [&_ul]:mb-3 [&_ul]:list-disc [&_ul]:pl-5";
const NUCLEUS_DETAIL_IMG_CLASS = "[&_img]:my-3 [&_img]:max-w-full [&_img]:rounded-xl";
const NUCLEUS_REWARD_IMG_CLASS = "[&_img]:my-3 [&_img]:mx-auto [&_img]:block [&_img]:h-auto [&_img]:w-1/2 [&_img]:rounded-xl";

function NucleusHtml({ html, className }: { html: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const images = Array.from(root.querySelectorAll("img"));
    const onError = (event: Event) => {
      const image = event.currentTarget as HTMLImageElement;
      if (image.dataset.fallbackApplied) return;
      image.dataset.fallbackApplied = "true";
      image.src = NUCLEUS_FALLBACK_SRC;
    };
    for (const image of images) image.addEventListener("error", onError);
    return () => {
      for (const image of images) image.removeEventListener("error", onError);
    };
  }, [html]);
  return <div ref={ref} className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

function NucleusCampaignSection({
  projectId,
  title,
  html,
  open,
}: {
  projectId: string;
  title: string;
  html: string;
  open: boolean;
}) {
  const aboutRewards = isAboutRewardsTitle(title);
  const extra = useQuery({
    queryKey: nucleusKeys.detailDescription(projectId, title),
    queryFn: () => fetchNucleusDetailDescription(projectId, title),
    enabled: open && aboutRewards,
    ...nucleusCacheOptions,
  });
  if (!open) return null;
  const extraHtml = aboutRewards ? extra.data?.section.html : "";
  const body = extraHtml || html;
  if (aboutRewards && extra.isPending) {
    return (
      <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-4 text-sm text-slate-500">
        <LoaderCircle className="h-4 w-4 animate-spin" />
        Đang tải chi tiết thưởng...
      </div>
    );
  }
  if (body) {
    return (
      <NucleusHtml
        html={body}
        className={`${NUCLEUS_DETAIL_HTML_CLASS} ${aboutRewards ? NUCLEUS_REWARD_IMG_CLASS : NUCLEUS_DETAIL_IMG_CLASS}`}
      />
    );
  }
  if (aboutRewards && extra.error) {
    return <p className="border-t border-slate-100 px-4 py-4 text-sm text-red-600">{extra.error.message}</p>;
  }
  return null;
}

export default function NucleusPanel() {
  const pathname = usePathname();
  const slug = pathname.match(/^\/nucleus\/([^/]+)$/)?.[1] || null;
  return slug ? <NucleusDetail key={slug} slug={slug} /> : <NucleusList />;
}

function NucleusList() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<NucleusStatusFilter>("OPEN");
  const [view, setView] = useState<NucleusListView>("list");
  const [sort, setSort] = useState<{ key: NucleusSortKey; dir: "asc" | "desc" } | null>(null);
  const query = useInfiniteQuery({
    queryKey: nucleusKeys.list(),
    queryFn: ({ pageParam }) => fetchNucleusList(pageParam),
    initialPageParam: 0,
    getNextPageParam: nucleusListNextPageParam,
    ...nucleusCacheOptions,
  });
  const projects = useMemo(() => query.data?.pages.flatMap((page) => page.projects) || [], [query.data?.pages]);
  const hasOpenProjects = projects.some((project) => project.status === "OPEN");
  const weekly = useQuery({
    queryKey: nucleusKeys.weeklyLimits(),
    queryFn: fetchNucleusWeeklyLimits,
    enabled: hasOpenProjects,
    ...nucleusCacheOptions,
    staleTime: 30 * 60_000,
  });
  const weeklyLimits = weekly.data?.limits;
  const total = query.data?.pages[0]?.count ?? 0;
  const visible = useMemo(() => sortNucleusProjects(filterNucleusProjects(projects, search, statusFilter), sort), [projects, search, sort, statusFilter]);
  const lastPageCount = query.data?.pages.at(-1)?.projects.length ?? 0;
  const hasNextPage = query.hasNextPage;
  const isFetchingNextPage = query.isFetchingNextPage;
  const isFetchNextPageError = query.isFetchNextPageError;
  const fetchNextPage = query.fetchNextPage;

  useEffect(() => {
    if (!hasNextPage || lastPageCount === 0 || isFetchingNextPage || isFetchNextPageError) return;
    void fetchNextPage();
  }, [fetchNextPage, hasNextPage, isFetchNextPageError, isFetchingNextPage, lastPageCount]);

  const toggleSort = (key: NucleusSortKey) => {
    setSort((current) => {
      if (current?.key !== key) return { key, dir: key === "name" || key === "status" ? "asc" : "desc" };
      return { key, dir: current.dir === "asc" ? "desc" : "asc" };
    });
  };

  return (
    <main className="min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-5xl">
        {query.isPending && <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Đang tải dự án Nucleus...</div>}
        {query.error && !projects.length && <p className="mt-6 text-sm text-red-600">{query.error.message}</p>}
        {query.isFetching && !query.isPending && <p className="mb-4 text-center text-xs text-slate-400">Đang cập nhật danh sách...</p>}
        {!query.isPending && !query.error && projects.length === 0 && <div className="py-20 text-center"><img src="/nucleus-logo.png" alt="" className="mx-auto h-10 w-10 rounded-xl opacity-30 grayscale" /><h3 className="mt-4 font-semibold">Chưa có dự án nào</h3><p className="mt-1 text-sm text-slate-500">Nucleus hiện không trả về chiến dịch công khai.</p></div>}

        {projects.length > 0 && (
          <section>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold tracking-tight text-slate-900">Chiến dịch InfoFi</h2>
              <span className="text-xs font-medium text-slate-500">{visible.length}/{total || projects.length} dự án</span>
            </div>
            <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative min-w-0 lg:max-w-sm lg:flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm chiến dịch..." aria-label="Tìm chiến dịch" className="h-10 rounded-xl border-slate-200 pl-9" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
                  {statusFilters.map((item) => (
                    <button key={item.id} type="button" aria-pressed={statusFilter === item.id} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${statusFilter === item.id ? "bg-slate-900 text-white" : "text-slate-500 hover:text-slate-900"}`} onClick={() => setStatusFilter(item.id)}>{item.label}</button>
                  ))}
                </div>
                <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
                  <button type="button" aria-label="Dạng lưới" aria-pressed={view === "grid"} className={`grid h-8 w-8 place-items-center rounded-lg ${view === "grid" ? "bg-slate-900 text-white" : "text-slate-500 hover:text-slate-900"}`} onClick={() => setView("grid")}><LayoutGrid className="h-4 w-4" /></button>
                  <button type="button" aria-label="Dạng danh sách" aria-pressed={view === "list"} className={`grid h-8 w-8 place-items-center rounded-lg ${view === "list" ? "bg-slate-900 text-white" : "text-slate-500 hover:text-slate-900"}`} onClick={() => setView("list")}><List className="h-4 w-4" /></button>
                </div>
              </div>
            </div>

            {visible.length === 0 && <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-12 text-center text-sm text-slate-500">Không có chiến dịch khớp.</div>}

            {visible.length > 0 && view === "list" && (
              <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                <div className="min-w-[840px]">
                  <div className="grid grid-cols-[minmax(16rem,1.6fr)_7.5rem_6rem_13rem_13rem] border-b border-slate-100 px-4 py-2.5">
                    {sortColumns.map((column) => {
                      const active = sort?.key === column.key;
                      return (
                        <Fragment key={column.key}>
                        <button type="button" className="inline-flex w-full items-center gap-1 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-400 hover:text-slate-700" aria-label={active ? `${column.label}, ${sort.dir === "asc" ? "tăng dần" : "giảm dần"}` : `Sắp xếp theo ${column.label}`} onClick={() => toggleSort(column.key)}>
                          {column.label}
                          {active ? (sort.dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : null}
                        </button>
                        {column.key === "status" && <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Post/tuần</span>}
                        </Fragment>
                      );
                    })}
                  </div>
                  {visible.map((project) => {
                    const detailParam = nucleusDetailParam(project);
                    const reward = rewardLine(project.additionalFields);
                    return (
                      <button key={project.id} type="button" className="grid w-full grid-cols-[minmax(16rem,1.6fr)_7.5rem_6rem_13rem_13rem] items-center border-b border-slate-100 px-4 py-3 text-left last:border-b-0 hover:bg-slate-50" onMouseEnter={() => prefetchNucleusDetail(queryClient, detailParam)} onFocus={() => prefetchNucleusDetail(queryClient, detailParam)} onClick={() => router.push(`/nucleus/${detailParam}`)}>
                        <span className="flex min-w-0 items-center gap-3 pr-3">
                          <NucleusImg src={project.thumbnailUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                          <span className="flex min-w-0 flex-col">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate text-sm font-semibold text-slate-900">{project.name}</span>
                              {project.isPrivate && <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                            </span>
                            {reward && <span className="truncate text-[11px] font-medium text-amber-700" title={reward}>{reward}</span>}
                          </span>
                        </span>
                        <span><span className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-semibold ${statusClass(project.status)}`}>{statusLabel(project.status)}</span></span>
                        <span className="text-sm font-medium text-slate-700">{postLimitText(project, weeklyLimits, weekly.isPending)}</span>
                        <span className="text-sm text-slate-600">{formatUtc(project.startTime)}</span>
                        <span className="text-sm text-slate-600">{formatUtc(project.endTime)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {visible.length > 0 && view === "grid" && (
              <div className="grid gap-4 md:grid-cols-2">
                {visible.map((project) => {
                  const reward = rewardPreview(project.additionalFields);
                  const campaign = project.additionalFields.campaign_type;
                  const detailParam = nucleusDetailParam(project);
                  return (
                    <button key={project.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white text-left transition-all hover:-translate-y-0.5 hover:shadow-md" onMouseEnter={() => prefetchNucleusDetail(queryClient, detailParam)} onFocus={() => prefetchNucleusDetail(queryClient, detailParam)} onClick={() => router.push(`/nucleus/${detailParam}`)}>
                      <div className="relative h-36 overflow-hidden bg-slate-100">
                        <NucleusImg src={project.bannerImageUrl} alt="" className="h-full w-full object-cover" />
                        <NucleusImg src={project.thumbnailUrl} alt="" className="absolute bottom-3 left-3 z-10 h-12 w-12 rounded-xl border-2 border-white object-cover shadow-sm" />
                        <span className={`absolute right-3 top-3 z-10 rounded-full px-2.5 py-1 text-[10px] font-semibold ${statusClass(project.status)}`}>{statusLabel(project.status)}</span>
                      </div>
                      <div className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-sm font-semibold text-slate-900">{project.name}</h4>
                          {project.isPrivate && <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />}
                        </div>
                        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500"><CalendarRange className="h-3.5 w-3.5 shrink-0" />{formatRange(project.startTime, project.endTime)}</p>
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {campaign && <span className="rounded-full bg-cyan-50 px-2 py-0.5 text-[11px] font-medium text-cyan-700">{campaign}</span>}
                          {reward && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">{reward}</span>}
                          {project.status === "OPEN" && typeof weeklyLimits?.[project.id] === "number" && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{weeklyLimits[project.id]} post/tuần</span>}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

function NucleusDetail({ slug }: { slug: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const setSelectedProjectId = useAppStore((state) => state.setSelectedProjectId);
  const setOptionsOpen = useAppStore((state) => state.setOptionsOpen);
  const query = useQuery({
    queryKey: nucleusKeys.detail(slug),
    queryFn: () => fetchNucleusDetail(slug),
    ...nucleusCacheOptions,
  });
  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: () => apiRequest<{ projects: Project[] }>("/api/projects"),
  });
  const project = query.data?.project;
  const [openDetails, setOpenDetails] = useState<number[]>([]);
  const [targetId, setTargetId] = useState("new");
  const studioProjects = projectsQuery.data?.projects;
  const existingProject = useMemo(() => (project && studioProjects ? findExistingStudioProject(studioProjects, project) : null), [project, studioProjects]);
  const selectedTarget = existingProject && targetId === "new" ? existingProject.id : targetId;
  const xUsername = project ? nucleusXUsername(project) : null;
  const postLimit = useMemo(() => (project ? extractWeeklyPostLimit(project.details) : null), [project]);
  const weekly = useWeeklyPostCount(existingProject?.id ?? null);
  const firstDetailTitle = project?.details[0]?.title || "mục chi tiết đầu tiên";

  const applyBrief = useMutation({
    mutationFn: async () => {
      if (!project) throw new Error("Chưa tải được chi tiết chiến dịch.");
      const duplicate = studioProjects ? findExistingStudioProject(studioProjects, project) : null;
      if (selectedTarget === "new" && duplicate) {
        throw new Error(`Dự án “${duplicate.name}” đã tồn tại. Không thể tạo mới.`);
      }
      let projectId = selectedTarget;
      let currentOptions = studioProjects?.find((item) => item.id === selectedTarget)?.contentOptions;
      if (selectedTarget === "new") {
        const created = await apiRequest<{ project: Project }>("/api/projects", {
          method: "POST",
          body: JSON.stringify({
            name: project.name.slice(0, 80),
            description: (project.description || `Chiến dịch Nucleus ${project.slug}`).slice(0, 240),
            imageUrl: project.thumbnailUrl || project.bannerImageUrl || null,
          }),
        });
        projectId = created.project.id;
        currentOptions = created.project.contentOptions;
      } else if (!currentOptions) {
        throw new Error("Không tìm thấy dự án đã chọn.");
      } else {
        const imageUrl = project.thumbnailUrl || project.bannerImageUrl || null;
        if (imageUrl) await apiRequest(`/api/projects/${projectId}`, { method: "PATCH", body: JSON.stringify({ imageUrl }) });
      }
      const contentOptions = applyNucleusOptions(project, currentOptions);
      await apiRequest<{ contentOptions: Project["contentOptions"] }>(`/api/projects/${projectId}/options`, { method: "PATCH", body: JSON.stringify(contentOptions) });
      return { projectId, created: selectedTarget === "new" };
    },
    onSuccess: async ({ projectId }) => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      setSelectedProjectId(projectId);
      setOptionsOpen(isWideScreen());
      router.push(`/projects/${projectId}/new`);
    },
  });

  return (
    <main className="min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <button className="mb-5 inline-flex items-center gap-2 text-sm text-slate-500 hover:text-slate-900" onClick={() => router.push("/nucleus")}><ArrowLeft className="h-4 w-4" />Tất cả dự án Nucleus</button>
        {query.isPending && <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Đang tải chi tiết dự án...</div>}
        {query.isFetching && !query.isPending && <p className="mb-4 text-xs text-slate-400">Đang cập nhật chi tiết...</p>}
        {query.error && <p className="text-sm text-red-600">{query.error.message}</p>}
        {project && (
          <article className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div className="relative h-48 bg-slate-100 sm:h-60">
              <NucleusImg src={project.bannerImageUrl} alt="" className="h-full w-full object-cover" />
            </div>
            <div className="px-5 pb-8 pt-5 sm:px-8">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-5">
                <NucleusImg src={project.thumbnailUrl} alt={project.name} className="h-16 w-16 shrink-0 rounded-2xl border border-slate-200 bg-white object-cover sm:h-20 sm:w-20" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{project.name}</h2>
                    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusClass(project.status)}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${project.status === "OPEN" ? "bg-emerald-500 animate-pulse" : project.status === "CLOSED" ? "bg-slate-400" : "bg-amber-500"}`} />
                      {statusLabel(project.status)}
                    </span>
                    {project.isPrivate && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                        <Lock className="h-3 w-3" />
                        Riêng tư
                      </span>
                    )}
                  </div>
                  {project.description && <p className="mt-2.5 text-sm leading-relaxed text-slate-600 sm:text-base">{project.description}</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600"><CalendarRange className="h-3 w-3" />{formatRange(project.startTime, project.endTime)}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600"><Users className="h-3 w-3" />{project.metrics.usersSignedUpCount.toLocaleString("vi-VN")} tham gia</span>
                    {project.socials.map((social) => (
                      <a key={`${social.platform}-${social.url}`} href={social.url} target="_blank" rel="noopener noreferrer" title={platformLabels[social.platform] || social.platform} className="grid h-7 w-7 place-items-center rounded-full bg-slate-100 text-slate-600 hover:bg-cyan-50 hover:text-cyan-800">
                        <SocialGlyph platform={social.platform} />
                      </a>
                    ))}
                  </div>
                </div>
              </div>

              {!existingProject && (
              <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <label className="min-w-0 flex-1 text-sm font-medium text-slate-700">Dự án viết bài
                    <NativeSelect wrapperClassName="mt-2 block w-full" className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 outline-none focus:border-cyan-400" value={selectedTarget} onChange={(event) => setTargetId(event.target.value)}>
                      <option value="new">Tạo dự án mới</option>
                      {(studioProjects || []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </NativeSelect>
                  </label>
                  <Button className="h-11 shrink-0 rounded-xl bg-slate-950 px-4 text-white hover:bg-slate-800" disabled={applyBrief.isPending} onClick={() => applyBrief.mutate()}>
                    {applyBrief.isPending ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : selectedTarget === "new" ? <Plus className="mr-2 h-4 w-4" /> : <FileText className="mr-2 h-4 w-4" />}
                    {selectedTarget === "new" ? "Tạo dự án và dùng brief" : "Đưa brief vào dự án"}
                  </Button>
                </div>
                <p className="mt-3 text-xs leading-5 text-slate-500">Rule bắt buộc lấy “{firstDetailTitle}”. Từ khóa bắt buộc gắn {xUsername ? `@${xUsername}` : "username X"}.</p>
                {applyBrief.error && <p className="mt-2 text-sm text-red-600">{applyBrief.error.message}</p>}
              </div>
              )}

              {Object.keys(project.additionalFields).length > 0 && (
                <ChipSection title="Thưởng và điều kiện">
                  {Object.entries(project.additionalFields).map(([key, value]) => (
                    <span key={key} title={fieldLabel(key)} className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">{value}</span>
                  ))}
                </ChipSection>
              )}

              {(project.mindshare || project.reputationScore || project.referralScore || project.onchainWeight !== null || project.offchainWeight !== null) && (
                <ChipSection title="Cách tính điểm">
                  {project.mindshare && <span className="rounded-full bg-cyan-50 px-2.5 py-1 text-[11px] font-medium text-cyan-700">Mindshare</span>}
                  {project.reputationScore && <span className="rounded-full bg-violet-50 px-2.5 py-1 text-[11px] font-medium text-violet-700">Reputation</span>}
                  {project.referralScore && <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-700">Referral</span>}
                  {project.onchainWeight !== null && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">On-chain {project.onchainWeight}%</span>}
                  {project.offchainWeight !== null && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">Off-chain {project.offchainWeight}%</span>}
                </ChipSection>
              )}

              {project.quests && (project.quests.followX || project.quests.joinDiscord || project.quests.joinTelegram || project.quests.requiredWallets.length > 0 || project.quests.eligibilityQuests.length > 0) && (
                <section className="mt-5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Quest tham gia</h3>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {project.quests.followX && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-600">Follow X</span>}
                    {project.quests.joinDiscord && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-600">Join Discord</span>}
                    {project.quests.joinTelegram && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-600">Join Telegram</span>}
                    {project.quests.requiredWallets.map((wallet) => <span key={wallet} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-600">Ví {wallet.toUpperCase()}</span>)}
                  </div>
                  {project.quests.eligibilityQuests.length > 0 && (
                    <div className="mt-2 space-y-2">
                      {project.quests.eligibilityQuests.map((quest) => (
                        <div key={quest.id} className="rounded-2xl border border-slate-200 px-4 py-3">
                          <p className="text-sm leading-6 text-slate-700">{quest.description}</p>
                          {quest.buttonUrl && <a href={quest.buttonUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-cyan-700 hover:underline">{quest.buttonText || "Mở liên kết"}<ExternalLink className="h-3 w-3" /></a>}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {project.categories.length > 0 && (
                <ChipSection title="Danh mục">
                  {project.categories.map((category) => <span key={category} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] capitalize text-slate-600">{category}</span>)}
                </ChipSection>
              )}

              {project.nftBonuses.length > 0 && (
                <ChipSection title="NFT bonus">
                  {project.nftBonuses.map((bonus) => (
                    <span key={`${bonus.chain}-${bonus.collectionName}`} className="rounded-full bg-cyan-50 px-2.5 py-1 text-[11px] font-medium text-cyan-800">
                      {bonus.collectionName || "NFT"}{bonus.chain ? ` · ${bonus.chain}` : ""}{bonus.multiplyValue ? ` · x${bonus.multiplyValue}` : ""}
                    </span>
                  ))}
                </ChipSection>
              )}

              {postLimit && existingProject && (
                <PostProgressCard limit={postLimit.limit} count={weekly.count} loading={weekly.loading} onWrite={() => { setSelectedProjectId(existingProject.id); router.push(`/projects/${existingProject.id}/new`); }} />
              )}

              {project.details.length > 0 && (
                <section className="mt-7">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold">Chi tiết chiến dịch</h3>
                    <button type="button" className="text-xs font-medium text-cyan-700 hover:underline" onClick={() => setOpenDetails(openDetails.length === project.details.length ? [] : project.details.map((_, index) => index))}>
                      {openDetails.length === project.details.length ? "Thu gọn tất cả" : "Mở tất cả"}
                    </button>
                  </div>
                  <div className="overflow-hidden rounded-2xl border border-slate-200">
                    {project.details.map((section, index) => {
                      const open = openDetails.includes(index);
                      return (
                        <div key={`${section.title}-${index}`} className={index > 0 ? "border-t border-slate-200" : undefined}>
                          <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50" aria-expanded={open} onClick={() => setOpenDetails((current) => current.includes(index) ? current.filter((item) => item !== index) : [...current, index])}>
                            <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
                            <span className="flex-1 text-sm font-medium text-slate-800">{section.title}</span>{postLimit && postLimit.sectionIndex === index && <PostLimitBadge limit={postLimit.limit} count={existingProject ? weekly.count : null} />}
                          </button>
                          <NucleusCampaignSection projectId={project.id} title={section.title} html={section.html} open={open} />
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          </article>
        )}
      </div>
    </main>
  );
}

function ChipSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{title}</h3>
      <div className="mt-2 flex flex-wrap gap-1.5">{children}</div>
    </section>
  );
}

function SocialGlyph({ platform }: { platform: string }) {
  const type = platform.toLowerCase();
  if (type === "x" || type === "twitter") {
    return <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden><path d="M18.244 2H21.5l-7.5 8.57L22.5 22h-6.59l-5.16-6.74L5.2 22H1.94l8.02-9.16L1.5 2h6.76l4.66 6.18L18.244 2Zm-1.16 18h1.8L7.01 3.89H5.08L17.084 20Z" /></svg>;
  }
  if (type === "discord") {
    return <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden><path d="M19.27 5.33A17.3 17.3 0 0 0 14.9 4l-.22.4c1.72.47 2.6.94 3.7 1.64-1.56-.74-3.1-1.22-4.66-1.45-.7-.1-1.4-.16-2.1-.16s-1.4.06-2.1.16c-1.56.23-3.1.71-4.66 1.45 1.1-.7 2.1-1.17 3.7-1.64L8.34 4A17.3 17.3 0 0 0 3.97 5.33C1.7 8.73.9 12 1.05 15.24A17.5 17.5 0 0 0 6.4 18.2l.86-1.16c-.94-.35-1.8-.8-2.58-1.32.7.5 2.9 1.5 7.32 1.5s6.62-1 7.32-1.5c-.78.52-1.64.97-2.58 1.32l.86 1.16a17.5 17.5 0 0 0 5.35-2.96c.22-3.7-.62-6.94-2.98-10.03ZM8.7 13.54c-.83 0-1.5-.77-1.5-1.72s.66-1.72 1.5-1.72 1.52.77 1.5 1.72c0 .95-.67 1.72-1.5 1.72Zm6.6 0c-.83 0-1.5-.77-1.5-1.72s.66-1.72 1.5-1.72 1.52.77 1.5 1.72c0 .95-.66 1.72-1.5 1.72Z" /></svg>;
  }
  if (type === "telegram") {
    return <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden><path d="M21.5 4.4 18.7 19.2c-.2 1-1.3 1.4-2.1.8l-4.5-3.4-2.2 2.1c-.24.24-.6.3-.9.18l.3-4.6 8.4-7.6c.37-.33-.08-.5-.57-.2L6.4 12.4 2 11c-.95-.3-.97-1.6.08-1.95L20.2 3.2c.9-.35 1.7.5 1.3 1.2Z" /></svg>;
  }
  return <Globe className="h-3.5 w-3.5" />;
}

