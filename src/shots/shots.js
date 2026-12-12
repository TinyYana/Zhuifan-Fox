/* 截圖暫存區：播放頁的截圖先存在這裡（擴充功能的 IndexedDB），要哪幾張再下載。 */
var D = globalThis.AniPlusDecisions;
var Store = globalThis.AniPlusStore;

var state = {
  shots: [],
  order: [],
  selected: new Set(),
  sort: "play",
  scope: "all",
  sn: new URLSearchParams(location.search).get("sn") || ""
};

function $(id) { return document.getElementById(id); }

function el(tag, className, text) {
  var node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function idb() {
  return new Promise(function (resolve, reject) {
    var req = indexedDB.open("aniplus", 1);
    req.onupgradeneeded = function () {
      if (!req.result.objectStoreNames.contains("shots")) req.result.createObjectStore("shots", { keyPath: "id" });
    };
    req.onsuccess = function () { resolve(req.result); };
    req.onerror = function () { reject(req.error); };
  });
}

async function readAll() {
  var db = await idb();
  return new Promise(function (resolve, reject) {
    var req = db.transaction("shots", "readonly").objectStore("shots").getAll();
    req.onsuccess = function () { resolve(req.result || []); };
    req.onerror = function () { reject(req.error); };
  });
}

async function removeMany(ids) {
  var db = await idb();
  return new Promise(function (resolve, reject) {
    var tx = db.transaction("shots", "readwrite");
    ids.forEach(function (id) { tx.objectStore("shots").delete(id); });
    tx.oncomplete = function () { resolve(); };
    tx.onerror = function () { reject(tx.error); };
    tx.onabort = function () { reject(tx.error || new Error("aborted")); };
  });
}

function say(text) { $("status").textContent = text || ""; }

function extOf(shot) {
  return /^data:image\/png/.test(shot.dataUrl || "") ? "png" : "jpg";
}

function takenText(epoch) {
  var d = new Date(Number(epoch) || 0);
  function p(n) { return (n < 10 ? "0" : "") + n; }
  return (d.getMonth() + 1) + "/" + d.getDate() + " " + p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds());
}

function visibleShots() {
  var list = state.shots;
  if (state.scope === "episode" && state.sn) list = list.filter(function (shot) { return String(shot.sn || "") === state.sn; });
  return D.sortShots(list, state.sort);
}

function groupsOf(list) {
  if (state.sort === "capture") return [{ key: "all", title: "全部截圖", sn: "", items: list }];
  var groups = [];
  var byKey = {};
  list.forEach(function (shot) {
    var key = shot.sn ? "sn:" + shot.sn : "t:" + (shot.title || "");
    if (!byKey[key]) {
      byKey[key] = { key: key, title: shot.title || "未命名作品", sn: shot.sn || "", items: [] };
      groups.push(byKey[key]);
    }
    byKey[key].items.push(shot);
  });
  return groups;
}

function syncButtons() {
  var count = state.selected.size;
  $("download-selected").disabled = !count;
  $("delete-selected").disabled = !count;
  $("download-selected").textContent = count ? "下載選取（" + count + "）" : "下載選取";
  $("delete-selected").textContent = count ? "刪除選取（" + count + "）" : "刪除選取";
  $("select-all").textContent = count && count === state.order.length ? "取消全選" : "全選";
  $("download-all").disabled = !state.order.length;
}

function card(shot, index) {
  var fig = el("figure", "card" + (state.selected.has(shot.id) ? " is-selected" : ""));
  var pick = document.createElement("input");
  pick.type = "checkbox";
  pick.className = "pick";
  pick.checked = state.selected.has(shot.id);
  pick.setAttribute("aria-label", "選取 " + D.formatTime(shot.time) + " 的截圖");
  pick.addEventListener("change", function () {
    if (pick.checked) state.selected.add(shot.id);
    else state.selected.delete(shot.id);
    fig.classList.toggle("is-selected", pick.checked);
    syncButtons();
  });
  var img = document.createElement("img");
  img.src = shot.dataUrl;
  img.loading = "lazy";
  img.alt = (shot.title || "截圖") + " " + D.formatTime(shot.time);
  img.addEventListener("click", function () { openViewer(index); });
  var cap = el("figcaption");
  var left = el("span");
  left.appendChild(el("span", "play", D.formatTime(shot.time)));
  if (shot.kind === "cover") left.appendChild(el("span", "kind", " 封面"));
  cap.appendChild(left);
  cap.appendChild(el("span", "taken", "截於 " + takenText(shot.created)));
  fig.appendChild(img);
  fig.appendChild(pick);
  fig.appendChild(cap);
  return fig;
}

function render() {
  var list = visibleShots();
  state.order = list;
  var ids = new Set(list.map(function (shot) { return shot.id; }));
  state.selected.forEach(function (id) { if (!ids.has(id)) state.selected.delete(id); });
  var main = $("groups");
  main.textContent = "";
  var total = state.shots.length;
  $("summary").textContent = total
    ? "共 " + total + " 張" + (list.length !== total ? "，目前顯示 " + list.length + " 張" : "") + "。下載的檔名依播放時間排序，也帶截圖時間。"
    : "還沒有截圖。";
  if (!list.length) {
    main.appendChild(el("p", "empty", total ? "這一集還沒有截圖。把範圍改成「全部作品」就能看到其他集。" : "在動畫瘋播放頁按截圖鍵（預設 S）或控制列的截圖按鈕，截圖會先存在這裡，不會直接下載。"));
    syncButtons();
    return;
  }
  var index = 0;
  var groups = groupsOf(list);
  /* 檢視器的前後張要跟畫面上的順序一致，所以照分組後的順序重排。 */
  state.order = groups.reduce(function (acc, group) { return acc.concat(group.items); }, []);
  groups.forEach(function (group) {
    var section = el("section", "group");
    var head = el("div", "group-head");
    head.appendChild(el("h2", null, group.title));
    head.appendChild(el("p", "muted", group.items.length + " 張"));
    if (group.sn) head.appendChild(el("p", "muted", "sn " + group.sn));
    if (groups.length > 1) {
      var dl = el("button", null, "下載這一組");
      dl.type = "button";
      dl.addEventListener("click", function () { download(group.items); });
      head.appendChild(dl);
    }
    section.appendChild(head);
    var grid = el("div", "grid");
    group.items.forEach(function (shot) {
      grid.appendChild(card(shot, index));
      index += 1;
    });
    section.appendChild(grid);
    main.appendChild(section);
  });
  syncButtons();
}

async function download(list) {
  if (!list.length) return;
  var done = 0;
  var failed = 0;
  for (var i = 0; i < list.length; i++) {
    var shot = list[i];
    say("下載中 " + (i + 1) + "／" + list.length + "…");
    try {
      var blob = await (await fetch(shot.dataUrl)).blob();
      var url = URL.createObjectURL(blob);
      await browser.downloads.download({
        url: url,
        filename: D.shotFilename(shot, extOf(shot)).path,
        conflictAction: "uniquify",
        saveAs: false
      });
      setTimeout(function (u) { URL.revokeObjectURL(u); }, 60000, url);
      done += 1;
    } catch (e) {
      failed += 1;
    }
  }
  say("已下載 " + done + " 張到下載資料夾裡的 zhuifan-fox 資料夾" + (failed ? "，" + failed + " 張失敗" : "") + "。暫存區裡的截圖仍保留。");
}

async function removeSelected() {
  var ids = Array.from(state.selected);
  if (!ids.length) return;
  if (!confirm("要從暫存區刪除 " + ids.length + " 張截圖嗎？沒下載過的會一起消失，不能復原。")) return;
  try {
    await removeMany(ids);
    state.selected.clear();
    await reload();
    say("已刪除 " + ids.length + " 張");
  } catch (e) {
    say("刪除失敗，請重新整理這頁再試");
  }
}

var viewerIndex = -1;

function openViewer(index) {
  var shot = state.order[index];
  if (!shot) return;
  viewerIndex = index;
  $("viewer-img").src = shot.dataUrl;
  $("viewer-img").alt = (shot.title || "截圖") + " " + D.formatTime(shot.time);
  $("viewer-cap").textContent = [
    shot.title || "",
    "播放 " + D.formatTime(shot.time) + "，截於 " + takenText(shot.created) + (shot.width ? "，" + shot.width + "×" + shot.height : ""),
    D.shotFilename(shot, extOf(shot)).name
  ].filter(Boolean).join("\n");
  $("viewer-prev").disabled = index <= 0;
  $("viewer-next").disabled = index >= state.order.length - 1;
  var dialog = $("viewer");
  if (!dialog.open) dialog.showModal();
}

async function reload() {
  try { state.shots = await readAll(); }
  catch (e) {
    state.shots = [];
    say("讀不到暫存區");
  }
  render();
}

async function boot() {
  try {
    var loaded = await Store.load();
    var mode = loaded.settings.darkMode;
    var dark = mode === "on" || (mode === "system" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-aniplus-theme", dark ? "dark" : "light");
  } catch (e) { /* 讀不到設定就用淺色 */ }
  if (state.sn) {
    state.scope = "episode";
    $("scope").value = "episode";
  } else {
    $("scope").querySelector("option[value='episode']").disabled = true;
  }
  $("sort").addEventListener("change", function () { state.sort = $("sort").value; render(); });
  $("scope").addEventListener("change", function () { state.scope = $("scope").value; render(); });
  $("select-all").addEventListener("click", function () {
    var all = state.selected.size && state.selected.size === state.order.length;
    state.selected.clear();
    if (!all) state.order.forEach(function (shot) { state.selected.add(shot.id); });
    render();
  });
  $("download-selected").addEventListener("click", function () {
    download(state.order.filter(function (shot) { return state.selected.has(shot.id); }));
  });
  $("download-all").addEventListener("click", function () { download(state.order); });
  $("delete-selected").addEventListener("click", removeSelected);
  $("viewer-close").addEventListener("click", function () { $("viewer").close(); });
  $("viewer-prev").addEventListener("click", function () { openViewer(viewerIndex - 1); });
  $("viewer-next").addEventListener("click", function () { openViewer(viewerIndex + 1); });
  $("viewer-download").addEventListener("click", function () {
    var shot = state.order[viewerIndex];
    if (shot) download([shot]);
  });
  $("viewer").addEventListener("keydown", function (event) {
    if (event.key === "ArrowLeft") { event.preventDefault(); openViewer(viewerIndex - 1); }
    if (event.key === "ArrowRight") { event.preventDefault(); openViewer(viewerIndex + 1); }
  });
  $("viewer").addEventListener("click", function (event) {
    if (event.target === $("viewer")) $("viewer").close();
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && !$("viewer").open) reload();
  });
  await reload();
}

boot();
