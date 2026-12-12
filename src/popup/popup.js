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

function applyTheme(settings) {
  var dark = settings.darkMode === "on" || (settings.darkMode === "system" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-aniplus-theme", dark ? "dark" : "light");
}

async function render() {
  var app = document.getElementById("app");
  app.textContent = "";
  var loaded = await Store.load();
  var settings = loaded.settings;
  applyTheme(settings);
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

  var theme = document.createElement("select");
  [["off", "淺色"], ["on", "深色"], ["system", "跟隨系統"]].forEach(function (pair) {
    var option = el("option", pair[1]);
    option.value = pair[0];
    option.selected = settings.darkMode === pair[0];
    theme.appendChild(option);
  });
  theme.addEventListener("change", async function () {
    settings.darkMode = theme.value;
    applyTheme(settings);
    await Store.save(settings);
  });
  var themeLabel = document.createElement("label");
  themeLabel.appendChild(document.createTextNode("外觀"));
  themeLabel.appendChild(theme);
  app.appendChild(themeLabel);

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

  var sub = el("button", "訂閱目前這部");
  sub.addEventListener("click", async function () {
    var tabs = await browser.tabs.query({ active: true, currentWindow: true });
    var note = "請先打開動畫瘋的播放頁。";
    try {
      if (tabs[0]) {
        await browser.tabs.sendMessage(tabs[0].id, { type: "subscribe-current" });
        note = "已請播放頁加入訂閱。";
      }
    } catch (e) { note = "這個分頁沒有接到擴充功能。請允許 ani.gamer.com.tw 後重新整理播放頁。"; }
    app.appendChild(el("p", note));
  });
  app.appendChild(sub);

  var check = el("button", "立刻檢查訂閱");
  check.addEventListener("click", async function () {
    var result = await browser.runtime.sendMessage({ type: "season-check" });
    app.appendChild(el("p", (result && result.status) || (result && result.reason) || "檢查沒有回傳"));
  });
  app.appendChild(check);

  var exportBtn = el("button", "匯出設定");
  exportBtn.addEventListener("click", function () {
    var blob = new Blob([JSON.stringify(D.migrate(settings), null, 2)], { type: "application/json" });
    var link = el("a");
    link.href = URL.createObjectURL(blob);
    link.download = "aniplus-settings.json";
    link.click();
  });
  app.appendChild(exportBtn);
  var file = document.createElement("input");
  file.type = "file";
  file.accept = "application/json";
  file.addEventListener("change", function () {
    var reader = new FileReader();
    reader.onload = async function () {
      try {
        settings = D.migrate(JSON.parse(String(reader.result || "{}")));
        await Store.save(settings);
        render();
      } catch (e) {
        app.appendChild(el("p", "這份 JSON 讀不起來"));
      }
    };
    if (file.files && file.files[0]) reader.readAsText(file.files[0]);
  });
  app.appendChild(file);

  var options = el("button", "快捷鍵與完整設定");
  options.addEventListener("click", function () { browser.runtime.openOptionsPage(); });
  app.appendChild(options);
  var shots = el("button", "截圖暫存區");
  shots.addEventListener("click", function () {
    browser.runtime.sendMessage({ type: "open-shots" }).catch(function () {
      browser.tabs.create({ url: browser.runtime.getURL("src/shots/shots.html") });
    });
    window.close();
  });
  app.appendChild(shots);
  var collage = el("button", "圖像融合");
  collage.addEventListener("click", function () {
    browser.tabs.create({ url: browser.runtime.getURL("src/collage/collage.html") });
  });
  app.appendChild(collage);
  var keyLine = D.KEY_FIELDS.filter(function (field) { return settings[field.key]; }).map(function (field) {
    return field.label + " " + D.bindingLabel(settings[field.key]);
  }).join("、");
  app.appendChild(el("p", keyLine ? "播放頁快捷鍵：" + keyLine + "。可在完整設定裡改。" : "播放頁快捷鍵都沒設定，可在完整設定裡加。"));
}

render();
