import dns from "node:dns";
import https from "node:https";
import { z } from "zod";
import { readSorsaAccess } from "@/lib/account-access";
import { buildRadarQuery } from "@/lib/radar-query";
import { errorResponse, requireUser } from "@/lib/server-utils";
import { assertAppRequest, consumeDiscoverQuota, consumeRadarQuota, releaseRadar, reserveRadar, userOwnsRadarQuery } from "@/lib/x-api-guard";
import { TwitterApisHttpError, searchTwitterApisWithRetry } from "@/lib/twitterapis";
import { readXApiSettings, resolveXApiKey, type XApiConfig } from "@/lib/x-provider";

dns.setDefaultResultOrder("ipv4first");

const handleSchema = z.string().regex(/^[A-Za-z0-9_]{1,15}$/);

const requestSchema = z.object({
  username: z.string().trim().transform((value) => value.replace(/^@/, "")).optional().default(""),
  projectName: z.string().trim().max(100).optional().default(""),
  nextCursor: z.string().max(4000).optional(),
  radar: z.boolean().optional().default(false),
  order: z.enum(["popular", "latest"]).optional().default("popular"),
}).superRefine((data, context) => {
  if (!data.username && !data.projectName) {
    context.addIssue({ code: "custom", message: "Hãy nhập username hoặc tên dự án." });
  }
  if (data.username && !handleSchema.safeParse(data.username).success) {
    context.addIssue({ code: "custom", path: ["username"], message: "Username X chưa hợp lệ." });
  }
});

interface SorsaTweet {
  id?: string;
  full_text?: string;
  created_at?: string;
  likes_count?: number;
  retweet_count?: number;
  reply_count?: number;
  view_count?: number;
  retweeted_status?: SorsaTweet | null;
  entities?: Array<{ type?: string; link?: string; preview?: string }>;
  user?: {
    username?: string;
    display_name?: string;
    profile_image_url?: string;
  };
}

interface SorsaResponse {
  tweets?: SorsaTweet[];
  next_cursor?: string | null;
  message?: string;
}

class SorsaHttpError extends Error {
  status: number;
  data: SorsaResponse;
  constructor(status: number, data: SorsaResponse) {
    super("sorsa");
    this.status = status;
    this.data = data;
  }
}

function projectQuery(value: string) {
  const clean = value.replace(/["\r\n]/g, " ").replace(/\s+/g, " ").trim();
  if (/^[@#$]/.test(clean)) return clean;
  return clean.includes(" ") ? `"${clean}"` : clean;
}

function asHandle(value: string) {
  const direct = value.replace(/^@/, "").trim();
  if (handleSchema.safeParse(direct).success) return direct;
  return value.match(/@([A-Za-z0-9_]{1,15})/)?.[1] || null;
}

function httpsUrl(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function avatarUrl(value: unknown) {
  const url = httpsUrl(value);
  return url ? url.replace("_normal", "_400x400") : "";
}

function postImageUrl(link: unknown, preview: unknown) {
  const direct = httpsUrl(link);
  const thumb = httpsUrl(preview);
  const directIsMedia = /twimg\.com\/media\//i.test(direct);
  const chosen = directIsMedia ? direct : thumb;
  if (!chosen) return "";
  return /[?&]name=/i.test(chosen) ? chosen.replace(/name=[^&]+/i, "name=orig") : chosen;
}

function postImages(tweet: SorsaTweet) {
  const images: string[] = [];
  const seen = new Set<string>();
  for (const entity of tweet.entities || []) {
    if (entity.type !== "photo") continue;
    const url = postImageUrl(entity.link, entity.preview);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    images.push(url);
    if (images.length >= 4) break;
  }
  return images;
}

function mapTweets(tweets: SorsaTweet[], fallbackUsername: string) {
  return tweets
    .filter((tweet) => tweet.id && tweet.full_text?.trim() && !tweet.retweeted_status)
    .map((tweet) => ({
      id: String(tweet.id),
      text: String(tweet.full_text),
      createdAt: tweet.created_at || new Date().toISOString(),
      username: tweet.user?.username || fallbackUsername,
      displayName: tweet.user?.display_name || tweet.user?.username || fallbackUsername,
      avatarUrl: avatarUrl(tweet.user?.profile_image_url),
      images: postImages(tweet),
      likes: tweet.likes_count ?? 0,
      reposts: tweet.retweet_count ?? 0,
      replies: tweet.reply_count ?? 0,
      views: tweet.view_count ?? 0,
    }));
}

const LIMIT_MESSAGE = "Dịch vụ lấy bài viết đang quá tải hoặc đã hết hạn mức. Hãy thử lại sau ít phút.";

// Mô tả lỗi của nhà cung cấp để ghi log phía server (không chứa API key).
function describeProviderError(error: unknown) {
  if (error instanceof SorsaHttpError) return `HTTP ${error.status} ${error.data.message || ""}`.trim();
  if (error instanceof TwitterApisHttpError) return `HTTP ${error.status} ${error.detail}`.trim();
  return error instanceof Error ? error.message : "lỗi không rõ";
}

function isLimitStatus(status: number) {
  return status === 429 || status === 402 || status === 403;
}

// Lỗi nên chuyển sang nhà cung cấp còn lại: hết hạn mức, nhà cung cấp lỗi 5xx (gồm "tạm hết dung lượng") hoặc không kết nối được.
function isFailoverError(error: unknown) {
  if (isLimitError(error)) return true;
  if (error instanceof SorsaHttpError || error instanceof TwitterApisHttpError) return error.status >= 500;
  return error instanceof Error && (error.message === "connect" || error.message === "connect-twitterapis");
}

function isLimitError(error: unknown) {
  if (error instanceof SorsaHttpError) return isLimitStatus(error.status) || /limit|quota/i.test(error.data.message || "");
  if (error instanceof TwitterApisHttpError) return isLimitStatus(error.status);
  return false;
}

function sorsaError(status: number, data: SorsaResponse) {
  if (isLimitStatus(status) || /limit|quota/i.test(data.message || "")) return errorResponse(LIMIT_MESSAGE, 429);
  const fallback = status === 400
    ? "Tham số tìm bài viết không hợp lệ."
    : status === 401
      ? "API key lấy bài viết không hợp lệ."
      : status === 403
        ? "Dịch vụ lấy bài viết đã hết quota hoặc gói dịch vụ đã hết hạn."
        : status === 404
          ? "Không tìm thấy tài khoản hoặc bài viết công khai trên X."
          : status === 429
            ? "Đang vượt giới hạn lấy bài viết. Hãy thử lại sau ít phút."
            : status >= 500
              ? "Dịch vụ lấy bài viết đang lỗi. Hãy thử lại sau."
              : "Không thể lấy dữ liệu bài viết trên X.";
  return errorResponse(data.message || fallback, status >= 400 && status < 600 ? status : 502);
}

function parseSorsaBody(raw: string): SorsaResponse {
  if (!raw.trim()) return {};
  try {
    const data = JSON.parse(raw) as SorsaResponse;
    return data && typeof data === "object" ? data : {};
  } catch {
    return { message: "Dịch vụ lấy bài viết trả về dữ liệu không đọc được." };
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sorsaPost(path: string, body: Record<string, unknown>, apiKey: string) {
  const payload = JSON.stringify(body);
  return new Promise<SorsaResponse>((resolve, reject) => {
    const request = https.request({
      hostname: "api.sorsa.io",
      path: `/v3/${path}`,
      method: "POST",
      family: 4,
      timeout: 45_000,
      headers: {
        ApiKey: apiKey,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(payload),
      },
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk) => chunks.push(chunk as Buffer));
      response.on("end", () => {
        const data = parseSorsaBody(Buffer.concat(chunks).toString("utf8"));
        const status = response.statusCode || 500;
        if (status >= 400) {
          reject(new SorsaHttpError(status, data));
          return;
        }
        resolve(data);
      });
    });
    request.on("timeout", () => {
      request.destroy();
      reject(new Error("connect"));
    });
    request.on("error", () => reject(new Error("connect")));
    request.write(payload);
    request.end();
  });
}

function isRetryable(error: unknown) {
  if (error instanceof SorsaHttpError) return error.status === 429 || error.status >= 500;
  return error instanceof Error && error.message === "connect";
}

async function sorsaPostWithRetry(path: string, body: Record<string, unknown>, apiKey: string) {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await sorsaPost(path, body, apiKey);
    } catch (error) {
      last = error;
      if (!isRetryable(error) || attempt === 2) throw error;
      await sleep(Math.min(2 ** attempt, 4) * 1000);
    }
  }
  throw last;
}

function twitterApisError(status: number) {
  const fallback = status === 400
    ? "Tham số gửi tới TwitterAPIs không hợp lệ."
    : status === 401
      ? "TwitterAPIs API key không hợp lệ."
      : status === 402
        ? "TwitterAPIs đã hết credit."
        : status === 403
          ? "TwitterAPIs từ chối yêu cầu này."
          : status === 404
            ? "Không tìm thấy tài khoản hoặc bài viết công khai trên X."
            : status === 429
              ? "Đang vượt giới hạn TwitterAPIs. Hãy thử lại sau ít phút."
              : status >= 500
                ? "Dịch vụ lấy bài viết tạm thời không đủ dung lượng hoặc đang lỗi. Hãy thử lại sau ít phút."
                : "Không thể lấy dữ liệu từ TwitterAPIs.";
  return errorResponse(fallback, status >= 400 && status < 600 ? status : 502);
}

function discoverError(error: unknown) {
  if (error instanceof TwitterApisHttpError) {
    const response = twitterApisError(error.status);
    if (error.retryAfter > 0) response.headers.set("Retry-After", String(error.retryAfter));
    return response;
  }
  if (error instanceof Error && error.message === "connect-twitterapis") return errorResponse("Không thể kết nối đến TwitterAPIs. Hãy thử lại sau.", 502);
  if (error instanceof SorsaHttpError) return sorsaError(error.status, error.data);
  if (error instanceof Error && error.message === "connect") return errorResponse("Không thể kết nối đến dịch vụ lấy bài viết. Hãy thử lại sau.", 502);
  return errorResponse("Không thể lấy dữ liệu từ API bài viết trên X.", 502);
}

export async function POST(request: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  const blocked = assertAppRequest(request);
  if (blocked) return blocked;

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message || "Username hoặc tên dự án chưa hợp lệ.";
    return errorResponse(message);
  }
  if (!parsed.data.radar && !(await readSorsaAccess(auth.user.id))) {
    return errorResponse("Hãy nhập access code.", 403);
  }

  const settings = await readXApiSettings();
  const backupProvider: XApiConfig["provider"] = settings.provider === "twitterapis" ? "sorsa" : "twitterapis";
  const candidates: XApiConfig[] = [
    { provider: settings.provider, apiKey: resolveXApiKey(settings.provider, settings.keys) },
    { provider: backupProvider, apiKey: resolveXApiKey(backupProvider, settings.keys) },
  ].filter((item) => item.apiKey);
  if (!candidates.length) {
    console.error("[discover] Không có API key nào được cấu hình (Admin hoặc .env).");
    return errorResponse(settings.provider === "twitterapis" ? "TwitterAPIs API key chưa được cấu hình (env hoặc Admin)." : "API key lấy bài viết chưa được cấu hình (env hoặc Admin).", 503);
  }

  const username = parsed.data.username;
  const projectName = parsed.data.projectName;
  const projectHandle = projectName ? asHandle(projectName) : null;
  const radar = parsed.data.radar;
  const radarQuery = radar ? buildRadarQuery(projectName, username) : "";
  if (radar && !radarQuery) return errorResponse("Dự án đang viết chưa có tên để tìm radar.");
  if (radar && parsed.data.nextCursor) return errorResponse("Radar không hỗ trợ phân trang.");
  if (radar && !(await userOwnsRadarQuery(auth.user.id, projectName, username))) {
    return errorResponse("Radar chỉ tìm các dự án trong tài khoản của bạn.", 403);
  }
  if (radar) {
    const reserved = await reserveRadar(auth.user.id, radarQuery);
    if (!reserved.ok) {
      const response = errorResponse("Radar của dự án này đã được tải. Lần tải tiếp theo sau 7 giờ sáng.", 429);
      response.headers.set("Retry-After", String(reserved.retryAfter));
      return response;
    }
  }
  if (radar) {
    const limited = await consumeRadarQuota(auth.user.id);
    if (limited) {
      await releaseRadar(auth.user.id, radarQuery).catch(() => undefined);
      return limited;
    }
  }
  if (!radar) {
    const limited = await consumeDiscoverQuota(auth.user.id);
    if (limited) return limited;
  }
  const useMentions = !radar && Boolean(projectName) && !username && Boolean(projectHandle);
  const source = radar ? "radar" : useMentions ? "mentions" : username ? "author" : "topic";
  const fallbackUsername = username || projectHandle || "unknown";
  const cursor = parsed.data.nextCursor ? { next_cursor: parsed.data.nextCursor } : {};
  const mentionOrder = parsed.data.order;

  let endpoint = "search-tweets";
  let body: Record<string, unknown>;
  let queryLabel = radarQuery;

  if (radar) {
    body = { query: radarQuery, order: "latest", ...cursor };
  } else if (useMentions && projectHandle) {
    endpoint = "mentions";
    body = { query: projectHandle, order: mentionOrder, ...cursor };
    queryLabel = `@${projectHandle}`;
  } else if (!username && projectName) {
    body = { query: `${projectQuery(projectName)} -filter:retweets`, order: mentionOrder, ...cursor };
    queryLabel = String(body.query);
  } else {
    const projectFilter = projectName ? projectQuery(projectName) : "";
    const query = [`from:${username}`, projectFilter, "-filter:replies", "-filter:retweets"].filter(Boolean).join(" ");
    body = { query, order: "latest", ...cursor };
    queryLabel = query;
  }

  const fetchFrom = async (xApi: XApiConfig): Promise<SorsaResponse> => {
    if (xApi.provider === "twitterapis") {
      const searchQuery = endpoint === "mentions" && projectHandle ? `@${projectHandle} -filter:retweets` : String(body.query);
      const order = endpoint === "mentions" ? mentionOrder : String(body.order || "latest");
      return searchTwitterApisWithRetry(searchQuery, order, parsed.data.nextCursor, xApi.apiKey);
    }
    try {
      return await sorsaPostWithRetry(endpoint, body, xApi.apiKey);
    } catch (error) {
      const mentionsDown = error instanceof Error && error.message === "connect" || error instanceof SorsaHttpError && (error.status === 404 || error.status >= 500);
      const fallback = endpoint === "mentions" && projectHandle && mentionsDown;
      if (!fallback) throw error;
      return sorsaPostWithRetry("search-tweets", { query: `@${projectHandle} -filter:retweets`, order: mentionOrder, ...cursor }, xApi.apiKey);
    }
  };

  let data: SorsaResponse | null = null;
  try {
    // Hết hạn mức hoặc bị giới hạn tốc độ ở nhà cung cấp chính thì thử nhà cung cấp còn lại (nếu đã cấu hình key).
    let lastError: unknown;
    for (const candidate of candidates) {
      try {
        data = await fetchFrom(candidate);
        break;
      } catch (error) {
        lastError = error;
        console.error(`[discover] nhà cung cấp ${candidate.provider} lỗi: ${describeProviderError(error)}`);
        if (!isFailoverError(error)) throw error;
      }
    }
    if (!data) throw lastError;
  } catch (error) {
    if (radar) await releaseRadar(auth.user.id, radarQuery).catch(() => undefined);
    return discoverError(error);
  }

  let tweets = mapTweets(data.tweets || [], fallbackUsername);
  if (source !== "author" && source !== "radar" && mentionOrder !== "latest") {
    tweets = [...tweets].sort((left, right) => right.replies - left.replies || right.likes - left.likes);
  }

  return Response.json({
    tweets,
    nextCursor: typeof data.next_cursor === "string" && data.next_cursor.trim() ? data.next_cursor : null,
    query: queryLabel,
    source,
    handle: username || projectHandle || projectName,
  });
}
