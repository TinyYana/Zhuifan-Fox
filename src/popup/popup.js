var D = globalThis.AniPlusDecisions;
var Store = globalThis.AniPlusStore;
var HOSTS = ["https://ani.gamer.com.tw/*"];
var FB = ["https://www.facebook.com/plugins/feedback.php*"];

function el(tag, text) {
  var node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

async function granted(origins) {
  try { return await browser.permissions.contains({ origins: origins }); }
  catch (e) { return false; }
}

async function render() {
  var app = document.getElementById("app");
  app.textContent = "";
  var loaded = await Store.load();
  var settings = loaded.settings;
  var ani = await granted(HOSTS);
  var facebook = await granted(FB);
  app.appendChild(el("h1", "動畫瘋·Plus"));
  app.appendChild(el("p", ani
    ? "已允許動畫瘋網站，播放頁會自動套用。"
    : "還沒允許 ani.gamer.com.tw。Firefox 的網站權限是選用的，不允許就只會在你按下工具列後暫時作用於目前分頁。"));
  if (!ani) app.lastChild.className = "bad";
  if (loaded.syncFailed) app.appendChild(el("p", "同步儲存用不了（常見於無痕視窗），設定會改存在這台電腦。"));

  var grant = el("button", ani ? "網站權限已允許" : "允許動畫瘋網站");
  grant.disabled = ani;
  grant.addEventListener("click", async function () {
    var ok = false;
    try { ok = await browser.permissions.request({ origins: HOSTS }); } catch (e) { ok = false; }
    if (ok) {
      try { await browser.runtime.sendMessage({ type: "inject-active" }); } catch (e) { /* 背景會再註冊 */ }
    }
    render();
  });
  app.appendChild(grant);

  var now = el("button", "先套用到目前分頁");
  now.addEventListener("click", async function () {
    var result = { ok: false };
    try { result = await browser.runtime.sendMessage({ type: "inject-active" }); } catch (e) { result = { ok: false, reason: "message" }; }
    var note = el("p", result && result.ok ? "已套用到目前分頁。換頁或重新整理後，若沒有網站權限就會消失。" : "目前分頁不是動畫瘋，或瀏覽器還沒把暫時權限交給擴充功能。請先打開 ani.gamer.com.tw。");
    app.appendChild(note);
  });
  app.appendChild(now);

  var fb = el("button", facebook ? "Facebook 留言權限已允許" : "允許 Facebook 留言外掛（闇黑模式）");
  fb.disabled = facebook;
  fb.addEventListener("click", async function () {
    try { await browser.permissions.request({ origins: FB }); } catch (e) { /* 使用者拒絕 */ }
    render();
  });
  app.appendChild(fb);

  ["enabled", "nextEpisode", "ageGate", "skipOp", "seasonNotify", "searchSelection"].forEach(function (key) {
    var labels = {
      enabled: "啟用",
      nextEpisode: "播畢接續下一集",
      ageGate: "自動同意分級",
      skipOp: "跳過片頭",
      seasonNotify: "本季訂閱通知",
      searchSelection: "反白右鍵搜尋"
    };
    var input = document.createElement("input");
    input.type = "checkbox";
    input.checked = Boolean(settings[key]);
    input.addEventListener("change", async function () {
      settings[key] = input.checked;
      await Store.save(settings);
    });
    var label = document.createElement("label");
    label.appendChild(document.createTextNode(labels[key]));
    label.appendChild(input);
    app.appendChild(label);
  });

  var check = el("button", "立刻檢查訂閱");
  check.addEventListener("click", async function () {
    var result = await browser.runtime.sendMessage({ type: "season-check" });
    app.appendChild(el("p", (result && result.status) || (result && result.reason) || "檢查沒有回傳"));
  });
  app.appendChild(check);

  var options = el("button", "完整設定");
  options.addEventListener("click", function () { browser.runtime.openOptionsPage(); });
  app.appendChild(options);
  var collage = el("button", "圖像融合");
  collage.addEventListener("click", function () {
    browser.tabs.create({ url: browser.runtime.getURL("src/collage/collage.html") });
  });
  app.appendChild(collage);
  app.appendChild(el("p", "捷徑可在 Firefox 的附加元件捷徑裡改。頁面內快捷鍵若設成同一顆，彈幕鍵會被清掉。"));
}

render();
