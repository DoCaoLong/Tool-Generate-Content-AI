import { fetchNucleusProject, fetchNucleusProjects, NucleusApiError } from "@/lib/nucleus";
import { extractWeeklyPostLimit } from "@/lib/post-limit";
import { errorResponse, requireUser } from "@/lib/server-utils";
import { assertAppRequest, consumeNucleusQuota } from "@/lib/x-api-guard";

const CACHE_MS = 30 * 60_000;
const CONCURRENCY = 3;

type LimitMap = Record<string, number | null>;
const globalCache = globalThis as unknown as { __nucleusWeeklyLimits?: { at: number; limits: LimitMap }; __nucleusWeeklyLimitsJob?: Promise<LimitMap> };

async function loadLimits(): Promise<LimitMap> {
  const open: Array<{ id: string; key: string }> = [];
  for (let skip = 0; ; skip += 100) {
    const page = await fetchNucleusProjects(skip, 100);
    for (const project of page.projects) {
      if (project.status === "OPEN") open.push({ id: project.id, key: project.slug || project.id });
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
  return limits;
}

export async function GET(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const blocked = assertAppRequest(request);
  if (blocked) return blocked;

  const cached = globalCache.__nucleusWeeklyLimits;
  if (cached && Date.now() - cached.at < CACHE_MS) return Response.json({ limits: cached.limits });

  const limited = await consumeNucleusQuota(auth.user.id);
  if (limited) return limited;

  try {
    // Gộp các yêu cầu đồng thời thành một lượt tải.
    const job = globalCache.__nucleusWeeklyLimitsJob ?? loadLimits();
    globalCache.__nucleusWeeklyLimitsJob = job;
    try {
      const limits = await job;
      globalCache.__nucleusWeeklyLimits = { at: Date.now(), limits };
      return Response.json({ limits });
    } finally {
      if (globalCache.__nucleusWeeklyLimitsJob === job) globalCache.__nucleusWeeklyLimitsJob = undefined;
    }
  } catch (error) {
    if (error instanceof NucleusApiError) return errorResponse(error.message, error.status);
    return errorResponse("Không thể lấy giới hạn bài viết của các chiến dịch Nucleus.", 502);
  }
}
