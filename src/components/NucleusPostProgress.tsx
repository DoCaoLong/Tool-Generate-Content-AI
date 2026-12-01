"use client";

import { useQuery } from "@tanstack/react-query";
import { PenLine } from "lucide-react";
import { apiRequest } from "@/lib/http";
import { countPostsThisWeek, formatWeekReset } from "@/lib/post-limit";
import type { Generation } from "@/lib/types";

function tone(count: number, limit: number) {
  if (count > limit) return { badge: "bg-red-50 text-red-700 ring-red-200", bar: "bg-red-500", text: `Đã vượt ${count - limit} bài so với số bài tính điểm` };
  if (count === limit) return { badge: "bg-amber-50 text-amber-700 ring-amber-200", bar: "bg-amber-500", text: "Đã đủ số bài tính điểm tuần này" };
  return { badge: "bg-emerald-50 text-emerald-700 ring-emerald-200", bar: "bg-emerald-500", text: `Còn ${limit - count} bài nữa được tính điểm` };
}

// Số bài đã viết trong tuần của dự án viết bài gắn với chiến dịch. Dùng chung cache với trang viết bài.
export function useWeeklyPostCount(projectId: string | null) {
  const query = useQuery({
    queryKey: ["generations", projectId],
    queryFn: () => apiRequest<{ generations: Generation[] }>(`/api/projects/${projectId}/generations`),
    enabled: Boolean(projectId),
  });
  return { count: countPostsThisWeek((query.data?.generations || []).map((item) => item.createdAt)), loading: query.isPending && Boolean(projectId) };
}

// Badge gọn ở ô chat: số bài đã viết trong tuần / giới hạn, đỏ khi vượt.
export function WeeklyPostsChip({ count, limit }: { count: number; limit: number }) {
  const colors = tone(count, limit);
  return <span title={`${colors.text}. Số bài tính từ 07:00 thứ Hai (giờ Việt Nam), đặt lại mỗi tuần. Giới hạn tính điểm ${limit} bài/tuần.`} className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${colors.badge}`}>Tuần này {count}/{limit}</span>;
}

export function PostLimitBadge({ limit, count }: { limit: number; count: number | null }) {
  if (count === null) {
    return <span className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">Tối đa {limit} bài/tuần</span>;
  }
  const colors = tone(count, limit);
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${colors.badge}`}>Đã viết {count}/{limit} bài tuần này</span>;
}

export function PostProgressCard({ limit, count, loading, onWrite }: { limit: number; count: number; loading: boolean; onWrite: () => void }) {
  const colors = tone(count, limit);
  const slots = Math.min(limit, 10);
  const filled = limit <= 10 ? Math.min(count, limit) : Math.round((Math.min(count, limit) / limit) * slots);
  return (
    <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Bài viết tuần này</h3>
          <p className="mt-1 text-sm font-semibold text-slate-900">{loading ? "Đang tính..." : `Đã viết ${count}/${limit} bài`}</p>
        </div>
        <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-950 px-3.5 text-xs font-semibold text-white hover:bg-slate-800" onClick={onWrite}><PenLine className="h-3.5 w-3.5" />Viết bài</button>
      </div>
      <div className="mt-3 flex gap-1.5" role="progressbar" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(count, limit)} aria-label="Số bài đã viết trong tuần">
        {Array.from({ length: slots }, (_, index) => <span key={index} className={`h-2.5 flex-1 rounded-full ${index < filled ? colors.bar : "bg-slate-200"}`} />)}
      </div>
      <p className="mt-2.5 text-xs leading-5 text-slate-500">{loading ? "" : `${colors.text}. `}Tính theo số lần viết bài của dự án này, mỗi tuần đặt lại vào 07:00 {formatWeekReset()} (giờ Việt Nam).</p>
    </section>
  );
}
