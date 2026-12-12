var D = globalThis.AniPlusDecisions;
var Store = globalThis.AniPlusStore;

function el(tag, text) {
  var node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
}

function row(label, control) {
  var wrap = el("label");
  wrap.appendChild(document.createTextNode(label));
  wrap.appendChild(control);
  return wrap;
}

function applyTheme(settings) {
  var dark = settings.darkMode === "on" || (settings.darkMode === "system" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-aniplus-theme", dark ? "dark" : "light");
}

async function render() {
  var loaded = await Store.load();
  var settings = loaded.settings;
  applyTheme(settings);
  var app = document.getElementById("app");
  app.textContent = "";
  app.appendChild(el("h1", "動畫瘋·Plus"));
  app.appendChild(el("p", "這是 Firefox 的清室重寫版，不是官方，也沒有沿用原擴充套件的程式碼。"));
  if (loaded.syncFailed) app.appendChild(el("p", "同步儲存失敗，已改存這台電腦。無痕視窗若禁止擴充功能存取，請到附加元件設定允許在無痕視窗執行。"));

  var status = el("p", "");
  function flash(text) { status.textContent = text; }

  async function persist() {
    settings = D.migrate(settings);
    var result = await Store.save(settings);
    flash(result.ok ? "已儲存。較長的清單放在這台電腦，避免同步配額。" : "同步儲存失敗，已改存本地。");
  }

  function check(key, label) {
    var input = document.createElement("input");
    input.type = "checkbox";
    input.checked = Boolean(settings[key]);
    input.addEventListener("change", function () {
      settings[key] = input.checked;
      persist();
    });
    return row(label, input);
  }

  function number(key, label, min, max, step) {
    var input = document.createElement("input");
    input.type = "number";
    input.min = String(min);
    input.max = String(max);
    input.step = String(step || 1);
    input.value = String(settings[key]);
    input.addEventListener("change", function () {
      settings[key] = Number(input.value);
      persist();
    });
    return row(label, input);
  }

  function text(key, label) {
    var input = document.createElement("input");
    input.type = "text";
    input.value = settings[key] || "";
    input.addEventListener("change", function () {
      settings[key] = input.value;
      persist();
    });
    return row(label, input);
  }

  var play = el("section");
  play.appendChild(el("h2", "播放"));
  play.appendChild(check("enabled", "啟用"));
  play.appendChild(check("ageGate", "自動同意分級標識"));
  play.appendChild(check("nextEpisode", "播畢後接續下一集"));
  play.appendChild(number("nextCountdown", "接續前倒數秒數（0 代表立刻）", 0, 30));
  play.appendChild(check("clickSkipAd", "點擊網站提供的跳過廣告"));
  play.appendChild(check("hideAdblockNag", "隱藏擋廣告提示"));
  play.appendChild(check("skipOp", "跳過片頭曲"));
  play.appendChild(number("skipOpSeconds", "預設片頭秒數", 0, 600));
  play.appendChild(check("rememberOpBySeries", "記住各作品片頭"));
  app.appendChild(play);

  var danmaku = el("section");
  danmaku.appendChild(el("h2", "彈幕"));
  danmaku.appendChild(check("danmakuEnabled", "顯示彈幕"));
  danmaku.appendChild(check("hoverPause", "滑過時暫停該則"));
  danmaku.appendChild(check("trajectory", "彈魂軌跡"));
  danmaku.appendChild(check("pipDanmaku", "子母畫面疊彈幕（需 Firefox 151+）"));
  danmaku.appendChild(text("danmakuFont", "字型"));
  danmaku.appendChild(number("danmakuSize", "字級（0 表示不覆寫）", 0, 72));
  danmaku.appendChild(number("danmakuOpacity", "不透明度", 0.15, 1, 0.05));
  danmaku.appendChild(number("danmakuShadow", "陰影深度（截圖不加陰影）", 0, 24));
  danmaku.appendChild(number("danmakuOutline", "外框距離", 0, 12));
  var keywords = document.createElement("textarea");
  keywords.rows = 5;
  keywords.value = (settings.keywords || []).join("\n");
  keywords.addEventListener("change", function () {
    settings.keywords = keywords.value.split(/\n/).map(function (line) { return line.trim(); }).filter(Boolean);
    persist();
  });
  danmaku.appendChild(row("過濾關鍵字 Plus", keywords));
  var blocked = document.createElement("textarea");
  blocked.rows = 3;
  blocked.value = (settings.blockedUsers || []).join("\n");
  blocked.addEventListener("change", function () {
    settings.blockedUsers = blocked.value.split(/\n/).map(function (line) { return line.trim(); }).filter(Boolean);
    persist();
  });
  danmaku.appendChild(row("屏蔽的使用者", blocked));
  app.appendChild(danmaku);

  var keys = el("section");
  keys.appendChild(el("h2", "頁面內快捷鍵"));
  keys.appendChild(el("p", "點一下欄位再按想用的鍵，可以加 Shift、Ctrl、Alt。按 Backspace 或 Delete 清空。在輸入框打字時不會觸發；同一顆鍵只會留給排在前面的功能。"));
  var keyWarn = el("p", "");
  keyWarn.className = "note";
  D.KEY_FIELDS.forEach(function (field) {
    var input = document.createElement("input");
    input.type = "text";
    input.readOnly = true;
    input.className = "key-capture";
    input.value = D.bindingLabel(settings[field.key]) || "（未設定）";
    input.setAttribute("aria-label", field.label + "的快捷鍵");
    input.addEventListener("keydown", function (event) {
      if (event.key === "Tab") return;
      event.preventDefault();
      var binding = "";
      if (event.key !== "Backspace" && event.key !== "Delete") {
        binding = D.bindingFromEvent(event);
        if (!binding) return;
      }
      var clash = binding && D.KEY_FIELDS.filter(function (other) {
        return other.key !== field.key && settings[other.key] === binding;
      })[0];
      if (clash) {
        keyWarn.textContent = D.bindingLabel(binding) + " 已經給「" + clash.label + "」用了，請換一顆，或先清空那一項。";
        return;
      }
      keyWarn.textContent = "";
      settings[field.key] = binding;
      input.value = D.bindingLabel(binding) || "（未設定）";
      persist();
    });
    keys.appendChild(row(field.label, input));
  });
  var restore = el("button", "還原預設快捷鍵");
  restore.addEventListener("click", function () {
    var base = D.defaults();
    D.KEY_FIELDS.forEach(function (field) { settings[field.key] = base[field.key]; });
    persist().then(render);
  });
  keys.appendChild(keyWarn);
  keys.appendChild(restore);
  keys.appendChild(el("p", "另有附加元件捷徑（預設 Alt+Shift+S 截圖、Alt+Shift+G 暫存區等），可在 about:addons 右上齒輪的「管理擴充套件快捷鍵」修改。子母畫面只能用頁面內快捷鍵或按鈕開，Firefox 不讓附加元件捷徑開啟。"));
  app.appendChild(keys);

  var media = el("section");
  media.appendChild(el("h2", "截圖與錄影"));
  media.appendChild(el("p", "截圖只取影片本身的畫面，不含彈幕、播放器按鈕與文字，照影片原始比例輸出。截圖先存進暫存區。播放頁按 G 會在集數列表下方開關這一集的暫存區，在那裡挑要下載或刪除的；下面的按鈕開的是全部作品的暫存區。"));
  media.appendChild(number("screenshotWidth", "截圖最大寬度", 640, 1920));
  media.appendChild(number("screenshotHeight", "截圖最大高度", 360, 1080));
  media.appendChild(check("shotAutoDownload", "截圖時同時下載（預設關）"));
  var shotsBtn = el("button", "開啟截圖暫存區");
  shotsBtn.addEventListener("click", function () {
    location.href = browser.runtime.getURL("src/shots/shots.html");
  });
  media.appendChild(shotsBtn);
  var format = document.createElement("select");
  ["webm", "mp4", "gif"].forEach(function (value) {
    var option = el("option", value === "mp4" ? "mp4（不支援時改存 webm）" : value);
    option.value = value;
    option.selected = settings.recordFormat === value;
    format.appendChild(option);
  });
  format.addEventListener("change", function () { settings.recordFormat = format.value; persist(); });
  media.appendChild(row("錄影格式", format));
  media.appendChild(check("recordDanmaku", "錄影燒錄彈幕"));
  media.appendChild(check("recordInfo", "錄影加上資訊"));
  media.appendChild(number("recordFps", "GIF／取樣張數每秒", 4, 30));
  media.appendChild(number("recordMaxSeconds", "最長秒數", 3, 90));
  var dark = document.createElement("select");
  [["off", "淺色"], ["on", "深色"], ["system", "跟隨系統"]].forEach(function (pair) {
    var option = el("option", pair[1]);
    option.value = pair[0];
    option.selected = settings.darkMode === pair[0];
    dark.appendChild(option);
  });
  dark.addEventListener("change", function () {
    settings.darkMode = dark.value;
    applyTheme(settings);
    persist();
  });
  media.appendChild(row("外觀", dark));
  media.appendChild(check("searchSelection", "反白後可右鍵搜尋動畫瘋"));
  app.appendChild(media);

  var season = el("section");
  season.appendChild(el("h2", "本季訂閱通知（測試版）"));
  season.appendChild(check("seasonNotify", "每 30 分鐘檢查一次"));
  season.appendChild(el("p", "在工具列彈出視窗按「訂閱目前這部」，或在下面一行寫一部。第一次只建立基準，之後集數編號變了才通知。讀不到週期表時不會亂跳通知。"));
  var watch = document.createElement("textarea");
  watch.rows = 6;
  watch.value = (settings.watchlist || []).map(function (item) { return item.title; }).join("\n");
  watch.addEventListener("change", function () {
    var titles = watch.value.split(/\n/).map(function (line) { return line.trim(); }).filter(Boolean);
    settings.watchlist = titles.map(function (title) {
      var old = (settings.watchlist || []).find(function (item) { return item.title === title; });
      return old || { title: title, lastSn: "", href: "", seen: false };
    });
    persist();
  });
  season.appendChild(row("訂閱標題，一行一部", watch));
  var checkNow = el("button", "立刻檢查");
  checkNow.addEventListener("click", async function () {
    var result = await browser.runtime.sendMessage({ type: "season-check" });
    flash((result && (result.status || result.reason)) || "沒有結果");
  });
  season.appendChild(checkNow);
  app.appendChild(season);

  var data = el("section");
  data.appendChild(el("h2", "備份"));
  var exportBtn = el("button", "匯出設定");
  exportBtn.addEventListener("click", function () {
    var blob = new Blob([JSON.stringify(D.migrate(settings), null, 2)], { type: "application/json" });
    var link = el("a");
    link.href = URL.createObjectURL(blob);
    link.download = "aniplus-settings.json";
    link.click();
  });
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
      } catch (e) { flash("這份 JSON 讀不起來"); }
    };
    if (file.files && file.files[0]) reader.readAsText(file.files[0]);
  });
  data.appendChild(exportBtn);
  data.appendChild(file);
  var jumps = document.createElement("textarea");
  jumps.rows = 4;
  jumps.value = (settings.jumpPoints || []).map(function (item) { return item.label + "," + item.seconds; }).join("\n");
  jumps.addEventListener("change", function () {
    settings.jumpPoints = jumps.value.split(/\n/).map(function (line, index) {
      var parts = line.split(",");
      return { id: "j" + index, label: (parts[0] || "").trim(), seconds: Number(parts[1]) };
    });
    persist();
  });
  data.appendChild(row("時間跳躍（名稱,秒）", jumps));
  data.appendChild(status);
  var collage = el("button", "開啟圖像融合");
  collage.addEventListener("click", function () {
    location.href = browser.runtime.getURL("src/collage/collage.html");
  });
  data.appendChild(collage);
  app.appendChild(data);
}

render();
