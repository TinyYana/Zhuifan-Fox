/* 純邏輯：預設值、遷移、過濾、下一集、片頭、彈幕密度、儲存配額。不碰 DOM 與 browser。 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.AniPlusDecisions = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  var SCHEMA = 3;

  /* 頁面內快捷鍵。順序也是衝突時的優先序：前面的保留，後面的清空。 */
  var KEY_FIELDS = [
    { key: "keyScreenshot", label: "截圖", fallback: "KeyS" },
    { key: "keyCover", label: "封面", fallback: "Shift+KeyS" },
    { key: "keyShots", label: "開啟截圖暫存區", fallback: "KeyG" },
    { key: "keyRecord", label: "錄影開始／停止", fallback: "KeyR" },
    { key: "keyPip", label: "子母畫面", fallback: "KeyP" },
    { key: "keyDanmaku", label: "彈幕開關", fallback: "KeyD" },
    { key: "keySkipOp", label: "跳過片頭", fallback: "KeyO" },
    { key: "keyNext", label: "下一集", fallback: "KeyN" }
  ];
  var MODIFIERS = ["Ctrl", "Alt", "Shift", "Meta"];

  function defaults() {
    var out = {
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
      pipDanmaku: true
    };
    KEY_FIELDS.forEach(function (field) { out[field.key] = field.fallback; });
    return out;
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
    migrateBindings(base, src, previousSchema);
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
    var x = normalizeBinding(a);
    var y = normalizeBinding(b);
    return Boolean(x) && x === y;
  }

  /* 綁定寫成 "Shift+KeyS"：修飾鍵固定順序，後面接 event.code。不認得就回空字串。 */
  function normalizeBinding(value) {
    var parts = String(value == null ? "" : value).split("+").map(function (part) { return part.trim(); }).filter(Boolean);
    if (!parts.length) return "";
    var code = parts.pop();
    if (/^key[a-z]$/i.test(code)) code = "Key" + code.slice(3).toUpperCase();
    if (/^[a-z]$/i.test(code)) code = "Key" + code.toUpperCase();
    if (/^\d$/.test(code)) code = "Digit" + code;
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(code)) return "";
    if (/^(Shift|Control|Alt|Meta|OS)(Left|Right)?$/.test(code)) return "";
    var mods = {};
    for (var i = 0; i < parts.length; i++) {
      var name = parts[i].toLowerCase();
      if (name === "control") name = "ctrl";
      if (name === "cmd" || name === "command" || name === "os") name = "meta";
      var match = MODIFIERS.filter(function (m) { return m.toLowerCase() === name; })[0];
      if (!match) return "";
      mods[match] = true;
    }
    return MODIFIERS.filter(function (m) { return mods[m]; }).concat([code]).join("+");
  }

  function bindingFromEvent(event) {
    if (!event) return "";
    var code = String(event.code || "");
    if (!code) return "";
    var parts = [];
    if (event.ctrlKey) parts.push("Ctrl");
    if (event.altKey) parts.push("Alt");
    if (event.shiftKey) parts.push("Shift");
    if (event.metaKey) parts.push("Meta");
    return normalizeBinding(parts.concat([code]).join("+"));
  }

  /* 給人看的寫法：KeyS → S，Shift+KeyS → Shift+S，Digit1 → 1。 */
  function bindingLabel(value) {
    var binding = normalizeBinding(value);
    if (!binding) return "";
    return binding.split("+").map(function (part) {
      if (/^Key[A-Z]$/.test(part)) return part.slice(3);
      if (/^Digit\d$/.test(part)) return part.slice(5);
      if (/^Numpad\d$/.test(part)) return "數字鍵盤 " + part.slice(6);
      return part;
    }).join("+");
  }

  function migrateBindings(base, src, previousSchema) {
    var taken = {};
    /* 先保留使用者自己設過的鍵（第 3 版以前的空白代表「沒設」，不是「刻意清空」）。 */
    KEY_FIELDS.forEach(function (field) {
      var given = Object.prototype.hasOwnProperty.call(src, field.key) ? normalizeBinding(src[field.key]) : null;
      if (given) {
        if (taken[given]) given = "";
        else taken[given] = true;
      }
      base[field.key] = given;
    });
    KEY_FIELDS.forEach(function (field) {
      if (base[field.key]) return;
      var explicitBlank = base[field.key] === "" && previousSchema >= 3 && Object.prototype.hasOwnProperty.call(src, field.key) && !String(src[field.key] || "").trim();
      if (explicitBlank || taken[field.fallback]) {
        base[field.key] = "";
        return;
      }
      base[field.key] = field.fallback;
      taken[field.fallback] = true;
    });
  }

  function isTypingTarget(el) {
    if (!el) return false;
    var tag = String(el.tagName || "").toLowerCase();
    if (tag === "input") {
      /* 勾選框、按鈕不會打字；點完暫存區的勾選框，快捷鍵要照常能用。 */
      var type = String(el.type || el.getAttribute && el.getAttribute("type") || "text").toLowerCase();
      return !/^(checkbox|radio|button|submit|reset|image)$/.test(type);
    }
    if (tag === "textarea" || tag === "select") return true;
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
    var clean = String(name || "")
      .replace(/[\u0000-\u001f\u007f]+/g, "")
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, "_")
      .slice(0, 80)
      .replace(/^[._]+|[._]+$/g, "");
    return clean || "aniplus";
  }

  function pad(n, width) {
    var text = String(Math.max(0, Math.floor(n)));
    while (text.length < width) text = "0" + text;
    return text;
  }

  /* 播放位置：固定寬度 HH-MM-SS.mmm，名稱照字母排序就等於照播放時間排序。 */
  function playStamp(seconds) {
    var ms = Math.max(0, Math.round((Number(seconds) || 0) * 1000));
    var h = Math.floor(ms / 3600000);
    var m = Math.floor((ms % 3600000) / 60000);
    var s = Math.floor((ms % 60000) / 1000);
    return pad(h, 2) + "-" + pad(m, 2) + "-" + pad(s, 2) + "." + pad(ms % 1000, 3);
  }

  /* 截圖當下的本地時間：YYYYMMDD-HHMMSS-mmm。 */
  function captureStamp(epochMs) {
    var d = new Date(Number(epochMs) || 0);
    return pad(d.getFullYear(), 4) + pad(d.getMonth() + 1, 2) + pad(d.getDate(), 2) + "-" +
      pad(d.getHours(), 2) + pad(d.getMinutes(), 2) + pad(d.getSeconds(), 2) + "-" + pad(d.getMilliseconds(), 3);
  }

  /* 下載路徑：zhuifan-fox/<作品>_<sn>/<作品>_P<播放位置>_C<截圖時間>[_kind].<ext>
     同一集放同一個資料夾，依檔名排序就是播放順序；截圖時間也在檔名裡。 */
  function shotFilename(shot, ext) {
    var item = shot || {};
    /* 作品名最多 40 個字，免得檔名超過檔案系統 255 位元組，或把時間戳記擠掉。 */
    var title = sanitizeFilename(Array.from(String(item.title || "未命名作品")).slice(0, 40).join(""));
    var sn = String(item.sn || "").replace(/\D+/g, "");
    var folder = title + (sn ? "_" + sn : "");
    var kind = item.kind && item.kind !== "shot" ? "_" + sanitizeFilename(item.kind) : "";
    var name = title + "_P" + playStamp(item.time) + "_C" + captureStamp(item.created) + kind + "." + (ext || "jpg");
    return { folder: folder, name: name, path: "zhuifan-fox/" + folder + "/" + name };
  }

  /* 暫存區排序。play：同一集（依 sn）內照播放位置；capture：照截圖時間。 */
  function sortShots(list, mode) {
    var items = Array.isArray(list) ? list.slice() : [];
    function num(v, fallback) { var n = Number(v); return Number.isFinite(n) ? n : fallback; }
    items.sort(function (a, b) {
      if (mode === "capture") return num(a.created, 0) - num(b.created, 0);
      /* 沒有 sn 的排在最後（Number("") 是 0，要先擋掉）。 */
      var snA = a.sn == null || a.sn === "" ? Infinity : num(a.sn, Infinity);
      var snB = b.sn == null || b.sn === "" ? Infinity : num(b.sn, Infinity);
      if (snA !== snB) return snA < snB ? -1 : 1;
      var tA = String(a.title || "");
      var tB = String(b.title || "");
      if (snA === Infinity && tA !== tB) return tA < tB ? -1 : 1;
      var diff = num(a.time, 0) - num(b.time, 0);
      if (diff) return diff;
      return num(a.created, 0) - num(b.created, 0);
    });
    return items;
  }

  /* 截圖只取影片畫面：照影片原始比例，不放大，超過上限就等比縮小。 */
  function frameSize(videoWidth, videoHeight, maxWidth, maxHeight) {
    var w = Number(videoWidth) || 0;
    var h = Number(videoHeight) || 0;
    if (w <= 0 || h <= 0) return { width: 0, height: 0 };
    var scale = Math.min(1, (Number(maxWidth) || w) / w, (Number(maxHeight) || h) / h);
    return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
  }

  /* 分級自動同意只在 Firefox 允許有聲播放時才代按。否則網站的 play() 會被擋，
     舊版會改成靜音播放，這就是「一開始靜音」的來源。 */
  function ageGateAction(state) {
    if (!shouldClickAgeGate(state)) return "none";
    if (state.audibleAllowed) return "click";
    return "wait-gesture";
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
    KEY_FIELDS: KEY_FIELDS,
    bindingsConflict: bindingsConflict,
    normalizeBinding: normalizeBinding,
    bindingFromEvent: bindingFromEvent,
    bindingLabel: bindingLabel,
    ageGateAction: ageGateAction,
    playStamp: playStamp,
    captureStamp: captureStamp,
    shotFilename: shotFilename,
    sortShots: sortShots,
    frameSize: frameSize,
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
