const SITE_TIME_ZONE = "Asia/Shanghai";

const SITE_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: SITE_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const SITE_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: SITE_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const MAX_FORMATTED_DATE_CACHE = 2_048;
const formattedDateCache = new Map<string, string>();
const formattedDateTimeCache = new Map<string, string>();

function getBoundedDateCache(
  cache: Map<string, string>,
  key: string,
): string | undefined {
  const hit = cache.get(key);
  if (hit === undefined) return undefined;
  cache.delete(key);
  cache.set(key, hit);
  return hit;
}

function setBoundedDateCache(
  cache: Map<string, string>,
  key: string,
  formatted: string,
): void {
  if (cache.has(key)) cache.delete(key);
  while (cache.size >= MAX_FORMATTED_DATE_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  cache.set(key, formatted);
}

export function formatSiteDate(value: string | Date): string {
  if (typeof value === "string") {
    const hit = getBoundedDateCache(formattedDateCache, value);
    if (hit !== undefined) return hit;
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const parts = SITE_DATE_FORMATTER.formatToParts(date);
  let year = "";
  let month = "";
  let day = "";
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (part.type === "year") year = part.value;
    else if (part.type === "month") month = part.value;
    else if (part.type === "day") day = part.value;
  }
  const formatted = `${year}-${month}-${day}`;
  if (typeof value === "string") {
    setBoundedDateCache(formattedDateCache, value, formatted);
  }
  return formatted;
}

/**
 * 固定 Asia/Shanghai 时区与 24 小时制输出 YYYY-MM-DD HH:mm，
 * 确保服务端（如 UTC 容器）与任意时区浏览器在 SSR 水合时逐字符一致。
 */
export function formatSiteDateTime(value: string | Date): string {
  if (typeof value === "string") {
    const hit = getBoundedDateCache(formattedDateTimeCache, value);
    if (hit !== undefined) return hit;
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const parts = SITE_DATE_TIME_FORMATTER.formatToParts(date);
  let year = "";
  let month = "";
  let day = "";
  let hour = "";
  let minute = "";
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (part.type === "year") year = part.value;
    else if (part.type === "month") month = part.value;
    else if (part.type === "day") day = part.value;
    else if (part.type === "hour") hour = part.value;
    else if (part.type === "minute") minute = part.value;
  }
  const formatted = `${year}-${month}-${day} ${hour}:${minute}`;
  if (typeof value === "string") {
    setBoundedDateCache(formattedDateTimeCache, value, formatted);
  }
  return formatted;
}
