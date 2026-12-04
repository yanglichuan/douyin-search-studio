const STORAGE_HISTORY_KEY = "douyin_studio_history_v1";
const STORAGE_BOOKMARKS_KEY = "douyin_studio_bookmarks_v1";
const DEFAULT_KEYWORD = "勾股定理";
const MAX_HISTORY_ITEMS = 8;

const state = {
  keyword: DEFAULT_KEYWORD,
  mode: "all",
  sortType: 0,
  publishTime: 0,
  duration: "",
  count: 10,
  cursor: 0,
  searchId: "",
  hasMore: false,
  isLoading: false,
  items: [],
  minLikes: 0,
  localKeyword: "",
  clientSort: "default",
  isBookmarksOnly: false,
  isAutoLoadEnabled: true,
  lastElapsedMs: 0,
  lastCacheStatus: "",
  activeInlineStopFn: null,
  activeTheaterItem: null,
  abortController: null,
  bookmarks: new Set(loadJsonStorage(STORAGE_BOOKMARKS_KEY, [])),
  history: loadJsonStorage(STORAGE_HISTORY_KEY, [])
};

const els = {
  searchForm: document.getElementById("searchForm"),
  keywordInput: document.getElementById("keywordInput"),
  authStatusPill: document.getElementById("authStatusPill"),
  exportJsonBtn: document.getElementById("exportJsonBtn"),
  clearCacheBtn: document.getElementById("clearCacheBtn"),
  presetChips: document.getElementById("presetChips"),
  historyChips: document.getElementById("historyChips"),
  modeTabs: document.getElementById("modeTabs"),
  sortField: document.getElementById("sortField"),
  publishTimeField: document.getElementById("publishTimeField"),
  durationField: document.getElementById("durationField"),
  sortTypeSelect: document.getElementById("sortTypeSelect"),
  publishTimeSelect: document.getElementById("publishTimeSelect"),
  durationSelect: document.getElementById("durationSelect"),
  pageCountSelect: document.getElementById("pageCountSelect"),
  minLikesGroup: document.getElementById("minLikesGroup"),
  customMinLikes: document.getElementById("customMinLikes"),
  localKeywordInput: document.getElementById("localKeywordInput"),
  clientSortSelect: document.getElementById("clientSortSelect"),
  bookmarksOnlyToggle: document.getElementById("bookmarksOnlyToggle"),
  autoLoadToggle: document.getElementById("autoLoadToggle"),
  resetFiltersBtn: document.getElementById("resetFiltersBtn"),
  resultSummary: document.getElementById("resultSummary"),
  perfMetrics: document.getElementById("perfMetrics"),
  errorBanner: document.getElementById("errorBanner"),
  resultsGrid: document.getElementById("resultsGrid"),
  scrollSentinel: document.getElementById("scrollSentinel"),
  loadMoreBtn: document.getElementById("loadMoreBtn"),
  endNote: document.getElementById("endNote"),
  theaterModal: document.getElementById("theaterModal"),
  closeTheaterBtn: document.getElementById("closeTheaterBtn"),
  theaterPlayerWrap: document.getElementById("theaterPlayerWrap"),
  theaterAuthor: document.getElementById("theaterAuthor"),
  theaterTitle: document.getElementById("theaterTitle"),
  theaterTags: document.getElementById("theaterTags"),
  theaterStats: document.getElementById("theaterStats"),
  extractTextBtn: document.getElementById("extractTextBtn"),
  theaterOriginalLink: document.getElementById("theaterOriginalLink"),
  transcriptBox: document.getElementById("transcriptBox"),
  transcriptContent: document.getElementById("transcriptContent"),
  copyTranscriptBtn: document.getElementById("copyTranscriptBtn"),
  toast: document.getElementById("toast")
};

function loadJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJsonStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors in private browsing mode.
  }
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatHashtags(text) {
  return escapeHtml(text).replace(/(#[^\s#]+)/g, '<span class="hashtag">$1</span>');
}

function formatCount(num) {
  if (typeof num !== "number" || !Number.isFinite(num)) return "-";
  if (num >= 10000) return `${(num / 10000).toFixed(1)}w`;
  return num.toLocaleString("zh-CN");
}

function formatTime(unixSec) {
  if (!unixSec) return "未知时间";
  return new Date(unixSec * 1000).toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
}

let toastTimer = null;
function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove("visible"), 2000);
}

function toProxyImageUrl(rawUrl) {
  if (!rawUrl) return "";
  return `/api/image?url=${encodeURIComponent(rawUrl)}`;
}

function attachImageFallback(imgEl, urls, fallbackEl) {
  let index = 0;
  imgEl.addEventListener("error", () => {
    index += 1;
    if (index < urls.length) {
      imgEl.src = toProxyImageUrl(urls[index]);
    } else {
      imgEl.style.display = "none";
      if (fallbackEl) fallbackEl.style.display = "flex";
    }
  });
}

function syncFilterAvailability() {
  const isUsers = state.mode === "users";
  const isImageText = state.mode === "image-text";
  els.sortField.classList.toggle("disabled", isUsers);
  els.publishTimeField.classList.toggle("disabled", isUsers || isImageText);
  els.durationField.classList.toggle("disabled", state.mode !== "all");
}

function recordHistory(keyword) {
  const cleaned = keyword.trim();
  if (!cleaned) return;
  state.history = [cleaned, ...state.history.filter((item) => item !== cleaned)].slice(0, MAX_HISTORY_ITEMS);
  saveJsonStorage(STORAGE_HISTORY_KEY, state.history);
  renderHistoryChips();
}

function renderHistoryChips() {
  if (!state.history.length) {
    els.historyChips.hidden = true;
    return;
  }
  els.historyChips.hidden = false;
  els.historyChips.innerHTML = `<span class="chip-label">最近搜索</span>` + state.history
    .map((term) => `<button type="button" class="chip" data-keyword="${escapeHtml(term)}">${escapeHtml(term)}</button>`)
    .join("");
}

function highlightActivePreset() {
  document.querySelectorAll(".chip[data-keyword]").forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.keyword === state.keyword);
  });
}

function getFilteredItems() {
  const localQuery = state.localKeyword.trim().toLowerCase();
  const filtered = state.items.filter((item) => {
    if (state.isBookmarksOnly && !state.bookmarks.has(item.id)) return false;
    if (item.kind !== "user" && state.minLikes > 0) {
      const likes = item.stats?.diggCount ?? 0;
      if (likes < state.minLikes) return false;
    }
    if (localQuery) {
      const haystack = item.kind === "user"
        ? `${item.nickname} ${item.signature} ${item.uniqueId}`.toLowerCase()
        : `${item.title} ${item.author?.nickname || ""} ${(item.hashtags || []).join(" ")}`.toLowerCase();
      if (!haystack.includes(localQuery)) return false;
    }
    return true;
  });

  if (state.clientSort === "likes-desc") {
    return [...filtered].sort((a, b) => (b.stats?.diggCount ?? b.followerCount ?? -1) - (a.stats?.diggCount ?? a.followerCount ?? -1));
  }
  if (state.clientSort === "time-desc") {
    return [...filtered].sort((a, b) => (b.createTime || 0) - (a.createTime || 0));
  }
  return filtered;
}

function renderSkeletons(count = 8) {
  els.resultsGrid.innerHTML = Array.from({ length: count }, () => `
    <div class="skeleton-card" aria-hidden="true">
      <div class="skeleton-cover"></div>
      <div class="skeleton-lines">
        <div class="skeleton-line"></div>
        <div class="skeleton-line short"></div>
      </div>
    </div>
  `).join("");
}

function renderResults() {
  const visibleItems = getFilteredItems();
  updateTelemetry(visibleItems.length);
  els.loadMoreBtn.hidden = !state.hasMore || state.isLoading;
  els.endNote.hidden = state.hasMore || state.isLoading || state.items.length === 0;

  if (!visibleItems.length && !state.isLoading) {
    els.resultsGrid.innerHTML = `<div class="empty-state">没有符合当前筛选条件的结果，试着放宽最低赞数或切换搜索条件。</div>`;
    return;
  }

  const fragment = document.createDocumentFragment();
  visibleItems.forEach((item, index) => {
    fragment.appendChild(item.kind === "user" ? buildUserCard(item) : buildMediaCard(item, index));
  });
  els.resultsGrid.innerHTML = "";
  els.resultsGrid.appendChild(fragment);
}

function buildMediaCard(item, index = 0) {
  const card = document.createElement("article");
  card.className = "media-card";
  const isSaved = state.bookmarks.has(item.id);
  const coverUrl = toProxyImageUrl(item.coverUrls?.[0] || "");
  const avatarUrl = toProxyImageUrl(item.author?.avatarUrls?.[0] || "");
  const loadingAttr = index < 8 ? "eager" : "lazy";
  const typeText = item.kind === "image-text" ? "图文" : "视频";

  card.innerHTML = `
    <div class="cover-stage">
      <img class="cover-img" loading="${loadingAttr}" decoding="async" alt="封面" src="${escapeHtml(coverUrl)}" />
      <div class="cover-fallback">封面暂不可用</div>
      ${item.embedUrl ? `<button type="button" class="play-trigger" aria-label="页内直接播放"><span class="play-orb">▶</span></button>` : ""}
      <span class="badge-top-left">${escapeHtml(typeText)}</span>
      <span class="badge-bottom-left">♥ ${escapeHtml(formatCount(item.stats?.diggCount))}</span>
      <button type="button" class="bookmark-btn ${isSaved ? "saved" : ""}" title="${isSaved ? "取消收藏" : "收藏到本地"}">${isSaved ? "★" : "☆"}</button>
    </div>
    <div class="card-content">
      <div class="card-title">${formatHashtags(item.title)}</div>
      <div class="author-meta">
        <img class="avatar" loading="${loadingAttr}" decoding="async" alt="头像" src="${escapeHtml(avatarUrl)}" />
        <div class="author-text">
          <div class="author-name">${escapeHtml(item.author?.nickname || "未知作者")}</div>
          <div class="publish-time">${escapeHtml(formatTime(item.createTime))}</div>
        </div>
      </div>
      <div class="card-actions">
        ${item.embedUrl ? `<button type="button" class="btn btn-primary theater-btn">剧场播放</button>` : ""}
        ${item.playUrl ? `<a class="btn btn-ghost" href="${escapeHtml(item.playUrl)}" target="_blank" rel="noopener noreferrer">原页</a>` : ""}
      </div>
    </div>
  `;

  const coverStage = card.querySelector(".cover-stage");
  const coverImg = card.querySelector(".cover-img");
  const coverFallback = card.querySelector(".cover-fallback");
  const avatarImg = card.querySelector(".avatar");
  if (item.coverUrls?.length) {
    attachImageFallback(coverImg, item.coverUrls, coverFallback);
  } else {
    coverImg.style.display = "none";
    coverFallback.style.display = "flex";
  }
  if (item.author?.avatarUrls?.length) {
    attachImageFallback(avatarImg, item.author.avatarUrls);
  }

  const playTrigger = card.querySelector(".play-trigger");
  if (playTrigger) {
    playTrigger.addEventListener("click", () => startInlinePlayback(coverStage, item));
  }

  const theaterBtn = card.querySelector(".theater-btn");
  if (theaterBtn) {
    theaterBtn.addEventListener("click", () => openTheater(item));
  }

  const bookmarkBtn = card.querySelector(".bookmark-btn");
  bookmarkBtn.addEventListener("click", () => toggleBookmark(item.id, bookmarkBtn));

  return card;
}

function buildUserCard(item) {
  const card = document.createElement("article");
  card.className = "user-card";
  const avatarUrl = toProxyImageUrl(item.avatarUrls?.[0] || "");
  card.innerHTML = `
    <div class="user-card-head">
      <img class="avatar" loading="lazy" decoding="async" alt="用户头像" src="${escapeHtml(avatarUrl)}" />
      <div class="author-text">
        <div class="author-name">${escapeHtml(item.nickname)}</div>
        <div class="publish-time">${item.uniqueId ? `抖音号：${escapeHtml(item.uniqueId)}` : "创作者"}</div>
      </div>
    </div>
    <p class="user-sig">${escapeHtml(item.signature || "暂无个人简介")}</p>
    <div class="user-stats">
      <span>粉丝 ${escapeHtml(formatCount(item.followerCount))}</span>
      <span>作品 ${escapeHtml(formatCount(item.awemeCount))}</span>
      <span>获赞 ${escapeHtml(formatCount(item.totalFavorited))}</span>
    </div>
  `;
  const avatarImg = card.querySelector(".avatar");
  if (item.avatarUrls?.length) {
    attachImageFallback(avatarImg, item.avatarUrls);
  }
  return card;
}

function startInlinePlayback(coverStage, item) {
  if (state.activeInlineStopFn) {
    state.activeInlineStopFn();
  }
  const previousNodes = [...coverStage.childNodes];
  coverStage.innerHTML = `<iframe class="inline-iframe" src="${escapeHtml(item.embedUrl)}" allow="autoplay; fullscreen" allowfullscreen referrerpolicy="unsafe-url"></iframe>`;

  state.activeInlineStopFn = () => {
    coverStage.innerHTML = "";
    previousNodes.forEach((node) => coverStage.appendChild(node));
    state.activeInlineStopFn = null;
  };
}

function toggleBookmark(itemId, buttonEl) {
  if (!itemId) return;
  if (state.bookmarks.has(itemId)) {
    state.bookmarks.delete(itemId);
    buttonEl.classList.remove("saved");
    buttonEl.textContent = "☆";
    showToast("已取消收藏");
  } else {
    state.bookmarks.add(itemId);
    buttonEl.classList.add("saved");
    buttonEl.textContent = "★";
    showToast("已加入本地收藏");
  }
  saveJsonStorage(STORAGE_BOOKMARKS_KEY, [...state.bookmarks]);
  if (state.isBookmarksOnly) renderResults();
}

function openTheater(item) {
  if (state.activeInlineStopFn) state.activeInlineStopFn();
  state.activeTheaterItem = item;
  els.theaterPlayerWrap.innerHTML = `<iframe src="${escapeHtml(item.embedUrl)}" allow="autoplay; fullscreen" allowfullscreen referrerpolicy="unsafe-url"></iframe>`;
  els.theaterAuthor.innerHTML = `
    <div class="author-meta">
      <img class="avatar" alt="头像" src="${escapeHtml(toProxyImageUrl(item.author?.avatarUrls?.[0] || ""))}" />
      <div class="author-text">
        <div class="author-name">${escapeHtml(item.author?.nickname || "未知作者")}</div>
        <div class="publish-time">发布于 ${escapeHtml(formatTime(item.createTime))} · ID ${escapeHtml(item.id)}</div>
      </div>
    </div>
  `;
  els.theaterTitle.textContent = item.title;
  els.theaterTags.innerHTML = (item.hashtags || [])
    .map((tag) => `<button type="button" class="chip" data-keyword="${escapeHtml(tag)}">#${escapeHtml(tag)}</button>`)
    .join("");
  els.theaterStats.innerHTML = `
    <span>♥ 点赞 ${escapeHtml(formatCount(item.stats?.diggCount))}</span>
    ${item.stats?.commentCount != null ? `<span>💬 评论 ${escapeHtml(formatCount(item.stats.commentCount))}</span>` : ""}
    ${item.stats?.shareCount != null ? `<span>↗ 分享 ${escapeHtml(formatCount(item.stats.shareCount))}</span>` : ""}
  `;
  els.theaterOriginalLink.href = item.playUrl || "#";
  els.transcriptBox.hidden = !item.highQualityText;
  els.transcriptContent.textContent = item.highQualityText || "";
  els.theaterModal.hidden = false;
  document.body.style.overflow = "hidden";
}

function closeTheater() {
  els.theaterModal.hidden = true;
  els.theaterPlayerWrap.innerHTML = "";
  state.activeTheaterItem = null;
  document.body.style.overflow = "";
}

async function extractCurrentTranscript() {
  const item = state.activeTheaterItem;
  if (!item?.id) return;
  els.extractTextBtn.disabled = true;
  els.extractTextBtn.textContent = "提取中…";
  try {
    const res = await fetch(`/api/video/text?videoId=${encodeURIComponent(item.id)}`);
    const payload = await res.json();
    if (!payload.ok) throw new Error(payload.error?.message || "提取失败");
    const text = payload.text || "该作品暂未返回可提取文案";
    item.highQualityText = payload.text || "";
    els.transcriptContent.textContent = text;
    els.transcriptBox.hidden = false;
  } catch (err) {
    showToast(`文案提取失败：${err.message}`);
  } finally {
    els.extractTextBtn.disabled = false;
    els.extractTextBtn.textContent = "提取视频文案";
  }
}

function updateTelemetry(visibleCount) {
  els.resultSummary.textContent = `关键词「${state.keyword}」· 已加载 ${state.items.length} 条，当前展示 ${visibleCount} 条`;
  const badges = [];
  if (state.lastElapsedMs) {
    badges.push(`<span class="metric-badge">响应 ${state.lastElapsedMs} ms</span>`);
  }
  if (state.lastCacheStatus) {
    badges.push(`<span class="metric-badge ${state.lastCacheStatus === "HIT" ? "hit" : ""}">缓存 ${state.lastCacheStatus}</span>`);
  }
  els.perfMetrics.innerHTML = badges.join("");
}

async function fetchSearchPage({ isAppend = false } = {}) {
  if (state.isLoading && isAppend) return;
  if (!isAppend && state.abortController) {
    state.abortController.abort();
  }

  state.abortController = new AbortController();
  state.isLoading = true;
  els.errorBanner.hidden = true;

  if (!isAppend) {
    state.cursor = 0;
    state.searchId = "";
    state.items = [];
    renderSkeletons(Math.min(state.count, 8));
    els.resultSummary.textContent = `正在搜索「${state.keyword}」…`;
  } else {
    els.loadMoreBtn.disabled = true;
    els.loadMoreBtn.textContent = "加载中…";
  }

  const params = new URLSearchParams({
    mode: state.mode,
    keyword: state.keyword,
    count: String(state.count),
    sortType: String(state.sortType),
    publishTime: String(state.publishTime),
    duration: state.duration
  });
  if (isAppend && state.cursor > 0) {
    params.set("cursor", String(state.cursor));
    if (state.searchId) params.set("searchId", state.searchId);
  }

  try {
    const startMs = performance.now();
    const response = await fetch(`/api/search?${params.toString()}`, {
      signal: state.abortController.signal
    });
    const payload = await response.json();
    state.lastElapsedMs = Math.round(performance.now() - startMs);
    state.lastCacheStatus = response.headers.get("X-Cache") || "";

    if (!response.ok || !payload.ok) {
      throw new Error(payload.error?.message || `请求失败 (${response.status})`);
    }

    const incoming = Array.isArray(payload.items) ? payload.items : [];
    const existingIds = new Set(state.items.map((entry) => entry.id).filter(Boolean));
    const dedupedIncoming = incoming.filter((entry) => !entry.id || !existingIds.has(entry.id));

    state.items = isAppend ? [...state.items, ...dedupedIncoming] : incoming;
    state.cursor = payload.cursor || 0;
    state.searchId = payload.searchId || state.searchId;
    state.hasMore = Boolean(payload.hasMore && incoming.length > 0);
    if (!isAppend) recordHistory(state.keyword);
  } catch (error) {
    if (error.name === "AbortError") return;
    els.errorBanner.textContent = `搜索出错：${error.message}`;
    els.errorBanner.hidden = false;
  } finally {
    state.isLoading = false;
    els.loadMoreBtn.disabled = false;
    els.loadMoreBtn.textContent = "加载下一页";
    renderResults();
  }
}

async function checkAuthStatus() {
  try {
    const res = await fetch("/api/auth/status");
    const payload = await res.json();
    if (payload.ok && payload.loggedIn) {
      els.authStatusPill.textContent = "● 抖音 CLI 已授权";
      els.authStatusPill.classList.add("connected");
    } else {
      els.authStatusPill.textContent = "▲ 未登录（请运行 auth login）";
      els.authStatusPill.classList.add("warning");
    }
  } catch {
    els.authStatusPill.textContent = "▲ CLI 状态异常";
    els.authStatusPill.classList.add("warning");
  }
}

function bindEvents() {
  els.searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const nextKeyword = els.keywordInput.value.trim();
    if (!nextKeyword) return;
    state.keyword = nextKeyword;
    highlightActivePreset();
    fetchSearchPage({ isAppend: false });
  });

  document.addEventListener("click", (event) => {
    const chip = event.target.closest(".chip[data-keyword]");
    if (!chip) return;
    const keyword = chip.dataset.keyword;
    if (!keyword) return;
    if (!els.theaterModal.hidden) closeTheater();
    state.keyword = keyword;
    els.keywordInput.value = keyword;
    highlightActivePreset();
    fetchSearchPage({ isAppend: false });
  });

  els.modeTabs.addEventListener("click", (event) => {
    const btn = event.target.closest(".seg-btn[data-mode]");
    if (!btn || btn.dataset.mode === state.mode) return;
    state.mode = btn.dataset.mode;
    els.modeTabs.querySelectorAll(".seg-btn").forEach((el) => {
      const active = el === btn;
      el.classList.toggle("active", active);
      el.setAttribute("aria-selected", String(active));
    });
    syncFilterAvailability();
    fetchSearchPage({ isAppend: false });
  });

  els.sortTypeSelect.addEventListener("change", () => {
    state.sortType = Number(els.sortTypeSelect.value);
    fetchSearchPage({ isAppend: false });
  });
  els.publishTimeSelect.addEventListener("change", () => {
    state.publishTime = Number(els.publishTimeSelect.value);
    fetchSearchPage({ isAppend: false });
  });
  els.durationSelect.addEventListener("change", () => {
    state.duration = els.durationSelect.value;
    fetchSearchPage({ isAppend: false });
  });
  els.pageCountSelect.addEventListener("change", () => {
    state.count = Number(els.pageCountSelect.value);
    fetchSearchPage({ isAppend: false });
  });

  els.minLikesGroup.addEventListener("click", (event) => {
    const chip = event.target.closest(".mini-chip[data-likes]");
    if (!chip) return;
    state.minLikes = Number(chip.dataset.likes);
    els.customMinLikes.value = "";
    els.minLikesGroup.querySelectorAll(".mini-chip").forEach((el) => el.classList.toggle("active", el === chip));
    renderResults();
  });

  els.customMinLikes.addEventListener("input", () => {
    state.minLikes = Math.max(0, Number(els.customMinLikes.value) || 0);
    els.minLikesGroup.querySelectorAll(".mini-chip").forEach((el) => el.classList.remove("active"));
    renderResults();
  });

  let localDebounce = null;
  els.localKeywordInput.addEventListener("input", () => {
    clearTimeout(localDebounce);
    localDebounce = setTimeout(() => {
      state.localKeyword = els.localKeywordInput.value;
      renderResults();
    }, 120);
  });

  els.clientSortSelect.addEventListener("change", () => {
    state.clientSort = els.clientSortSelect.value;
    renderResults();
  });

  els.bookmarksOnlyToggle.addEventListener("change", () => {
    state.isBookmarksOnly = els.bookmarksOnlyToggle.checked;
    renderResults();
  });

  els.autoLoadToggle.addEventListener("change", () => {
    state.isAutoLoadEnabled = els.autoLoadToggle.checked;
  });

  els.resetFiltersBtn.addEventListener("click", () => {
    state.sortType = 0;
    state.publishTime = 0;
    state.duration = "";
    state.minLikes = 0;
    state.localKeyword = "";
    state.clientSort = "default";
    state.isBookmarksOnly = false;
    els.sortTypeSelect.value = "0";
    els.publishTimeSelect.value = "0";
    els.durationSelect.value = "";
    els.customMinLikes.value = "";
    els.localKeywordInput.value = "";
    els.clientSortSelect.value = "default";
    els.bookmarksOnlyToggle.checked = false;
    els.minLikesGroup.querySelectorAll(".mini-chip").forEach((el, idx) => el.classList.toggle("active", idx === 0));
    fetchSearchPage({ isAppend: false });
    showToast("已重置全部筛选条件");
  });

  els.loadMoreBtn.addEventListener("click", () => fetchSearchPage({ isAppend: true }));
  els.closeTheaterBtn.addEventListener("click", closeTheater);
  els.theaterModal.addEventListener("click", (event) => {
    if (event.target === els.theaterModal) closeTheater();
  });
  els.extractTextBtn.addEventListener("click", extractCurrentTranscript);
  els.copyTranscriptBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(els.transcriptContent.textContent || "");
      showToast("文案已复制");
    } catch {
      showToast("复制失败");
    }
  });

  els.exportJsonBtn.addEventListener("click", () => {
    const visible = getFilteredItems();
    const blob = new Blob([JSON.stringify(visible, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `douyin-search-${state.keyword}-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast(`已导出 ${visible.length} 条结果`);
  });

  els.clearCacheBtn.addEventListener("click", async () => {
    try {
      const res = await fetch("/api/cache/clear", { method: "POST" });
      const payload = await res.json();
      showToast(`已清空 ${payload.clearedEntries ?? 0} 条缓存`);
    } catch {
      showToast("清空缓存失败");
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !els.theaterModal.hidden) {
      closeTheater();
    } else if (event.key === "/" && document.activeElement?.tagName !== "INPUT") {
      event.preventDefault();
      els.keywordInput.focus();
      els.keywordInput.select();
    }
  });

  const observer = new IntersectionObserver((entries) => {
    const isVisible = entries.some((entry) => entry.isIntersecting);
    if (isVisible && state.isAutoLoadEnabled && state.hasMore && !state.isLoading) {
      fetchSearchPage({ isAppend: true });
    }
  }, { rootMargin: "240px" });
  observer.observe(els.scrollSentinel);
}

function init() {
  els.keywordInput.value = state.keyword;
  renderHistoryChips();
  highlightActivePreset();
  syncFilterAvailability();
  bindEvents();
  checkAuthStatus();
  fetchSearchPage({ isAppend: false });
}

init();
