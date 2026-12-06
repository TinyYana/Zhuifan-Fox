/* 純邏輯：預設值、遷移、過濾、下一集、片頭、彈幕密度、儲存配額。不碰 DOM 與 browser。 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.AniPlusDecisions = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var SCHEMA = 2;

  function defaults() {
    return {
      schemaVersion: SCHEMA,
      enabled: true,
      ageGate: true,
      nextEpisode: true,
      nextCountdown: 0,
      clickSkipAd: true,
      hideAdblockNag: true,
      skipOp: true,
      skipOpSeconds: 90,
      rememberOpBySeries: true,
      opBySeries: {},
      danmakuEnabled: true,
      keywords: [],
      jumpPoints: [
        { id: "t90", label: "1:30", seconds: 90 },
        { id: "t300", label: "5:00", seconds: 300 }
      ],
      danmakuFont: "",
      danmakuSize: 0,
      danmakuOpacity: 1,
      danmakuShadow: 0,
      danmakuOutline: 0,
      hoverPause: true,
      trajectory: true,
      screenshotWidth: 1920,
      screenshotHeight: 1080,
      shotDanmaku: true,
      shotInfo: true,
      shotAutoDownload: false,
      recordFormat: "webm",
      recordDanmaku: true,
      recordInfo: true,
      recordFps: 12,
      recordMaxSeconds: 30,
      darkMode: "off",
      searchSelection: true,
      seasonNotify: false,
      watchlist: [],
      blockedUsers: [],
      blockedTexts: [],
      keyScreenshot: "",
      keyDanmaku: "",
      keySkipOp: "",
      keyNext: "",
      pipDanmaku: true
    };
  }

  function clamp(n, min, max, fallback) {
    var v = Number(n);
    if (!Number.isFinite(v)) return fallback;
    return Math.min(max, Math.max(min, v));
  }

  function asStringList(value) {
    if (Array.isArray(value)) {
      return value.map(function (item) { return String(item == null ? "" : item).trim(); }).filter(Boolean);
    }
    if (typeof value === "string") {
      return value.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    }
    return [];
  }

  function asJumpPoints(value) {
    if (!Array.isArray(value)) return defaults().jumpPoints;
    var out = [];
    for (var i = 0; i < value.length; i++) {
      var item = value[i] || {};
      var seconds = Number(item.seconds);
      if (!Number.isFinite(seconds) || seconds < 0 || seconds > 24 * 3600) continue;
      out.push({
        id: String(item.id || ("j" + i + "-" + seconds)),
        label: String(item.label || formatTime(seconds)).slice(0, 24),
        seconds: Math.round(seconds)
      });
    }
    return out;
  }

  function asWatchlist(value) {
    if (!Array.isArray(value)) return [];
    var out = [];
    for (var i = 0; i < value.length; i++) {
      var item = value[i] || {};
      var title = String(item.title || "").trim();
      if (!title) continue;
      out.push({
        title: title.slice(0, 80),
        lastSn: item.lastSn == null || item.lastSn === "" ? "" : String(item.lastSn),
        href: String(item.href || ""),
        seen: Boolean(item.seen)
      });
    }
    return out.slice(0, 200);
  }

  function migrate(stored) {
    var base = defaults();
    var src = stored && typeof stored === "object" ? stored : {};
    var previousSchema = Number(src.schemaVersion) || 0;
    var key;
    for (key in base) {
      if (Object.prototype.hasOwnProperty.call(src, key) && src[key] != null) base[key] = src[key];
    }
    base.schemaVersion = SCHEMA;
    if (previousSchema < 2 && base.darkMode === "follow") base.darkMode = "off";
    if (base.darkMode === "follow") base.darkMode = "system";
    base.enabled = Boolean(base.enabled);
    base.ageGate = Boolean(base.ageGate);
    base.nextEpisode = Boolean(base.nextEpisode);
    base.clickSkipAd = Boolean(base.clickSkipAd);
    base.hideAdblockNag = Boolean(base.hideAdblockNag);
    base.skipOp = Boolean(base.skipOp);
    base.rememberOpBySeries = Boolean(base.rememberOpBySeries);
    base.danmakuEnabled = Boolean(base.danmakuEnabled);
    base.hoverPause = Boolean(base.hoverPause);
    base.trajectory = Boolean(base.trajectory);
    base.shotDanmaku = Boolean(base.shotDanmaku);
    base.shotInfo = Boolean(base.shotInfo);
    base.shotAutoDownload = Boolean(base.shotAutoDownload);
    base.recordDanmaku = Boolean(base.recordDanmaku);
    base.recordInfo = Boolean(base.recordInfo);
    base.searchSelection = Boolean(base.searchSelection);
    base.seasonNotify = Boolean(base.seasonNotify);
    base.pipDanmaku = Boolean(base.pipDanmaku);
    base.nextCountdown = clamp(base.nextCountdown, 0, 30, 0);
    base.skipOpSeconds = clamp(base.skipOpSeconds, 0, 600, 90);
    base.danmakuSize = clamp(base.danmakuSize, 0, 72, 0);
    base.danmakuOpacity = clamp(base.danmakuOpacity, 0.15, 1, 1);
    base.danmakuShadow = clamp(base.danmakuShadow, 0, 24, 0);
    base.danmakuOutline = clamp(base.danmakuOutline, 0, 12, 0);
    base.screenshotWidth = clamp(base.screenshotWidth, 640, 1920, 1920);
    base.screenshotHeight = clamp(base.screenshotHeight, 360, 1080, 1080);
    base.recordFps = clamp(base.recordFps, 4, 30, 12);
    base.recordMaxSeconds = clamp(base.recordMaxSeconds, 3, 90, 30);
    if (["webm", "mp4", "gif"].indexOf(base.recordFormat) < 0) base.recordFormat = "webm";
    if (["off", "on", "system"].indexOf(base.darkMode) < 0) base.darkMode = "off";
    base.keywords = asStringList(base.keywords).slice(0, 300);
    base.blockedUsers = asStringList(base.blockedUsers).slice(0, 300);
    base.blockedTexts = asStringList(base.blockedTexts).slice(0, 300);
    base.jumpPoints = asJumpPoints(base.jumpPoints);
    base.watchlist = asWatchlist(base.watchlist);
    base.danmakuFont = String(base.danmakuFont || "").slice(0, 80);
    base.keyScreenshot = String(base.keyScreenshot || "");
    base.keyDanmaku = String(base.keyDanmaku || "");
    base.keySkipOp = String(base.keySkipOp || "");
    base.keyNext = String(base.keyNext || "");
    if (bindingsConflict(base.keyScreenshot, base.keyDanmaku)) base.keyDanmaku = "";
    var op = {};
    if (base.opBySeries && typeof base.opBySeries === "object") {
      Object.keys(base.opBySeries).slice(0, 200).forEach(function (name) {
        op[String(name).slice(0, 80)] = clamp(base.opBySeries[name], 0, 600, 90);
      });
    }
    base.opBySeries = op;
    return base;
  }

  var LOCAL_KEYS = ["keywords", "jumpPoints", "watchlist", "blockedUsers", "blockedTexts", "opBySeries"];

  function splitStorage(settings, maxSyncBytes) {
    var clean = migrate(settings);
    var limit = maxSyncBytes || 70000;
    var local = {};
    var sync = {};
    var key;
    for (key in clean) {
      if (LOCAL_KEYS.indexOf(key) >= 0) local[key] = clean[key];
      else sync[key] = clean[key];
    }
    var moved = [];
    if (jsonSize(sync) + jsonSize(local) > limit) {
      LOCAL_KEYS.forEach(function (bulky) {
        if (jsonSize(sync) <= limit) return;
        moved.push(bulky);
      });
    }
    /* 較大的清單一律放 local，避免同步配額把整包設定寫爆。 */
    moved = LOCAL_KEYS.slice();
    var syncBytes = jsonSize(sync);
    return { sync: sync, local: local, moved: moved, syncBytes: syncBytes, overQuota: syncBytes > limit };
  }

  function jsonSize(value) {
    try { return new TextEncoder().encode(JSON.stringify(value)).length; }
    catch (e) { return JSON.stringify(value).length; }
  }

  function bindingsConflict(a, b) {
    return Boolean(a) && Boolean(b) && String(a) === String(b);
  }

  function isTypingTarget(el) {
    if (!el) return false;
    var tag = String(el.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return true;
    if (el.isContentEditable) return true;
    return false;
  }

  function shouldClickAgeGate(state) {
    if (!state || !state.enabled || !state.gateVisible) return false;
    if ((state.attempts || 0) >= 2) return false;
    return true;
  }

  function shouldClickSkipAd(state) {
    if (!state || !state.enabled || !state.buttonVisible) return false;
    if (state.disabled) return false;
    if (state.countdownOnly) return false;
    if (state.alreadyClicked) return false;
    return true;
  }

  function shouldAdvance(state) {
    if (!state || !state.enabled || !state.ended || !state.hasNext) return false;
    if (state.isAd) return false;
    if (state.navigating) return false;
    if (Number.isFinite(state.duration) && state.duration > 0 && state.duration < 15) return false;
    return true;
  }

  function shouldSkipOp(state) {
    if (!state || !state.enabled || !state.videoReady || state.isAd) return false;
    var target = Number(state.skipSeconds);
    var now = Number(state.currentTime);
    var duration = Number(state.duration);
    if (!Number.isFinite(target) || target <= 0) return false;
    if (!Number.isFinite(now) || now < 0) return false;
    if (now >= target - 0.4) return false;
    if (Number.isFinite(duration) && duration > 0 && target >= duration - 1) return false;
    return true;
  }

  function keywordHits(text, keywords) {
    var raw = String(text || "");
    var lower = raw.toLowerCase();
    var list = keywords || [];
    for (var i = 0; i < list.length; i++) {
      var key = String(list[i] || "").trim();
      if (!key) continue;
      if (key.slice(0, 3).toLowerCase() === "re:") {
        try {
          if (new RegExp(key.slice(3), "i").test(raw)) return true;
        } catch (e) { /* 無效正規表達式略過，不讓整頁中斷 */ }
      } else if (lower.indexOf(key.toLowerCase()) >= 0) return true;
    }
    return false;
  }

  function danmakuHidden(info, settings) {
    var text = String((info && info.text) || "");
    var user = String((info && info.user) || "");
    if (!settings) return false;
    if (user && (settings.blockedUsers || []).indexOf(user) >= 0) return true;
    if (text && (settings.blockedTexts || []).indexOf(text) >= 0) return true;
    return keywordHits(text, settings.keywords || []);
  }

  function pickNextEpisode(episodes, currentSn) {
    var list = episodes || [];
    var sn = String(currentSn || "");
    var currentIndex = -1;
    var i;
    for (i = 0; i < list.length; i++) {
      if (String(list[i].sn) === sn && list[i].current) { currentIndex = i; break; }
    }
    if (currentIndex < 0) {
      for (i = 0; i < list.length; i++) {
        if (String(list[i].sn) === sn) { currentIndex = i; break; }
      }
    }
    if (currentIndex < 0 || currentIndex + 1 >= list.length) return null;
    var next = list[currentIndex + 1];
    if (!next || String(next.sn) === sn) return null;
    return next;
  }

  function parseClock(text) {
    var match = /(\d{1,2})\s*[:：]\s*(\d{2})(?:\s*[:：]\s*(\d{2}))?/.exec(String(text || ""));
    if (!match) return null;
    if (match[3] != null) return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
    return Number(match[1]) * 60 + Number(match[2]);
  }

  function itemTime(item) {
    if (!item) return null;
    if (Number.isFinite(Number(item.time)) && String(item.time).indexOf(":") < 0 && String(item.time).indexOf("：") < 0) {
      var n = Number(item.time);
      if (n >= 0 && n < 24 * 3600) return n;
    }
    return parseClock(item.time != null ? item.time : item.text);
  }

  function normalizeDanmu(payload) {
    var data = payload;
    if (typeof data === "string") {
      try { data = JSON.parse(data); } catch (e) { return []; }
    }
    var list = [];
    if (Array.isArray(data)) list = data;
    else if (data && typeof data === "object") {
      if (Array.isArray(data.danmu)) list = data.danmu;
      else if (Array.isArray(data.list)) list = data.list;
      else list = Object.keys(data).map(function (key) { return data[key]; });
    }
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!item) continue;
      if (typeof item === "string") item = { text: item };
      var text = item.text || item.msg || item.content || item.message || "";
      if (!text) continue;
      out.push({
        text: String(text),
        time: itemTime(item),
        user: String(item.userid || item.user || item.uid || item.sn || "")
      });
    }
    return out;
  }

  function parseFootprints(items) {
    var seen = {};
    var out = [];
    (items || []).forEach(function (item) {
      var text = String(item.text || "");
      var re = /(\d{1,2})\s*[:：]\s*(\d{2})(?:\s*[:：]\s*(\d{2}))?/g;
      var match;
      while ((match = re.exec(text))) {
        var seconds = match[3] != null
          ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
          : Number(match[1]) * 60 + Number(match[2]);
        if (!Number.isFinite(seconds) || seen[seconds]) continue;
        seen[seconds] = true;
        out.push({
          seconds: seconds,
          airborne: /空降|座標/.test(text),
          text: text.slice(0, 42)
        });
      }
    });
    out.sort(function (a, b) { return a.seconds - b.seconds; });
    return out;
  }

  function densityBuckets(times, duration, bucketSec) {
    var bucket = bucketSec > 0 ? bucketSec : 10;
    var span = Number(duration);
    if (!Number.isFinite(span) || span <= 0) span = bucket;
    var count = Math.max(1, Math.ceil(span / bucket));
    var buckets = new Array(count);
    for (var i = 0; i < count; i++) buckets[i] = 0;
    (times || []).forEach(function (time) {
      var t = Number(time);
      if (!Number.isFinite(t) || t < 0) return;
      var index = Math.min(count - 1, Math.floor(t / bucket));
      buckets[index] += 1;
    });
    return buckets;
  }

  function highDensityMask(buckets) {
    var list = buckets || [];
    if (!list.length) return [];
    var max = 0;
    var sum = 0;
    list.forEach(function (n) { sum += n; if (n > max) max = n; });
    var avg = sum / list.length;
    var threshold = Math.max(3, avg * 2, max * 0.6);
    return list.map(function (n) { return n >= threshold && n > 0; });
  }

  function normalizeTitle(title) {
    return String(title || "").toLowerCase().replace(/\s+/g, "").slice(0, 80);
  }

  function titlesMatch(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    var short = a.length <= b.length ? a : b;
    var long = a.length <= b.length ? b : a;
    return short.length >= 2 && long.indexOf(short) >= 0;
  }

  function scheduleUpdates(watchlist, found) {
    var next = (watchlist || []).map(function (item) {
      return {
        title: item.title,
        lastSn: item.lastSn || "",
        href: item.href || "",
        seen: Boolean(item.seen)
      };
    });
    var updates = [];
    (found || []).forEach(function (row) {
      var title = normalizeTitle(row.title);
      var hit = null;
      for (var i = 0; i < next.length; i++) {
        if (titlesMatch(normalizeTitle(next[i].title), title)) { hit = next[i]; break; }
      }
      if (!hit || !row.sn) return;
      var sn = String(row.sn);
      if (!hit.seen || !hit.lastSn) {
        hit.lastSn = sn;
        hit.href = row.href || hit.href;
        hit.seen = true;
        return;
      }
      if (hit.lastSn !== sn) {
        updates.push({ title: hit.title, sn: sn, href: row.href || hit.href, previousSn: hit.lastSn });
        hit.lastSn = sn;
        hit.href = row.href || hit.href;
      }
    });
    return { watchlist: next, updates: updates };
  }

  function formatTime(seconds) {
    var total = Math.max(0, Math.floor(Number(seconds) || 0));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    if (h > 0) return h + ":" + pad(m) + ":" + pad(s);
    return pad(m) + ":" + pad(s);
  }

  function sanitizeFilename(name) {
    return String(name || "aniplus").replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_").slice(0, 80) || "aniplus";
  }

  function snFromUrl(url) {
    var match = /[?&]sn=(\d+)/.exec(String(url || ""));
    return match ? match[1] : "";
  }

  function skipAdLooksCountdown(text) {
    var value = String(text || "").trim();
    if (!value) return false;
    if (/秒後|後可略|後可跳/.test(value)) return true;
    return /^\d+$/.test(value);
  }

  function nagText(text) {
    return /擋廣告|廣告攔截|廣告封鎖|AdBlock|adblock|請關閉.{0,8}廣告/.test(String(text || ""));
  }

  return {
    SCHEMA: SCHEMA,
    defaults: defaults,
    migrate: migrate,
    splitStorage: splitStorage,
    jsonSize: jsonSize,
    bindingsConflict: bindingsConflict,
    isTypingTarget: isTypingTarget,
    shouldClickAgeGate: shouldClickAgeGate,
    shouldClickSkipAd: shouldClickSkipAd,
    shouldAdvance: shouldAdvance,
    shouldSkipOp: shouldSkipOp,
    keywordHits: keywordHits,
    danmakuHidden: danmakuHidden,
    pickNextEpisode: pickNextEpisode,
    parseClock: parseClock,
    normalizeDanmu: normalizeDanmu,
    parseFootprints: parseFootprints,
    densityBuckets: densityBuckets,
    highDensityMask: highDensityMask,
    scheduleUpdates: scheduleUpdates,
    normalizeTitle: normalizeTitle,
    formatTime: formatTime,
    sanitizeFilename: sanitizeFilename,
    snFromUrl: snFromUrl,
    skipAdLooksCountdown: skipAdLooksCountdown,
    nagText: nagText
  };
});
