import {
  ALLOWED_DURATIONS,
  ALLOWED_PUBLISH_TIMES,
  ALLOWED_SEARCH_MODES,
  ALLOWED_SORT_TYPES,
  DEFAULT_PAGE_COUNT,
  MAX_KEYWORD_LENGTH,
  MAX_PAGE_COUNT,
  MIN_PAGE_COUNT
} from "../config.js";

/**
 * Custom error for invalid API query inputs.
 */
export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
    this.statusCode = 400;
  }
}

/**
 * Validate and coerce incoming search query parameters.
 * @param {Record<string, string | undefined>} queryParams
 */
export function parseSearchQuery(queryParams) {
  const mode = (queryParams.mode || "all").trim();
  if (!ALLOWED_SEARCH_MODES.includes(mode)) {
    throw new ValidationError(`Unsupported search mode: ${mode}`);
  }

  const keyword = (queryParams.keyword || "").trim();
  if (!keyword) {
    throw new ValidationError("Search keyword is required");
  }
  if (keyword.length > MAX_KEYWORD_LENGTH) {
    throw new ValidationError(`Keyword exceeds ${MAX_KEYWORD_LENGTH} characters`);
  }

  const count = parseBoundedInt(queryParams.count, DEFAULT_PAGE_COUNT, MIN_PAGE_COUNT, MAX_PAGE_COUNT, "count");
  const cursor = parseNonNegativeInt(queryParams.cursor, 0, "cursor");
  const sortType = parseAllowedInt(queryParams.sortType, 0, ALLOWED_SORT_TYPES, "sortType");
  const publishTime = parseAllowedInt(queryParams.publishTime, 0, ALLOWED_PUBLISH_TIMES, "publishTime");
  const duration = (queryParams.duration || "").trim();
  if (!ALLOWED_DURATIONS.includes(duration)) {
    throw new ValidationError(`Unsupported duration filter: ${duration}`);
  }

  const searchId = (queryParams.searchId || "").trim();
  const userFilter = (queryParams.filter || "").trim();

  return { mode, keyword, count, cursor, sortType, publishTime, duration, searchId, userFilter };
}

function parseBoundedInt(rawValue, fallback, minValue, maxValue, fieldName) {
  if (rawValue === undefined || rawValue === "") return fallback;
  const parsed = Number(rawValue);
  if (!Number.isInteger(parsed) || parsed < minValue || parsed > maxValue) {
    throw new ValidationError(`${fieldName} must be an integer between ${minValue} and ${maxValue}`);
  }
  return parsed;
}

function parseNonNegativeInt(rawValue, fallback, fieldName) {
  if (rawValue === undefined || rawValue === "") return fallback;
  const parsed = Number(rawValue);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new ValidationError(`${fieldName} must be a non-negative integer`);
  }
  return parsed;
}

function parseAllowedInt(rawValue, fallback, allowedValues, fieldName) {
  if (rawValue === undefined || rawValue === "") return fallback;
  const parsed = Number(rawValue);
  if (!Number.isInteger(parsed) || !allowedValues.includes(parsed)) {
    throw new ValidationError(`${fieldName} must be one of: ${allowedValues.join(", ")}`);
  }
  return parsed;
}

/**
 * Extract hashtag tokens from a video description string.
 * @param {string} description
 * @returns {string[]}
 */
export function extractHashtags(description) {
  if (!description) return [];
  const matches = description.match(/#[^\s#]+/g) || [];
  return [...new Set(matches.map((tag) => tag.slice(1)).filter(Boolean))];
}

/**
 * Normalize a single video/all/image-text entry into a unified item schema.
 * @param {Record<string, any>} rawEntry
 * @param {string} mode
 */
function normalizeMediaEntry(rawEntry, mode) {
  const aweme = rawEntry.aweme_info || rawEntry;
  const awemeId = String(aweme.aweme_id || aweme.item_id || "");
  const description = String(aweme.desc || aweme.title || "");
  const coverUrls = aweme.video?.cover?.url_list || aweme.cover?.url_list || [];
  const avatarUrls = aweme.author?.avatar_thumb?.url_list || [];
  const stats = aweme.statistics || {};

  return {
    kind: mode === "image-text" ? "image-text" : "video",
    itemType: rawEntry.type ?? 1,
    id: awemeId,
    title: description || "无标题作品",
    hashtags: extractHashtags(description),
    coverUrls,
    playUrl: aweme.video?.play_addr || aweme.share_url || "",
    embedUrl: awemeId ? `https://open.douyin.com/player/video?vid=${encodeURIComponent(awemeId)}&autoplay=1` : "",
    createTime: Number(aweme.create_time || 0),
    highQualityText: String(aweme.high_quality_text || ""),
    author: {
      nickname: String(aweme.author?.nickname || "未知作者"),
      avatarUrls,
      uniqueId: String(aweme.author?.unique_id || aweme.author?.short_id || "")
    },
    stats: {
      diggCount: toOptionalNumber(stats.digg_count ?? aweme.digg_count),
      commentCount: toOptionalNumber(stats.comment_count ?? aweme.comment_count),
      shareCount: toOptionalNumber(stats.share_count ?? aweme.share_count),
      collectCount: toOptionalNumber(stats.collect_count ?? aweme.collect_count)
    }
  };
}

/**
 * Normalize a single user search entry into a unified user schema.
 * @param {Record<string, any>} rawEntry
 */
function normalizeUserEntry(rawEntry) {
  const userObj = rawEntry.user_info || rawEntry;
  const avatarUrls = userObj.avatar_thumb?.url_list || userObj.avatar_larger?.url_list || [];
  return {
    kind: "user",
    itemType: rawEntry.type ?? 2,
    id: String(userObj.uid || userObj.sec_uid || userObj.unique_id || ""),
    nickname: String(userObj.nickname || "未知用户"),
    signature: String(userObj.signature || ""),
    uniqueId: String(userObj.unique_id || userObj.short_id || ""),
    avatarUrls,
    followerCount: toOptionalNumber(userObj.follower_count),
    awemeCount: toOptionalNumber(userObj.aweme_count),
    totalFavorited: toOptionalNumber(userObj.total_favorited)
  };
}

function toOptionalNumber(rawValue) {
  if (rawValue === undefined || rawValue === null || rawValue === "") return null;
  const num = Number(rawValue);
  return Number.isFinite(num) ? num : null;
}

/**
 * Normalize raw douyin-open-cli search responses across all modes.
 * @param {Record<string, any>} cliResponse
 * @param {string} mode
 */
export function normalizeSearchResponse(cliResponse, mode) {
  const outerData = cliResponse?.data || {};
  const payload = outerData.data || outerData;
  const rawList = extractRawList(payload, mode);

  const items = mode === "users"
    ? rawList.map(normalizeUserEntry)
    : rawList.map((entry) => normalizeMediaEntry(entry, mode));

  return {
    mode,
    logId: String(outerData.log_id || ""),
    cursor: Number(payload.cursor || 0),
    hasMore: Boolean(payload.has_more),
    searchId: String(payload.search_id || ""),
    items
  };
}

function extractRawList(payload, mode) {
  if (mode === "video" && Array.isArray(payload.video_list)) return payload.video_list;
  if (Array.isArray(payload.result)) return payload.result;
  if (Array.isArray(payload.data)) return payload.data;
  if (Array.isArray(payload.user_list)) return payload.user_list;
  return [];
}
