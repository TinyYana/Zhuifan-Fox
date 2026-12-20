/* 事件頁。Firefox MV3 用 background.scripts，不是 service worker。 */

var HOSTS = ["https://ani.gamer.com.tw/*"];
var FB_HOSTS = ["https://www.facebook.com/plugins/feedback.php*"];
var CONTENT_FILES = [
  "src/lib/browser.js",
  "src/lib/decisions.js",
  "src/lib/store.js",
  "src/lib/qr.js",
  "src/lib/gif.js",
  "src/content/main.js"
];
var CONTENT_CSS = ["src/content/plus.css"];
var FB_FILES = ["src/lib/browser.js", "src/lib/decisions.js", "src/content/fb.js"];

function alive() {
  try { return Boolean(browser.runtime && browser.runtime.id); }
  catch (e) { return false; }
}

async function hasOrigins(origins) {
  try { return await browser.permissions.contains({ origins: origins }); }
  catch (e) { return false; }
}

async function registerMain() {
  if (!(await hasOrigins(HOSTS))) return false;
  var existing = [];
  try { existing = await browser.scripting.getRegisteredContentScripts(); }
  catch (e) { existing = []; }
  var ids = existing.map(function (item) { return item.id; });
  if (ids.indexOf("aniplus-main") < 0) {
    try {
      await browser.scripting.registerContentScripts([{
        id: "aniplus-main",
        matches: HOSTS,
        js: CONTENT_FILES,
        css: CONTENT_CSS,
        runAt: "document_idle",
        persistAcrossSessions: true
      }]);
    } catch (e) {
      try {
        await browser.scripting.registerContentScripts([{
          id: "aniplus-main",
          matches: HOSTS,
          js: CONTENT_FILES,
          css: CONTENT_CSS,
          runAt: "document_idle"
        }]);
      } catch (e2) { /* 已註冊或權限剛被收回 */ }
    }
  }
  return true;
}

async function registerFb() {
  if (!(await hasOrigins(FB_HOSTS))) return false;
  var existing = [];
  try { existing = await browser.scripting.getRegisteredContentScripts(); }
  catch (e) { existing = []; }
  if (existing.some(function (item) { return item.id === "aniplus-fb"; })) return true;
  try {
    await browser.scripting.registerContentScripts([{
      id: "aniplus-fb",
      matches: FB_HOSTS,
      js: FB_FILES,
      css: ["src/content/fb.css"],
      runAt: "document_idle",
      persistAcrossSessions: true
    }]);
  } catch (e) { /* 權限不足時略過 */ }
  return true;
}

async function unregister(id) {
  try { await browser.scripting.unregisterContentScripts({ ids: [id] }); }
  catch (e) { /* 本來就沒有 */ }
}

async function injectOpenTabs() {
  if (!(await hasOrigins(HOSTS))) return;
  var tabs = [];
  try { tabs = await browser.tabs.query({ url: HOSTS }); }
  catch (e) { return; }
  for (var i = 0; i < tabs.length; i++) {
    try {
      await browser.scripting.insertCSS({ target: { tabId: tabs[i].id }, files: CONTENT_CSS });
      await browser.scripting.executeScript({ target: { tabId: tabs[i].id }, files: CONTENT_FILES });
    } catch (e) { /* 分頁可能是 about: 或已關閉 */ }
  }
}

async function ensureRegistered() {
  await registerMain();
  await registerFb();
}

function idb() {
  return new Promise(function (resolve, reject) {
    var req = indexedDB.open("aniplus", 1);
    req.onupgradeneeded = function () {
      var db = req.result;
      if (!db.objectStoreNames.contains("shots")) db.createObjectStore("shots", { keyPath: "id" });
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error); };
  });
}

/* 截圖暫存區上限。超過時移除最舊的幾張，並把張數回報給播放頁提示。 */
var SHOT_LIMIT = 300;

async function rememberShot(shot) {
  var db = await idb();
  await new Promise(function (resolve, reject) {
    var tx = db.transaction("shots", "readwrite");
    tx.objectStore("shots").put(shot);
    tx.oncomplete = function () { resolve(); };
    tx.onerror = function () { reject(tx.error); };
    tx.onabort = function () { reject(tx.error || new Error("aborted")); };
  });
  /* 只數張數、只讀 key，不把整個暫存區的圖片讀進記憶體。id 以 Date.now() 開頭，key 順序就是新舊順序。 */
  return new Promise(function (resolve, reject) {
    var tx = db.transaction("shots", "readwrite");
    var store = tx.objectStore("shots");
    var result = { count: 0, trimmed: 0 };
    var countReq = store.count();
    countReq.onsuccess = function () {
      var total = countReq.result || 0;
      var extra = Math.max(0, total - SHOT_LIMIT);
      result.count = total - extra;
      result.trimmed = extra;
      if (!extra) return;
      var cursorReq = store.openKeyCursor();
      cursorReq.onsuccess = function () {
        var cursor = cursorReq.result;
        if (!cursor || extra <= 0) return;
        store.delete(cursor.primaryKey);
        extra -= 1;
        cursor.continue();
      };
    };
    tx.oncomplete = function () { resolve(result); };
    tx.onerror = function () { reject(tx.error); };
    tx.onabort = function () { reject(tx.error || new Error("aborted")); };
  });
}

function listShots(sn) {
  return idb().then(function (db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction("shots", "readonly");
      var store = tx.objectStore("shots");
      if (!sn) {
        var req = store.getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { reject(req.error); };
        return;
      }
      /* 只要某一集時用游標一筆筆看，不把全部作品的截圖一次載進記憶體。 */
      var found = [];
      var cursor = store.openCursor();
      cursor.onsuccess = function () {
        var at = cursor.result;
        if (!at) { resolve(found); return; }
        if (String(at.value && at.value.sn || "") === sn) found.push(at.value);
        at.continue();
      };
      cursor.onerror = function () { reject(cursor.error); };
      tx.onabort = function () { reject(tx.error || new Error("aborted")); };
    });
  });
}

async function deleteShots(ids) {
  var list = (Array.isArray(ids) ? ids : []).filter(function (id) { return typeof id === "string" && id; }).slice(0, 1000);
  if (!list.length) return 0;
  var db = await idb();
  await new Promise(function (resolve, reject) {
    var tx = db.transaction("shots", "readwrite");
    var store = tx.objectStore("shots");
    list.forEach(function (id) { store.delete(id); });
    tx.oncomplete = function () { resolve(); };
    tx.onerror = function () { reject(tx.error); };
    tx.onabort = function () { reject(tx.error || new Error("aborted")); };
  });
  return list.length;
}

async function clearShots() {
  var db = await idb();
  await new Promise(function (resolve, reject) {
    var tx = db.transaction("shots", "readwrite");
    tx.objectStore("shots").clear();
    tx.oncomplete = function () { resolve(); };
    tx.onerror = function () { reject(tx.error); };
  });
}

async function notify(title, message, url) {
  var id = "aniplus-" + Date.now();
  if (url) {
    var bag = {};
    try {
      var current = await browser.storage.local.get("notifyUrls");
      bag = current.notifyUrls || {};
    } catch (e) { bag = {}; }
    bag[id] = url;
    var keys = Object.keys(bag);
    if (keys.length > 30) delete bag[keys[0]];
    try { await browser.storage.local.set({ notifyUrls: bag }); } catch (e2) { /* 無痕可能拒絕 */ }
  }
  try {
    await browser.notifications.create(id, {
      type: "basic",
      iconUrl: browser.runtime.getURL("src/icons/128.png"),
      title: title,
      message: message
    });
  } catch (e) { /* Android 或部分無痕視窗沒有通知 */ }
}

async function loadSettings() {
  var sync = {};
  var local = {};
  try { sync = await browser.storage.sync.get(null); } catch (e) { sync = {}; }
  try { local = await browser.storage.local.get(null); } catch (e) { local = {}; }
  return AniPlusDecisions.migrate(Object.assign({}, sync, local));
}

function parseScheduleHtml(html) {
  var found = [];
  var seen = {};
  var doc;
  try { doc = new DOMParser().parseFromString(html, "text/html"); }
  catch (e) { return found; }
  var links = doc.querySelectorAll("a[href*='sn=']");
  for (var i = 0; i < links.length; i++) {
    var href = links[i].getAttribute("href") || "";
    var sn = AniPlusDecisions.snFromUrl(href);
    if (!sn || seen[sn]) continue;
    var title = (links[i].getAttribute("title") || links[i].textContent || "").replace(/\s+/g, " ").trim();
    if (!title || title.length < 1) continue;
    seen[sn] = true;
    var absolute = href;
    try { absolute = new URL(href, "https://ani.gamer.com.tw/").href; } catch (e2) { absolute = href; }
    found.push({ title: title.slice(0, 80), sn: sn, href: absolute });
  }
  return found;
}

async function checkSeason(manual) {
  var settings = await loadSettings();
  if (!settings.seasonNotify && !manual) return { ok: false, reason: "off" };
  if (!(await hasOrigins(HOSTS))) return { ok: false, reason: "permission" };
  var pages = ["https://ani.gamer.com.tw/", "https://ani.gamer.com.tw/animeList.php"];
  var found = [];
  var errors = 0;
  for (var i = 0; i < pages.length; i++) {
    try {
      var response = await fetch(pages[i], { credentials: "include", cache: "no-store" });
      if (!response.ok) { errors += 1; continue; }
      var html = await response.text();
      found = found.concat(parseScheduleHtml(html));
    } catch (e) { errors += 1; }
  }
  if (!found.length) {
    var reason = errors ? "動畫瘋頁面目前讀不到（可能被驗證頁擋住或尚未允許權限）。" : "週期表裡沒有解析到集數連結。";
    await AniPlusStore.sessionSet({ seasonStatus: reason, seasonCheckedAt: Date.now() });
    if (manual) await notify("本季訂閱通知", reason);
    return { ok: false, reason: reason };
  }
  var result = AniPlusDecisions.scheduleUpdates(settings.watchlist, found);
  settings.watchlist = result.watchlist;
  await AniPlusStore.save(settings);
  for (var u = 0; u < result.updates.length; u++) {
    var item = result.updates[u];
    await notify("本季訂閱：" + item.title, "最新集數編號 " + item.sn, item.href || ("https://ani.gamer.com.tw/animeVideo.php?sn=" + item.sn));
  }
  var status = result.updates.length
    ? ("找到 " + result.updates.length + " 部有新集數。")
    : ("已核對 " + settings.watchlist.length + " 部訂閱，沒有新集數。");
  await AniPlusStore.sessionSet({ seasonStatus: status, seasonCheckedAt: Date.now() });
  if (manual && !result.updates.length) await notify("本季訂閱通知", status);
  return { ok: true, updates: result.updates.length, status: status };
}

async function syncAlarm(settings) {
  try {
    if (settings && settings.seasonNotify) {
      await browser.alarms.create("aniplus-season", { periodInMinutes: 30, delayInMinutes: 1 });
    } else {
      await browser.alarms.clear("aniplus-season");
    }
  } catch (e) { /* alarms 在極少數環境不可用 */ }
}

async function syncSearchMenu(settings) {
  try { await browser.contextMenus.remove("aniplus-search"); } catch (e) { /* 尚未建立 */ }
  if (!settings || !settings.searchSelection || !settings.enabled) return;
  try {
    var created = browser.contextMenus.create({
      id: "aniplus-search",
      title: "動畫瘋搜尋「%s」",
      contexts: ["selection"],
      documentUrlPatterns: ["https://ani.gamer.com.tw/*"]
    });
    if (created && typeof created.catch === "function") created.catch(function () {});
  } catch (e) { /* 重複建立時忽略 */ }
}

async function refreshChromeState() {
  var settings = await loadSettings();
  await syncAlarm(settings);
  await syncSearchMenu(settings);
  await ensureRegistered();
}

/* 檔名已由 shotFilename 整理過，這裡只擋掉空段、. 與 ..、控制字元，不截斷也不動副檔名。 */
function downloadPath(filename) {
  var parts = String(filename || "shot.jpg").split(/[\\/]+/).map(function (part) {
    return part.replace(/[\u0000-\u001f\u007f:*?"<>|]+/g, "_").trim();
  }).filter(function (part) { return part && part !== "." && part !== ".."; });
  if (parts[0] !== "zhuifan-fox") parts.unshift("zhuifan-fox");
  return parts.join("/");
}

async function openShots(sn) {
  var base = browser.runtime.getURL("src/shots/shots.html");
  var url = base + (sn ? "?sn=" + encodeURIComponent(sn) : "");
  try {
    var tabs = (await browser.tabs.query({})).filter(function (tab) { return String(tab.url || "").indexOf(base) === 0; });
    if (tabs[0]) {
      await browser.tabs.update(tabs[0].id, { active: true, url: url });
      try { await browser.windows.update(tabs[0].windowId, { focused: true }); } catch (e) { /* Android 沒有視窗 */ }
      return { ok: true };
    }
  } catch (e) { /* 查不到就開新分頁 */ }
  await browser.tabs.create({ url: url });
  return { ok: true };
}

async function downloadFile(filename, dataUrl) {
  try {
    var id = await browser.downloads.download({
      url: dataUrl,
      filename: downloadPath(filename),
      saveAs: false,
      conflictAction: "uniquify"
    });
    return { ok: true, id: id };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

/* 內容腳本用 port 偵測真正的擴充功能重新載入；事件頁卸載造成的斷線由內容腳本重連。 */
browser.runtime.onConnect.addListener(function () {});

browser.runtime.onInstalled.addListener(function () { refreshChromeState(); });
browser.runtime.onStartup.addListener(function () { refreshChromeState(); });

browser.permissions.onAdded.addListener(function () {
  ensureRegistered().then(injectOpenTabs);
});
browser.permissions.onRemoved.addListener(function (removed) {
  var origins = (removed && removed.origins) || [];
  if (origins.some(function (item) { return item.indexOf("ani.gamer.com.tw") >= 0; })) unregister("aniplus-main");
  if (origins.some(function (item) { return item.indexOf("facebook.com") >= 0; })) unregister("aniplus-fb");
});

browser.storage.onChanged.addListener(function (changes, area) {
  if (area !== "sync" && area !== "local") return;
  if (changes.seasonNotify || changes.searchSelection || changes.enabled || changes.watchlist) refreshChromeState();
});

browser.alarms.onAlarm.addListener(function (alarm) {
  if (alarm && alarm.name === "aniplus-season") checkSeason(false);
});

browser.notifications.onClicked.addListener(async function (id) {
  try {
    var data = await browser.storage.local.get("notifyUrls");
    var url = data.notifyUrls && data.notifyUrls[id];
    if (url) await browser.tabs.create({ url: url });
  } catch (e) { /* 分頁開不起來就停 */ }
});

browser.contextMenus.onClicked.addListener(function (info) {
  if (info.menuItemId !== "aniplus-search") return;
  var word = (info.selectionText || "").trim();
  if (!word) return;
  browser.tabs.create({ url: "https://ani.gamer.com.tw/search.php?keyword=" + encodeURIComponent(word) });
});

browser.commands.onCommand.addListener(async function (command) {
  var tabs = [];
  if (command === "open-shots") {
    /* 在播放頁就開關頁內暫存區；其他分頁才開完整暫存區。 */
    var sn = "";
    try {
      tabs = await browser.tabs.query({ active: true, currentWindow: true });
      var url = tabs[0] && tabs[0].url ? String(tabs[0].url) : "";
      sn = url ? AniPlusDecisions.snFromUrl(url) : "";
      if (/^https:\/\/ani\.gamer\.com\.tw\/animeVideo\.php/.test(url)) {
        await browser.tabs.sendMessage(tabs[0].id, { type: "command", command: command });
        return;
      }
    } catch (e) { /* 播放頁還沒套用功能，退回開完整暫存區 */ }
    try { await openShots(sn); } catch (e) { /* 略過 */ }
    return;
  }
  try { tabs = await browser.tabs.query({ active: true, currentWindow: true }); }
  catch (e) { return; }
  if (!tabs[0]) return;
  try {
    await browser.tabs.sendMessage(tabs[0].id, { type: "command", command: command });
  } catch (e) {
    await notify("追番狐", "目前分頁尚未套用功能。請允許 ani.gamer.com.tw 權限，或重新整理播放頁。");
  }
});

browser.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  var type = message && message.type;
  if (type === "download") {
    downloadFile(message.filename || "shot.png", message.dataUrl).then(sendResponse);
    return true;
  }
  if (type === "save-shot") {
    rememberShot(message.shot).then(function (info) {
      sendResponse({ ok: true, count: info.count, trimmed: info.trimmed });
    }).catch(function (e) {
      sendResponse({ ok: false, error: String(e && e.message || e) });
    });
    return true;
  }
  if (type === "open-shots") {
    openShots(message.sn).then(sendResponse).catch(function () { sendResponse({ ok: false }); });
    return true;
  }
  if (type === "list-shots") {
    /* 頁內暫存區只要目前這一集。 */
    listShots(message.sn ? String(message.sn) : "").then(function (shots) {
      shots.sort(function (a, b) { return a.created - b.created; });
      sendResponse({ ok: true, shots: shots });
    }).catch(function (e) { sendResponse({ ok: false, error: String(e && e.message || e), shots: [] }); });
    return true;
  }
  if (type === "delete-shots") {
    deleteShots(message.ids).then(function (count) { sendResponse({ ok: true, count: count }); })
      .catch(function (e) { sendResponse({ ok: false, error: String(e && e.message || e) }); });
    return true;
  }
  if (type === "clear-shots") {
    clearShots().then(function () { sendResponse({ ok: true }); }).catch(function () { sendResponse({ ok: false }); });
    return true;
  }
  if (type === "notify") {
    notify(message.title || "追番狐", message.message || "", message.url).then(function () { sendResponse({ ok: true }); });
    return true;
  }
  if (type === "proxy-danmu") {
    fetch("https://ani.gamer.com.tw/ajax/danmuGet.php", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: "sn=" + encodeURIComponent(message.sn || "")
    }).then(function (response) { return response.text(); }).then(function (text) {
      sendResponse({ ok: true, text: text });
    }).catch(function (e) {
      sendResponse({ ok: false, error: String(e && e.message || e) });
    });
    return true;
  }
  if (type === "season-check") {
    checkSeason(true).then(sendResponse);
    return true;
  }
  if (type === "season-status") {
    AniPlusStore.sessionGet("seasonStatus").then(function (status) {
      AniPlusStore.sessionGet("seasonCheckedAt").then(function (at) {
        sendResponse({ status: status || "", checkedAt: at || 0 });
      });
    });
    return true;
  }
  if (type === "permission-state") {
    Promise.all([hasOrigins(HOSTS), hasOrigins(FB_HOSTS)]).then(function (pair) {
      sendResponse({ ani: pair[0], facebook: pair[1] });
    });
    return true;
  }
  if (type === "inject-active") {
    (async function () {
      var tabs = await browser.tabs.query({ active: true, currentWindow: true });
      var tab = tabs[0];
      if (!tab || !/^https:\/\/ani\.gamer\.com\.tw\//.test(tab.url || "")) {
        sendResponse({ ok: false, reason: "not-ani" });
        return;
      }
      try {
        await browser.scripting.insertCSS({ target: { tabId: tab.id }, files: CONTENT_CSS });
        await browser.scripting.executeScript({ target: { tabId: tab.id }, files: CONTENT_FILES });
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, reason: String(e && e.message || e) });
      }
    })();
    return true;
  }
  return false;
});

refreshChromeState();
