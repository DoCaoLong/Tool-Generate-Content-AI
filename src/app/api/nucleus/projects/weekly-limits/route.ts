import { fetchNucleusProject, fetchNucleusProjects, NucleusApiError } from "@/lib/nucleus";
import { extractWeeklyPostLimit } from "@/lib/post-limit";
import { errorResponse, requireUser } from "@/lib/server-utils";
import { assertAppRequest, consumeNucleusQuota } from "@/lib/x-api-guard";

const CACHE_MS = 30 * 60_000;
const CONCURRENCY = 3;

type LimitMap = Record<string, number | null>;
type Campaign = { id: string; slug: string | null; name: string; limit: number | null };
type Result = { limits: LimitMap; campaigns: Campaign[] };
const globalCache = globalThis as unknown as { __nucleusWeeklyLimits?: { at: number; result: Result }; __nucleusWeeklyLimitsJob?: Promise<Result> };

async function loadLimits(): Promise<Result> {
  const open: Array<{ id: string; key: string; slug: string | null; name: string }> = [];
  for (let skip = 0; ; skip += 100) {
    const page = await fetchNucleusProjects(skip, 100);
    for (const project of page.projects) {
      if (project.status === "OPEN") open.push({ id: project.id, key: project.slug || project.id, slug: project.slug, name: project.name });
    }
    if (page.projects.length < 100 || skip + 100 >= page.count) break;
  }
  const limits: LimitMap = {};
  let cursor = 0;
  const worker = async () => {
    while (cursor < open.length) {
      const item = open[cursor];
      cursor += 1;
      try {
        const detail = await fetchNucleusProject(item.key);
        limits[item.id] = extractWeeklyPostLimit(detail.details)?.limit ?? null;
      } catch {
        limits[item.id] = null;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, open.length) }, worker));
  return { limits, campaigns: open.map((item) => ({ id: item.id, slug: item.slug, name: item.name, limit: limits[item.id] ?? null })) };
}

export async function GET(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const blocked = assertAppRequest(request);
  if (blocked) return blocked;

  const cached = globalCache.__nucleusWeeklyLimits;
  if (cached && Date.now() - cached.at < CACHE_MS) return Response.json(cached.result);

  const limited = await consumeNucleusQuota(auth.user.id);
  if (limited) return limited;

  try {
    // Gộp các yêu cầu đồng thời thành một lượt tải.
    const job = globalCache.__nucleusWeeklyLimitsJob ?? loadLimits();
    globalCache.__nucleusWeeklyLimitsJob = job;
    try {
      const result = await job;
      globalCache.__nucleusWeeklyLimits = { at: Date.now(), result };
      return Response.json(result);
    } finally {
      if (globalCache.__nucleusWeeklyLimitsJob === job) globalCache.__nucleusWeeklyLimitsJob = undefined;
    }
  } catch (error) {
    if (error instanceof NucleusApiError) return errorResponse(error.message, error.status);
    return errorResponse("Không thể lấy giới hạn bài viết của các chiến dịch Nucleus.", 502);
  }
}
