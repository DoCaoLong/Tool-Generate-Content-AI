// Giới hạn số bài tính điểm mỗi tuần của chiến dịch Nucleus và mốc tuần theo giờ Việt Nam.

// Tuần bắt đầu vào thứ Hai (0 = Chủ nhật). 07:00 giờ Việt Nam (UTC+7) trùng 00:00 UTC.
export const WEEK_START_DAY = 1;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface WeeklyPostLimit {
  limit: number;
  sectionIndex: number;
}

function plainText(html: string) {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/[*_]/g, "")
    .replace(/\s+/g, " ");
}

// Tìm cụm như "3 posts per week", "up to 5 posts per campaign week", "1 original post per campaign week", "7 tweets per week".
// Cho phép tối đa 2 chữ chen giữa số và "post" ("original") hoặc giữa "per" và "week" ("campaign").
const WEEKLY_PATTERN = /(\d{1,3})\s+(?:[a-z-]+\s+){0,2}?(?:posts?|tweets?|bài(?:\s*viết)?)\s*(?:per|a|each|every|\/|mỗi|một)\s*(?:[a-z-]+\s+){0,2}?(?:week|tuần)/i;

function nameKey(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

// Tìm chiến dịch của dự án: ưu tiên dấu "--- Nucleus: slug ---" trong tài liệu, sau đó đến tên trùng hoặc tên bắt đầu bằng nhau.
export function matchNucleusCampaign<T extends { id: string; slug: string | null; name: string }>(campaigns: T[], project: { name: string; documents: string }): T | null {
  const marker = /--- Nucleus:\s*(\S+)\s*---/.exec(project.documents)?.[1]?.toLowerCase();
  if (marker) {
    const byMarker = campaigns.find((item) => (item.slug || "").toLowerCase() === marker || item.id.toLowerCase() === marker);
    if (byMarker) return byMarker;
  }
  const key = nameKey(project.name);
  if (key.length < 4) return null;
  const exact = campaigns.find((item) => nameKey(item.name) === key);
  if (exact) return exact;
  return campaigns.find((item) => {
    const other = nameKey(item.name);
    return other.length >= 4 && (other.startsWith(key) || key.startsWith(other));
  }) || null;
}

export function extractWeeklyPostLimit(details: Array<{ title: string; html: string }>): WeeklyPostLimit | null {
  const ordered = details
    .map((section, index) => ({ section, index }))
    .sort((left, right) => Number(/scoring/i.test(right.section.title)) - Number(/scoring/i.test(left.section.title)));
  for (const { section, index } of ordered) {
    const match = WEEKLY_PATTERN.exec(plainText(section.html));
    const limit = match ? Number(match[1]) : 0;
    if (limit > 0 && limit <= 100) return { limit, sectionIndex: index };
  }
  return null;
}

// Đầu tuần hiện tại: 07:00 giờ Việt Nam (00:00 UTC) của ngày WEEK_START_DAY gần nhất.
export function weekStartVn(now = new Date()) {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const back = (new Date(midnight).getUTCDay() - WEEK_START_DAY + 7) % 7;
  return new Date(midnight - back * DAY_MS);
}

export function nextWeekStartVn(now = new Date()) {
  return new Date(weekStartVn(now).getTime() + 7 * DAY_MS);
}

export function countPostsThisWeek(createdAt: string[], now = new Date()) {
  const start = weekStartVn(now).getTime();
  const end = nextWeekStartVn(now).getTime();
  return createdAt.filter((value) => {
    const time = new Date(value).getTime();
    return time >= start && time < end;
  }).length;
}

export function formatWeekReset(now = new Date()) {
  return new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }).format(nextWeekStartVn(now));
}
