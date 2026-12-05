/* 小設定走 storage.sync，清單走 storage.local。同步失敗時整包退回 local。 */
(function (root) {
  var D = root.AniPlusDecisions;
  var LOCAL_KEYS = ["keywords", "jumpPoints", "watchlist", "blockedUsers", "blockedTexts", "opBySeries"];

  async function readArea(area) {
    try {
      if (!root.browser || !root.browser.storage || !root.browser.storage[area]) return {};
      return await root.browser.storage[area].get(null);
    } catch (e) {
      return {};
    }
  }

  async function load() {
    var sync = await readArea("sync");
    var local = await readArea("local");
    var merged = Object.assign({}, sync || {}, local || {});
    var settings = D.migrate(merged);
    var syncFailed = false;
    try {
      if (root.browser && root.browser.storage && root.browser.storage.sync) {
        await root.browser.storage.sync.get(null);
      }
    } catch (e) {
      syncFailed = true;
    }
    return { settings: settings, syncFailed: syncFailed || Boolean(local && local.syncFallback) };
  }

  async function save(settings) {
    var parts = D.splitStorage(settings);
    var syncOk = true;
    try {
      await root.browser.storage.sync.set(parts.sync);
      await root.browser.storage.sync.remove(LOCAL_KEYS.concat(["syncFallback"]));
    } catch (e) {
      syncOk = false;
    }
    var localPayload = Object.assign({}, parts.local);
    if (!syncOk) {
      localPayload = Object.assign({}, parts.sync, parts.local, { syncFallback: true });
    } else {
      try { await root.browser.storage.local.remove(["syncFallback"]); } catch (e) { /* 沒有這筆就略過 */ }
    }
    try {
      await root.browser.storage.local.set(localPayload);
    } catch (e) {
      return { ok: false, reason: "local", moved: parts.moved };
    }
    return { ok: syncOk, reason: syncOk ? "" : "sync", moved: parts.moved, syncBytes: parts.syncBytes };
  }

  async function sessionSet(values) {
    try {
      if (root.browser.storage.session) {
        await root.browser.storage.session.set(values);
        return true;
      }
    } catch (e) { /* 無痕視窗或舊版沒有 session */ }
    try {
      var mirror = {};
      mirror.sessionMirror = Object.assign({}, values);
      await root.browser.storage.local.set(mirror);
    } catch (e2) { /* 連 local 都不能寫時，呼叫端用記憶體 */ }
    return false;
  }

  async function sessionGet(key) {
    try {
      if (root.browser.storage.session) {
        var data = await root.browser.storage.session.get(key);
        if (data && Object.prototype.hasOwnProperty.call(data, key)) return data[key];
      }
    } catch (e) { /* 改讀鏡像 */ }
    try {
      var local = await root.browser.storage.local.get("sessionMirror");
      return local.sessionMirror ? local.sessionMirror[key] : undefined;
    } catch (e2) {
      return undefined;
    }
  }

  root.AniPlusStore = { load: load, save: save, sessionSet: sessionSet, sessionGet: sessionGet };
})(typeof globalThis !== "undefined" ? globalThis : this);
