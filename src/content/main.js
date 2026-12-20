/* 播放頁行為。選擇器對不到就停，不把例外丟到頁面上。 */
(function () {
  if (globalThis.__ANIPLUS_BOOTED) return;
  globalThis.__ANIPLUS_BOOTED = true;

  var D = globalThis.AniPlusDecisions;
  var QR = globalThis.AniPlusQr;
  var GIF = globalThis.AniPlusGif;
  var Store = globalThis.AniPlusStore;
  var settings = D.defaults();
  var lastSiteDark;
  var destroyed = false;
  var navigating = false;
  var ageClicks = new WeakMap();
  var adClicked = new WeakSet();
  /* 分級自動同意：內容腳本的 click() 沒有使用者手勢。Firefox 預設封鎖有聲自動播放，
     網站在同意後呼叫的 play() 會被拒絕。舊版遇到拒絕就把影片設成 muted 再播，
     第一次手勢才還原，這就是「一開始靜音、之後自己恢復」的來源。
     現在絕不改 muted：Firefox 已允許有聲播放（網站權限，或這頁已有使用者手勢）才代按；
     否則等使用者第一次在頁面上點擊或按鍵，再替他按同意，網站的 play() 就會有聲。
     代按之後不再自己呼叫 video.play()：網站同意後會先載入並播放廣告，擴充功能搶先播放
     <video> 會打亂它的順序。播放交給網站自己。 */
  var gestureHandler = null;
  var gestureHinted = new WeakSet();
  /* 使用者自己按過分級框（同意或不同意）的那一顆 #adult，之後一律不代按。 */
  var gateChosenByUser = new WeakSet();
  /* 手勢後等 60ms 再代按的期間，tickGuards 不要搶著點，免得同一顆被點兩次。 */
  var gesturePending = false;
  var boundVideos = new WeakSet();
  var record = null;
  var countdownTimer = 0;
  var locationTimer = 0;
  var lastHref = location.href;
  var root;
  var toastTimer = 0;

  function alive() {
    try { return !destroyed && Boolean(browser.runtime && browser.runtime.id); }
    catch (e) { return false; }
  }

  function isWatch() {
    return /animeVideo\.php/i.test(location.pathname) || Boolean(D.snFromUrl(location.href));
  }

  function seriesKey() {
    var node = document.querySelector("h1, .anime_name, .anime-title, .title");
    var text = ((node && node.textContent) || document.title || "").replace(/\s+/g, " ").trim();
    return text.slice(0, 80) || "未命名作品";
  }

  function toast(text) {
    if (!ensureHost()) return;
    var el = root.querySelector(".aniplus-toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "aniplus-toast";
      el.setAttribute("role", "status");
      root.appendChild(el);
    }
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 4200);
  }

  function shutdown(showBanner) {
    destroyed = true;
    /* 擴充功能更新後新的實例會重新綁定；舊的不能再攔快捷鍵或代按分級。 */
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("click", noteGateChoice, true);
    disarmGesture();
    var stashPanel = document.getElementById("aniplus-stash");
    if (stashPanel) stashPanel.remove();
    clearInterval(locationTimer);
    clearInterval(countdownTimer);
    if (record && record.stop) {
      try { record.stop(true); } catch (e) { /* 錄影收尾失敗就放掉 */ }
    }
    if (showBanner && document.body) {
      var banner = document.createElement("div");
      banner.className = "aniplus-reload-banner";
      banner.textContent = "追番狐已重新載入，請重新整理頁面後繼續使用。";
      document.body.appendChild(banner);
    }
  }

  function findVideo() {
    var videos = Array.from(document.querySelectorAll("video"));
    var best = null;
    var bestArea = -1;
    videos.forEach(function (video) {
      if (video.closest && video.closest("#aniplus-root")) return;
      var rect = video.getBoundingClientRect();
      var area = rect.width * rect.height;
      if (!area) area = (video.videoWidth || 0) * (video.videoHeight || 0) / 100;
      if (area >= bestArea) {
        best = video;
        bestArea = area;
      }
    });
    return best;
  }

  function playerBox() {
    var video = findVideo();
    var box = video && video.closest && video.closest(".video-js");
    return box || document.querySelector(".video-js") || document.querySelector(".videoframe");
  }

  function findAge() {
    /* anime_player.js 插入 <button id="adult" class="choose-btn-agree"> 後才指定 onclick。 */
    var adult = document.querySelector("button#adult");
    if (!adult || adult.id === "not-adult" || adult.classList.contains("choose-btn-disagree")) return null;
    return adult;
  }

  function findSkipButton() {
    return document.querySelector("#adSkipButton, .vast-skip-button");
  }

  function skipState(button) {
    if (!button) return { enabled: settings.clickSkipAd && settings.enabled, buttonVisible: false };
    var text = button.innerText || button.textContent || "";
    var disabled = Boolean(button.disabled) || button.getAttribute("aria-disabled") === "true" || /disabled/.test(String(button.className || ""));
    /* 倒數結束前網站會加上 enable，點下去才是跳過；更早點會開付費頁。 */
    var ready = button.classList.contains("enable");
    return {
      enabled: settings.clickSkipAd && settings.enabled,
      buttonVisible: true,
      disabled: disabled,
      countdownOnly: !ready || D.skipAdLooksCountdown(text),
      alreadyClicked: adClicked.has(button)
    };
  }

  function collectEpisodes() {
    var sn = D.snFromUrl(location.href);
    var scopes = Array.from(document.querySelectorAll(".season, [class*='episode'], [class*='season']"));
    var pool = scopes.filter(function (scope) {
      return scope.querySelector("a[href*='sn=']");
    });
    pool.sort(function (a, b) {
      return a.querySelectorAll("a[href*='sn=']").length - b.querySelectorAll("a[href*='sn=']").length;
    });
    var host = null;
    for (var i = 0; i < pool.length; i++) {
      if (sn && pool[i].querySelector("a[href*='sn=" + sn + "']")) { host = pool[i]; break; }
    }
    if (!host) host = document;
    var links = Array.from(host.querySelectorAll("a[href*='sn=']"));
    var seen = {};
    var out = [];
    links.forEach(function (anchor) {
      if (anchor.closest && anchor.closest("#aniplus-root")) return;
      var itemSn = D.snFromUrl(anchor.getAttribute("href") || "");
      if (!itemSn || seen[itemSn]) return;
      seen[itemSn] = true;
      var cls = String(anchor.className || "") + " " + String((anchor.parentElement && anchor.parentElement.className) || "");
      var marked = /playing|active|current|selected/i.test(cls) || anchor.getAttribute("aria-current") === "page" || anchor.getAttribute("aria-current") === "true";
      out.push({ sn: itemSn, href: anchor.href, title: (anchor.textContent || "").trim(), current: itemSn === sn && marked });
    });
    if (sn && !out.some(function (item) { return item.current; })) {
      out.forEach(function (item) { if (item.sn === sn) item.current = true; });
    }
    return out;
  }

  function isAdPlaying(video) {
    if (findSkipButton()) return true;
    var src = (video && (video.currentSrc || video.src)) || "";
    return /vast|doubleclick|googlevideo|imasdk/i.test(src);
  }

  function systemPrefersDark() {
    try {
      return Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    } catch (e) {
      return false;
    }
  }

  function setVar(name, value) {
    if (value) document.documentElement.style.setProperty(name, value);
    else document.documentElement.style.removeProperty(name);
  }

  function applyAppearance() {
    var html = document.documentElement;
    var active = Boolean(settings.enabled);
    var dark = active && (settings.darkMode === "on" || (settings.darkMode === "system" && systemPrefersDark()));
    html.classList.toggle("aniplus-dark", dark);
    html.classList.remove("aniplus-dark-follow");
    html.classList.remove("aniplus-site-dark");
    var siteTheme = "light";
    try { if (localStorage.getItem("ANIME_dark_theme") === "1") siteTheme = "dark"; }
    catch (e) { /* 讀不到網站開關就用淺色 */ }
    html.setAttribute("data-theme", dark ? "dark" : siteTheme);
    html.classList.toggle("aniplus-hover-pause", active && settings.hoverPause);
    html.classList.toggle("aniplus-danmaku-off", active && !settings.danmakuEnabled);
    html.classList.toggle("aniplus-custom-font", active && Boolean(settings.danmakuFont));
    html.classList.toggle("aniplus-custom-size", active && settings.danmakuSize > 0);
    html.classList.toggle("aniplus-custom-opacity", active && settings.danmakuOpacity < 0.999);
    html.classList.toggle("aniplus-custom-shadow", active && settings.danmakuShadow > 0);
    html.classList.toggle("aniplus-custom-outline", active && settings.danmakuOutline > 0);
    setVar("--aniplus-font", active && settings.danmakuFont ? settings.danmakuFont : "");
    setVar("--aniplus-size", active && settings.danmakuSize > 0 ? (settings.danmakuSize + "px") : "");
    setVar("--aniplus-opacity", active && settings.danmakuOpacity < 0.999 ? String(settings.danmakuOpacity) : "");
    setVar("--aniplus-shadow", active && settings.danmakuShadow > 0 ? ("0 0 " + settings.danmakuShadow + "px #000") : "");
    setVar("--aniplus-outline", active && settings.danmakuOutline > 0 ? (settings.danmakuOutline + "px") : "");
    if (alive() && lastSiteDark !== dark) {
      lastSiteDark = dark;
      browser.storage.local.set({ aniplusSiteDark: dark }).catch(function () {});
    }
  }

  function danmakuNodes(video) {
    var host = (video && video.closest && (video.closest(".video-js") || video.parentElement)) || document;
    var nodes = host.querySelectorAll("[class*='danmu'], [class*='danmaku'], [class*='cmt']");
    return Array.from(nodes).filter(function (node) {
      return !(node.closest && node.closest("#aniplus-root"));
    });
  }

  function nodeInfo(node) {
    return {
      text: (node.innerText || node.textContent || "").trim(),
      user: node.getAttribute("data-user") || node.getAttribute("data-userid") || node.getAttribute("data-uid") || ""
    };
  }

  function applyDanmakuFilter() {
    if (!settings.enabled) return;
    danmakuNodes(findVideo()).forEach(function (node) {
      var hide = D.danmakuHidden(nodeInfo(node), settings);
      node.classList.toggle("aniplus-filtered", hide);
    });
  }

  function maybeHideNag(node) {
    if (!settings.enabled || !settings.hideAdblockNag || !node || node.nodeType !== 1) return;
    if (node.closest && node.closest("#aniplus-root, .video-js")) return;
    var text = "";
    try { text = (node.innerText || "").trim(); } catch (e) { return; }
    if (!text || text.length > 160) return;
    if (!D.nagText(text)) return;
    node.classList.add("aniplus-nag-hidden");
  }

  function tickGuards() {
    if (!alive() || !settings.enabled || !isWatch()) return;
    var age = findAge();
    /* 同一顆按鈕最多兩次。換集時播放器會新建 #adult，WeakMap 重新計。
       不要在按鈕暫時不在 DOM 時寫 sessionStorage，否則框再出現就不會點。 */
    /* 網站是在按鈕進 DOM 之後才寫 onclick。還沒寫上就點，兩次額度會先用完。 */
    var wired = age && typeof age.onclick === "function";
    var tries = wired ? (ageClicks.get(age) || 0) : 0;
    if (wired && (gateChosenByUser.has(age) || gesturePending)) wired = false;
    var action = wired
      ? D.ageGateAction({ enabled: settings.ageGate, gateVisible: gateVisible(age), attempts: tries, audibleAllowed: audibleAllowed() })
      : "none";
    if (action === "click") clickAgeGate(age);
    else if (action === "wait-gesture") armGestureAgree(age);
    var skip = findSkipButton();
    if (skip && D.shouldClickSkipAd(skipState(skip))) {
      adClicked.add(skip);
      try { skip.click(); }
      catch (e) { /* 按鈕可能已卸下 */ }
    }
    applyDanmakuFilter();
  }

  function goNext(next) {
    if (!next || navigating) return;
    navigating = true;
    try { sessionStorage.setItem("aniplus-autostart", "1"); } catch (e) { /* 繼續導頁 */ }
    location.assign(next.href);
  }

  function clearCountdown() {
    clearInterval(countdownTimer);
    countdownTimer = 0;
    var box = document.getElementById("aniplus-countdown");
    if (box) box.remove();
  }

  function showCountdown(next) {
    clearCountdown();
    var left = Math.round(settings.nextCountdown);
    var box = document.createElement("div");
    box.id = "aniplus-countdown";
    var label = document.createElement("span");
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "取消";
    cancel.addEventListener("click", function () {
      navigating = true;
      clearCountdown();
      toast("已取消接續下一集");
      setTimeout(function () { navigating = false; }, 1500);
    });
    box.appendChild(label);
    box.appendChild(cancel);
    (playerBox() || document.body).appendChild(box);
    function paint() { label.textContent = left + " 秒後接續下一集"; }
    paint();
    countdownTimer = setInterval(function () {
      if (!settings.enabled || !settings.nextEpisode) { clearCountdown(); return; }
      left -= 1;
      if (left <= 0) {
        clearCountdown();
        goNext(next);
        return;
      }
      paint();
    }, 1000);
  }

  function onEnded() {
    if (!alive() || !settings.enabled || !settings.nextEpisode) return;
    var video = findVideo();
    var next = D.pickNextEpisode(collectEpisodes(), D.snFromUrl(location.href));
    var allow = D.shouldAdvance({
      enabled: true,
      ended: true,
      hasNext: Boolean(next),
      isAd: isAdPlaying(video),
      navigating: navigating,
      duration: video ? video.duration : 0
    });
    if (!allow) {
      if (settings.nextEpisode && !next) toast("找不到下一集");
      return;
    }
    if (settings.nextCountdown > 0) showCountdown(next);
    else goNext(next);
  }

  function maybeAutostart(video) {
    var flag = "";
    try { flag = sessionStorage.getItem("aniplus-autostart") || ""; } catch (e) { flag = ""; }
    if (flag !== "1" || !video) return;
    try { sessionStorage.removeItem("aniplus-autostart"); } catch (e) { /* 略過 */ }
    var play = video.play();
    if (play && play.catch) {
      play.catch(function () {
        toast("Firefox 可能擋住了有聲自動播放。請在網站權限把 ani.gamer.com.tw 的自動播放設為允許。");
      });
    }
  }

  function adMedia(video) {
    var box = video && video.closest && video.closest(".video-js");
    if (box && box.classList.contains("vjs-ad-playing")) return true;
    if (findSkipButton()) return true;
    return false;
  }

  function audibleAllowed() {
    /* 有過使用者手勢（sticky activation）或網站權限設成允許音訊與視訊，play() 就能有聲。 */
    try {
      if (navigator.userActivation && navigator.userActivation.hasBeenActive) return true;
    } catch (e) { /* 舊版沒有 userActivation */ }
    try {
      if (typeof navigator.getAutoplayPolicy === "function") {
        return navigator.getAutoplayPolicy("mediaelement") === "allowed";
      }
    } catch (e) { /* 舊版沒有這個 API */ }
    return false;
  }

  function gateVisible(button) {
    if (!button || !button.isConnected) return false;
    var rect = button.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function noteGateChoice(event) {
    if (!event.isTrusted) return;
    var target = event.target;
    if (!target || !target.closest || !target.closest("#adult, #not-adult, .choose-btn-agree, .choose-btn-disagree")) return;
    var gate = findAge() || document.getElementById("adult");
    if (gate) gateChosenByUser.add(gate);
  }

  function disarmGesture() {
    if (!gestureHandler) return;
    window.removeEventListener("click", gestureHandler, true);
    window.removeEventListener("keydown", gestureHandler, true);
    gestureHandler = null;
  }

  function clickAgeGate(age) {
    disarmGesture();
    ageClicks.set(age, (ageClicks.get(age) || 0) + 1);
    try { age.click(); } catch (e) { /* 分級按鈕已卸下 */ }
  }

  function armGestureAgree(age) {
    if (!gestureHinted.has(age)) {
      gestureHinted.add(age);
      toast("Firefox 擋住了有聲自動播放，所以先不代按分級同意。點一下頁面或按任一鍵就會替你同意並有聲播放。");
    }
    if (gestureHandler) return;
    gestureHandler = function (event) {
      if (!event || !event.isTrusted) return;
      if (event.type === "keydown" && /^(Shift|Control|Alt|Meta|OS)(Left|Right)?$|^Escape$/.test(event.code || "")) return;
      var target = event.target;
      disarmGesture();
      /* 使用者自己按了分級框上的按鈕（同意或不同意），就照他的選擇，不再代按。 */
      if (target && target.closest && target.closest("#adult, #not-adult, .choose-btn-agree, .choose-btn-disagree")) return;
      gesturePending = true;
      setTimeout(function () {
        gesturePending = false;
        if (!alive() || !settings.enabled || !settings.ageGate) return;
        var gate = findAge();
        if (!gate || !gateVisible(gate) || typeof gate.onclick !== "function") return;
        if (!D.shouldClickAgeGate({ enabled: true, gateVisible: true, attempts: ageClicks.get(gate) || 0 })) return;
        clickAgeGate(gate);
      }, 60);
    };
    window.addEventListener("click", gestureHandler, true);
    window.addEventListener("keydown", gestureHandler, true);
  }

  function clearResume() {
    disarmGesture();
  }

  function bindVideo(video) {
    if (!video || boundVideos.has(video)) return;
    boundVideos.add(video);
    video.addEventListener("ended", onEnded);
    video.addEventListener("loadedmetadata", function () {
      maybeAutostart(video);
      refreshPlayerChrome();
    });
    video.addEventListener("durationchange", function () {
      var holder = progressHolder();
      if (holder) delete holder.dataset.aniplusHeat;
      renderTrajectory();
    });
    video.addEventListener("emptied", function () { refreshPlayerChrome(); });
    maybeAutostart(video);
  }

  function currentSkipSeconds() {
    var key = seriesKey();
    if (settings.rememberOpBySeries && settings.opBySeries && settings.opBySeries[key] != null) return settings.opBySeries[key];
    return settings.skipOpSeconds;
  }

  function skipOp() {
    var video = findVideo();
    if (!video) { toast("找不到影片"); return; }
    var target = currentSkipSeconds();
    if (!D.shouldSkipOp({
      enabled: settings.enabled && settings.skipOp,
      videoReady: video.readyState > 0,
      isAd: isAdPlaying(video),
      skipSeconds: target,
      currentTime: video.currentTime,
      duration: video.duration
    })) {
      toast(isAdPlaying(video) ? "廣告播放中，先不跳片頭" : "現在的位置不需要跳片頭");
      return;
    }
    try { video.currentTime = target; } catch (e) { toast("這個影片不允許跳轉"); }
  }

  function seekTo(seconds) {
    var video = findVideo();
    if (!video) { toast("找不到影片"); return; }
    var duration = video.duration;
    if (Number.isFinite(duration) && seconds >= duration) { toast("超過影片長度"); return; }
    try { video.currentTime = seconds; } catch (e) { toast("這個影片不允許跳轉"); }
  }

  function toggleDanmaku() {
    var button = document.querySelector(".video-js button[title*='彈幕'], .video-js [aria-label*='彈幕'], .video-js [class*='danmu-switch'], .video-js [class*='danmaku-toggle']");
    if (button) {
      try { button.click(); toast("已切換網站的彈幕開關"); return; }
      catch (e) { /* 改走自己的隱藏 */ }
    }
    settings.danmakuEnabled = !settings.danmakuEnabled;
    applyAppearance();
    saveSettings();
    toast(settings.danmakuEnabled ? "已顯示彈幕" : "已隱藏彈幕");
  }

  function paintInfo(ctx, title, timeText) {
    ctx.save();
    ctx.font = "bold 28px sans-serif";
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    var line = (title || seriesKey()) + "  " + timeText;
    var width = Math.min(ctx.canvas.width - 24, ctx.measureText(line).width + 24);
    ctx.fillRect(16, ctx.canvas.height - 64, width, 42);
    ctx.fillStyle = "#fff";
    ctx.fillText(line, 28, ctx.canvas.height - 34);
    ctx.restore();
  }

  function paintDanmaku(ctx, video, withShadow) {
    var rect = video.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var scaleX = ctx.canvas.width / rect.width;
    var scaleY = ctx.canvas.height / rect.height;
    ctx.save();
    var size = (settings.danmakuSize || 28) * (scaleY || 1);
    ctx.font = (settings.danmakuFont ? settings.danmakuFont + ", " : "") + "sans-serif";
    ctx.font = Math.max(14, size) + "px " + ctx.font;
    ctx.globalAlpha = settings.danmakuOpacity || 1;
    ctx.lineWidth = (settings.danmakuOutline || 0) * scaleY;
    ctx.strokeStyle = "rgba(0,0,0,0.9)";
    ctx.fillStyle = "#fff";
    if (withShadow && settings.danmakuShadow) ctx.shadowBlur = settings.danmakuShadow;
    danmakuNodes(video).forEach(function (node) {
      if (node.classList.contains("aniplus-filtered")) return;
      var info = nodeInfo(node);
      if (!info.text || info.text.length > 80) return;
      var box = node.getBoundingClientRect();
      if (box.bottom < rect.top || box.top > rect.bottom || box.right < rect.left || box.left > rect.right) return;
      var x = (box.left - rect.left) * scaleX;
      var y = (box.bottom - rect.top) * scaleY - 4;
      if (settings.danmakuOutline) ctx.strokeText(info.text, x, y);
      ctx.fillText(info.text, x, y);
    });
    ctx.restore();
  }

  /* 截圖只畫 <video> 本身的畫面：不疊彈幕、不加作品名與時間，也不會帶到播放器介面。
     照影片原始比例輸出，不放大；超過設定的上限才等比縮小。 */
  function drawVideoFrame(video) {
    var size = D.frameSize(video.videoWidth, video.videoHeight, settings.screenshotWidth, settings.screenshotHeight);
    var canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    var ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, size.width, size.height);
    ctx.getImageData(0, 0, 1, 1);
    return canvas;
  }

  function mediaName(kind, ext, at) {
    var video = findVideo();
    return D.shotFilename({
      title: seriesKey(),
      sn: D.snFromUrl(location.href),
      time: at != null ? at : (video ? video.currentTime : 0),
      created: Date.now(),
      kind: kind
    }, ext);
  }

  async function sendDownload(names, url, blob) {
    var result = { ok: false };
    try { result = await browser.runtime.sendMessage({ type: "download", filename: names.path, dataUrl: url }); }
    catch (e) { result = { ok: false }; }
    if (result && result.ok) return true;
    var link = document.createElement("a");
    link.href = blob ? URL.createObjectURL(blob) : url;
    link.download = names.name;
    link.click();
    return false;
  }

  function keyHint(field) {
    var label = D.bindingLabel(settings[field]);
    return label ? "（" + label + "）" : "";
  }

  function openShots() {
    browser.runtime.sendMessage({ type: "open-shots", sn: D.snFromUrl(location.href) }).catch(function () {
      toast("打不開暫存區，請重新整理播放頁");
    });
  }

  /* 截圖暫存區（頁內）：放在集數列表正下方，按 G 或控制列按鈕開關。
     不另開分頁；全部作品的管理才用擴充頁。 */
  var stash = { open: false, sort: "play", shots: [], selected: new Set(), loading: false, seq: 0, busy: false, anchor: null, anchorSn: "" };

  function stashSn() {
    /* 只有真正的播放頁（animeVideo.php?sn=）才放頁內暫存區，其他頁開完整暫存區。 */
    if (!/animeVideo\.php/i.test(location.pathname)) return "";
    return D.snFromUrl(location.href) || "";
  }

  function holdsEpisode(scope, sn) {
    /* 至少兩集的連結、而且有一個剛好是這一集（不能讓 sn=123 配到 sn=1234），
       才算集數列表；單一集數項目不算，免得面板插進列表中間。 */
    var links = scope.querySelectorAll("a[href*='sn=']");
    if (links.length < 2) return false;
    for (var i = 0; i < links.length; i++) {
      if (D.snFromUrl(links[i].href) === sn) return true;
    }
    return false;
  }

  function episodeBox(sn) {
    if (!sn) return null;
    var pool = Array.from(document.querySelectorAll(".season, [class*='episode'], [class*='season']")).filter(function (scope) {
      return !scope.closest("#aniplus-stash") && holdsEpisode(scope, sn);
    });
    var counted = pool.map(function (scope) {
      return { scope: scope, size: scope.querySelectorAll("a[href*='sn=']").length, season: scope.classList.contains("season") };
    });
    /* 網站的 .season 優先；沒有就取最小的那個集數容器。sort 是穩定的，結果不會因面板插入而改變。 */
    counted.sort(function (a, b) {
      if (a.season !== b.season) return a.season ? -1 : 1;
      return a.size - b.size;
    });
    return counted.length ? counted[0].scope : null;
  }

  function stashAnchor(sn) {
    /* 有集數列表就放在它下面；單集作品沒有列表，就放在播放器區塊下面。
       找過一次就記住，之後只做便宜的檢查，不必每次 DOM 變動都掃整頁。 */
    var cached = stash.anchor;
    if (cached && cached.isConnected && cached.parentNode && stash.anchorSn === sn) return cached;
    stash.anchor = null;
    var box = episodeBox(sn);
    if (box && box.parentNode) {
      stash.anchor = box;
      stash.anchorSn = sn;
      return box;
    }
    var player = playerBox();
    if (!player) return null;
    return player.closest(".videoframe, .player, .container-player") || player;
  }

  function placeStash() {
    var panel = document.getElementById("aniplus-stash");
    if (!stash.open || !settings.enabled || !isWatch()) {
      if (panel) panel.remove();
      return null;
    }
    var sn = stashSn();
    if (!sn) {
      if (panel) panel.remove();
      return null;
    }
    var anchor = stashAnchor(sn);
    if (!anchor || !anchor.parentNode) return null;
    if (!panel) {
      /* 網站重畫集數列表或關掉再開總開關時，面板會被拿掉；重建時把已讀到的截圖畫回去。 */
      panel = buildStash();
      renderStash(panel);
    }
    /* 已經在正確位置就不動，避免 MutationObserver 無限循環。 */
    if (panel.previousElementSibling !== anchor || panel.parentNode !== anchor.parentNode) {
      anchor.parentNode.insertBefore(panel, anchor.nextSibling);
    }
    return panel;
  }

  function stashEl(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function stashButton(text, fn, cls) {
    var button = stashEl("button", cls || "", text);
    button.type = "button";
    button.addEventListener("click", function (event) {
      event.preventDefault();
      /* 面板在網頁的 DOM 裡，只接受使用者真的按下去，不讓網頁腳本代按。 */
      if (!event.isTrusted) return;
      fn();
    });
    return button;
  }

  function buildStash() {
    var panel = stashEl("section");
    panel.id = "aniplus-stash";
    panel.setAttribute("aria-labelledby", "aniplus-stash-title");
    var head = stashEl("div", "aniplus-stash-head");
    var heading = stashEl("h3", "aniplus-stash-heading");
    var title = stashEl("span", "aniplus-stash-title", "截圖暫存區");
    title.id = "aniplus-stash-title";
    heading.appendChild(title);
    heading.appendChild(stashEl("span", "aniplus-stash-count"));
    var sort = stashEl("select", "aniplus-stash-sort");
    [["play", "依播放時間"], ["capture", "依截圖時間"]].forEach(function (pair) {
      var option = stashEl("option", null, pair[1]);
      option.value = pair[0];
      sort.appendChild(option);
    });
    sort.value = stash.sort;
    sort.setAttribute("aria-label", "排序");
    sort.addEventListener("change", function () {
      stash.sort = sort.value;
      renderStash();
      /* 選完就把焦點還給頁面，不然下拉選單一直拿著焦點，快捷鍵會被當成打字。 */
      sort.blur();
    });
    /* 依用途分三組：選取與處理這一集、跳去全部作品、收起面板。 */
    var act = stashEl("div", "aniplus-stash-group");
    act.appendChild(sort);
    act.appendChild(stashButton("全選", toggleStashAll, "aniplus-stash-all"));
    act.appendChild(stashButton("下載選取", function () { downloadStash(selectedStash()); }, "aniplus-stash-dl is-primary"));
    act.appendChild(stashButton("全部下載", function () { downloadStash(stashOrder()); }, "aniplus-stash-dlall"));
    act.appendChild(stashButton("刪除選取", deleteStash, "aniplus-stash-del is-danger"));
    var nav = stashEl("div", "aniplus-stash-group");
    nav.appendChild(stashButton("全部作品", openShots, "aniplus-stash-more is-quiet"));
    nav.appendChild(stashButton("收起", function () { toggleStash(false); }, "aniplus-stash-close is-quiet"));
    var tools = stashEl("div", "aniplus-stash-tools");
    tools.appendChild(act);
    tools.appendChild(nav);
    head.appendChild(heading);
    head.appendChild(tools);
    panel.appendChild(head);
    var status = stashEl("p", "aniplus-stash-status");
    status.setAttribute("role", "status");
    panel.appendChild(status);
    var grid = stashEl("ul", "aniplus-stash-grid");
    grid.setAttribute("aria-label", "這一集的截圖");
    panel.appendChild(grid);
    return panel;
  }

  function stashOrder() {
    return D.sortShots(stash.shots, stash.sort);
  }

  function selectedStash() {
    return stashOrder().filter(function (shot) { return stash.selected.has(shot.id); });
  }

  function stashStatus(text) {
    var panel = document.getElementById("aniplus-stash");
    var node = panel && panel.querySelector(".aniplus-stash-status");
    if (node) node.textContent = text || "";
  }

  function renderStash(target) {
    var panel = target || document.getElementById("aniplus-stash");
    if (!panel) return;
    var grid = panel.querySelector(".aniplus-stash-grid");
    var scrollTop = grid.scrollTop;
    var order = stashOrder();
    var ids = new Set(order.map(function (shot) { return shot.id; }));
    stash.selected.forEach(function (id) { if (!ids.has(id)) stash.selected.delete(id); });
    panel.querySelector(".aniplus-stash-count").textContent = stash.loading && !order.length ? "" : order.length + " 張";
    grid.textContent = "";
    if (!order.length) {
      var key = D.bindingLabel(settings.keyScreenshot);
      var empty = stashEl("li", "aniplus-stash-empty", stash.loading ? "讀取中" : "這一集還沒有截圖" + (key ? "，按 " + key + " 截圖" : ""));
      grid.appendChild(empty);
    }
    order.forEach(function (shot) {
      var at = D.formatTime(shot.time);
      var picked = stash.selected.has(shot.id);
      var card = stashEl("li", "aniplus-stash-card" + (picked ? " is-selected" : ""));
      /* 縮圖本身是按鈕：點了跳到那個時間，鍵盤也按得到。 */
      var seek = stashButton("", function () {
        var video = findVideo();
        if (video) { try { video.currentTime = Number(shot.time) || 0; } catch (e) { /* 播放器還沒準備好 */ } }
      }, "aniplus-stash-seek");
      seek.setAttribute("aria-label", "跳到 " + at);
      seek.title = "跳到 " + at;
      var img = stashEl("img");
      img.src = shot.dataUrl;
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      if (shot.width && shot.height) { img.width = shot.width; img.height = shot.height; }
      seek.appendChild(img);
      /* 勾選框外包一層 label 放大可點範圍，視覺上仍是小方塊。 */
      var pickBox = stashEl("label", "aniplus-stash-pick");
      var pick = stashEl("input");
      pick.type = "checkbox";
      pick.checked = picked;
      pick.setAttribute("aria-label", "選取 " + at);
      pick.addEventListener("change", function () {
        if (pick.checked) stash.selected.add(shot.id);
        else stash.selected.delete(shot.id);
        card.classList.toggle("is-selected", pick.checked);
        syncStashButtons();
      });
      pickBox.appendChild(pick);
      var meta = stashEl("div", "aniplus-stash-meta");
      var time = stashEl("span", "aniplus-stash-time", at);
      meta.appendChild(time);
      if (shot.kind === "cover") meta.appendChild(stashEl("span", "aniplus-stash-tag", "封面"));
      var save = stashButton("下載", function () { downloadStash([shot]); }, "aniplus-stash-one is-quiet");
      save.setAttribute("aria-label", "下載 " + at + " 這張");
      meta.appendChild(save);
      card.appendChild(seek);
      card.appendChild(pickBox);
      card.appendChild(meta);
      grid.appendChild(card);
    });
    grid.scrollTop = scrollTop;
    syncStashButtons(panel);
  }

  function syncStashButtons(target) {
    var panel = target || document.getElementById("aniplus-stash");
    if (!panel) return;
    var count = stash.selected.size;
    var total = stash.shots.length;
    panel.querySelector(".aniplus-stash-dl").disabled = !count || stash.busy;
    panel.querySelector(".aniplus-stash-del").disabled = !count || stash.busy;
    panel.querySelector(".aniplus-stash-dlall").disabled = !total || stash.busy;
    panel.querySelector(".aniplus-stash-all").textContent = count && count === total ? "取消全選" : "全選";
  }

  function toggleStashAll() {
    var all = stash.selected.size && stash.selected.size === stash.shots.length;
    stash.selected.clear();
    if (!all) stash.shots.forEach(function (shot) { stash.selected.add(shot.id); });
    renderStash();
  }

  async function loadStash() {
    var sn = stashSn();
    if (!stash.open || !sn) return;
    /* 換集或連續截圖時可能同時有好幾次讀取，只採用最後一次、而且還是同一集的結果。 */
    var seq = ++stash.seq;
    stash.loading = true;
    renderStash();
    var result = { ok: false, shots: [] };
    try { result = await browser.runtime.sendMessage({ type: "list-shots", sn: sn }); }
    catch (e) { result = { ok: false, shots: [] }; }
    if (seq !== stash.seq || sn !== stashSn() || !alive()) return;
    stash.loading = false;
    stash.shots = (result && result.shots) || [];
    renderStash();
    stashStatus(result && result.ok ? "" : "讀不到暫存區，請重新整理播放頁");
  }

  async function downloadStash(list) {
    if (!list.length || stash.busy) return;
    stash.busy = true;
    syncStashButtons();
    var failed = 0;
    /* 進度只在開始和結束各報一次，免得報讀軟體每張都念。 */
    stashStatus("下載中，共 " + list.length + " 張");
    for (var i = 0; i < list.length; i++) {
      var shot = list[i];
      var ok = false;
      try {
        var result = await browser.runtime.sendMessage({ type: "download", filename: D.shotFilename(shot, "jpg").path, dataUrl: shot.dataUrl });
        ok = Boolean(result && result.ok);
      } catch (e) { ok = false; }
      if (!ok) failed += 1;
    }
    stash.busy = false;
    syncStashButtons();
    stashStatus("已下載 " + (list.length - failed) + " 張" + (failed ? "，" + failed + " 張失敗" : "") + "。");
  }

  async function deleteStash() {
    var ids = Array.from(stash.selected);
    if (!ids.length || stash.busy) return;
    if (!confirm("要從暫存區刪除 " + ids.length + " 張截圖嗎？沒下載過的會一起消失，不能復原。")) return;
    var result = { ok: false };
    try { result = await browser.runtime.sendMessage({ type: "delete-shots", ids: ids }); }
    catch (e) { result = { ok: false }; }
    if (!result || !result.ok) { stashStatus("刪除失敗，請重試"); return; }
    stash.selected.clear();
    await loadStash();
    stashStatus("已刪除 " + ids.length + " 張。");
  }

  function toggleStash(force) {
    stash.open = typeof force === "boolean" ? force : !stash.open;
    if (stash.open && !stashSn()) {
      /* 不在播放頁（或網址沒有集數）就開完整暫存區。 */
      stash.open = false;
      syncStashToggle();
      openShots();
      return;
    }
    var panel = placeStash();
    syncStashToggle();
    if (stash.open && !panel) {
      /* 頁面還沒長出集數列表或播放器時，退回開完整暫存區。 */
      stash.open = false;
      syncStashToggle();
      openShots();
      return;
    }
    if (stash.open) {
      loadStash();
      var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      try { panel.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" }); } catch (e) { /* 略過 */ }
    }
  }

  async function capture(kind) {
    var video = findVideo();
    if (!video || !video.videoWidth) { toast("影片還沒準備好"); return; }
    /* 按下的那一刻就記下播放位置與截圖時間，之後的非同步不影響檔名。 */
    var shot = {
      id: Date.now() + "-" + Math.random().toString(16).slice(2),
      created: Date.now(),
      title: seriesKey(),
      sn: D.snFromUrl(location.href),
      time: video.currentTime || 0,
      href: location.href,
      kind: kind || "shot"
    };
    var canvas;
    try {
      canvas = drawVideoFrame(video);
      shot.dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    } catch (e) {
      toast("讀不到畫面。影片若是跨網域且沒有開放 CORS，瀏覽器會擋住截圖。");
      return;
    }
    shot.width = canvas.width;
    shot.height = canvas.height;
    var names = D.shotFilename(shot, "jpg");
    var saved = { ok: false };
    try { saved = await browser.runtime.sendMessage({ type: "save-shot", shot: shot }); }
    catch (e) { saved = { ok: false }; }
    if (!saved || !saved.ok) {
      /* 暫存失敗時不要讓這張不見，改成直接下載。 */
      await sendDownload(names, shot.dataUrl);
      toast("暫存區寫不進去，這張已改為直接下載");
      return;
    }
    if (settings.shotAutoDownload) await sendDownload(names, shot.dataUrl);
    if (stash.open) loadStash();
    var tail = saved.trimmed ? "。暫存區已滿，移除了最舊的 " + saved.trimmed + " 張" : "";
    /* 面板開著就看得到新的一張，不必再提示怎麼打開。 */
    var open = settings.keyShots && !stash.open ? "，按 " + D.bindingLabel(settings.keyShots) + " 開暫存區" : "";
    toast((kind === "cover" ? "已暫存封面 " : "已暫存截圖 ") + D.formatTime(shot.time) + open + tail);
  }

  function stopRecord(silent) {
    if (!record) return;
    var current = record;
    record = null;
    current.closed = true;
    if (current.timer) clearInterval(current.timer);
    if (current.recorder && current.recorder.state !== "inactive") current.recorder.stop();
    if (current.button) current.button.classList.remove("is-on");
    if (!silent && current.mode === "gif") finishGif(current);
  }

  async function finishGif(current) {
    if (!current.frames.length) { toast("沒有錄到畫面"); return; }
    var gif = GIF.encode(current.frames, current.width, current.height, Math.round(100 / current.fps));
    var blob = new Blob([gif], { type: "image/gif" });
    var dataUrl = await blobToDataUrl(blob);
    await sendDownload(mediaName("rec", "gif", current.startTime), dataUrl, blob);
    toast("GIF 已輸出");
  }

  function blobToDataUrl(blob) {
    return new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.readAsDataURL(blob);
    });
  }

  function mimeFor(format) {
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
    var list = format === "mp4"
      ? ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm"]
      : ["video/webm;codecs=vp9,opus", "video/webm", "video/mp4"];
    for (var i = 0; i < list.length; i++) if (MediaRecorder.isTypeSupported(list[i])) return list[i];
    return "";
  }

  async function startRecord() {
    if (record) { stopRecord(false); return; }
    var video = findVideo();
    if (!video || !video.videoWidth) { toast("影片還沒準備好"); return; }
    var format = settings.recordFormat;
    if (format === "gif") {
      record = { mode: "gif", frames: [], fps: Math.min(settings.recordFps, 10), width: 480, height: 270, started: Date.now(), closed: false };
    } else {
      var mime = mimeFor(format);
      if (!mime) { toast("這個 Firefox 沒有可用的錄影格式"); return; }
      if (format === "mp4" && mime.indexOf("mp4") < 0) toast("這個 Firefox 不能直接錄 MP4，已改存 WebM。");
      record = { mode: "media", mime: mime, started: Date.now(), closed: false };
    }
    var startTime = video.currentTime || 0;
    record.startTime = startTime;
    record.button = document.querySelector(".aniplus-ctl[data-aniplus='record']");
    if (record.button) record.button.classList.add("is-on");
    var width = format === "gif" ? 480 : Math.min(1280, settings.screenshotWidth);
    var height = format === "gif" ? 270 : Math.round(width * 9 / 16);
    var canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    var ctx = canvas.getContext("2d");
    record.width = width;
    record.height = height;
    var tainted = false;
    function sample() {
      if (!record || record.closed) return;
      var active = findVideo() || video;
      try {
        ctx.drawImage(active, 0, 0, width, height);
        if (settings.recordDanmaku && !tainted) paintDanmaku(ctx, active, true);
        if (settings.recordInfo) paintInfo(ctx, seriesKey(), D.formatTime(active.currentTime || 0));
        if (record.mode === "gif") {
          record.frames.push(ctx.getImageData(0, 0, width, height).data);
          if (record.frames.length > settings.recordMaxSeconds * record.fps) record.frames.shift();
        } else ctx.getImageData(0, 0, 1, 1);
      } catch (e) {
        tainted = true;
      }
      if (Date.now() - record.started > settings.recordMaxSeconds * 1000) stopRecord(false);
    }
    if (record.mode === "gif") {
      record.timer = setInterval(sample, Math.round(1000 / record.fps));
      toast("開始錄製 GIF，再按一次停止");
      return;
    }
    var stream;
    try {
      sample();
      stream = canvas.captureStream(settings.recordFps);
    } catch (e) {
      if (record.button) record.button.classList.remove("is-on");
      record = null;
      toast("無法建立錄影串流");
      return;
    }
    try {
      var captured = video.captureStream ? video.captureStream() : (video.mozCaptureStream ? video.mozCaptureStream() : null);
      if (captured) captured.getAudioTracks().forEach(function (track) { stream.addTrack(track); });
    } catch (e) { toast("這支影片讀不到音軌，會錄成無聲。"); }
    var chunks = [];
    var recorder;
    try { recorder = new MediaRecorder(stream, { mimeType: record.mime }); }
    catch (e) {
      if (record.button) record.button.classList.remove("is-on");
      record = null;
      toast("無法開始錄影");
      return;
    }
    recorder.ondataavailable = function (event) { if (event.data && event.data.size) chunks.push(event.data); };
    recorder.onstop = async function () {
      var blob = new Blob(chunks, { type: record && record.mime ? record.mime : recorder.mimeType });
      var ext = /mp4/.test(blob.type) ? "mp4" : "webm";
      var dataUrl = await blobToDataUrl(blob);
      await sendDownload(mediaName("rec", ext, startTime), dataUrl, blob);
      if (tainted) toast("畫面有跨網域限制，錄影可能是黑畫面。檔案已輸出。");
      else toast("錄影已輸出");
    };
    record.recorder = recorder;
    record.timer = setInterval(sample, 100);
    recorder.start(1000);
    toast("開始錄影，再按一次停止");
  }

  async function openPip() {
    var video = findVideo();
    if (!video) { toast("找不到影片"); return; }
    if (settings.pipDanmaku && globalThis.documentPictureInPicture && documentPictureInPicture.requestWindow) {
      try {
        var pipWin = await documentPictureInPicture.requestWindow({ width: 480, height: 270 });
        buildDocumentPip(pipWin);
        return;
      } catch (e) { /* 使用者取消時改試影片子母畫面 */ }
    }
    if (!video.requestPictureInPicture) {
      toast("此 Firefox 沒有子母畫面（Android 與 151 以前的桌面版沒有文件子母畫面）");
      return;
    }
    try {
      await video.requestPictureInPicture();
      if (settings.pipDanmaku) toast("系統子母畫面不能疊彈幕。桌面版 Firefox 151 以上才會用文件子母畫面。");
    } catch (e) { toast("無法開啟子母畫面"); }
  }

  function buildDocumentPip(pipWin) {
    var doc = pipWin.document;
    doc.title = "子母畫面";
    var style = doc.createElement("style");
    style.textContent = "html,body{margin:0;background:#000;height:100%}canvas{width:100%;height:calc(100% - 28px);display:block}input{width:100%;height:28px;margin:0}";
    doc.head.appendChild(style);
    var canvas = doc.createElement("canvas");
    var bar = doc.createElement("input");
    bar.type = "range";
    bar.min = "0";
    bar.step = "0.1";
    doc.body.appendChild(canvas);
    doc.body.appendChild(bar);
    var ctx = canvas.getContext("2d");
    var stop = false;
    function frame() {
      if (stop || pipWin.closed) return;
      var video = findVideo();
      if (video && video.videoWidth) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        try {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          if (settings.pipDanmaku) paintDanmaku(ctx, video, false);
        } catch (e) { /* 跨網域時子母畫面只留進度列 */ }
        bar.max = String(video.duration || 0);
        if (document.activeElement !== bar) bar.value = String(video.currentTime || 0);
      }
      if (video && video.requestVideoFrameCallback) video.requestVideoFrameCallback(frame);
      else pipWin.requestAnimationFrame(frame);
    }
    bar.addEventListener("input", function () {
      var video = findVideo();
      if (video) {
        try { video.currentTime = Number(bar.value); } catch (e) { /* 不允許跳轉 */ }
      }
    });
    pipWin.addEventListener("pagehide", function () { stop = true; });
    frame();
  }

  function openQr() {
    var old = document.getElementById("aniplus-qr");
    if (old) { old.remove(); return; }
    var wrap = document.createElement("div");
    wrap.id = "aniplus-qr";
    var title = document.createElement("p");
    title.textContent = "用動畫瘋 App 掃描此頁";
    var holder = document.createElement("div");
    try {
      var built = QR.toSvg(location.href);
      var svg = new DOMParser().parseFromString(built.svg, "image/svg+xml").documentElement;
      holder.appendChild(document.importNode(svg, true));
    } catch (e) {
      holder.textContent = "這個網址太長，沒辦法做成 QR Code。";
    }
    var close = document.createElement("button");
    close.type = "button";
    close.textContent = "關閉";
    close.addEventListener("click", function () { wrap.remove(); });
    wrap.appendChild(title);
    wrap.appendChild(holder);
    wrap.appendChild(close);
    (ensureHost() || document.body).appendChild(wrap);
  }

  async function loadDanmu(sn) {
    if (!sn) return [];
    try {
      var response = await fetch("https://ani.gamer.com.tw/ajax/danmuGet.php", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: "sn=" + encodeURIComponent(sn)
      });
      if (!response.ok) throw new Error(String(response.status));
      return D.normalizeDanmu(await response.text());
    } catch (e) {
      try {
        var proxied = await browser.runtime.sendMessage({ type: "proxy-danmu", sn: sn });
        if (proxied && proxied.ok) return D.normalizeDanmu(proxied.text);
      } catch (e2) { /* 沒有權限 */ }
      return [];
    }
  }

  function progressHolder() {
    var box = playerBox();
    var holder = box && box.querySelector(".vjs-progress-holder");
    return holder || document.querySelector(".vjs-progress-holder");
  }

  function episodeDuration(video) {
    if (!video || adMedia(video)) return 0;
    var duration = video.duration;
    if (!Number.isFinite(duration) || duration < 60) return 0;
    return duration;
  }

  async function renderTrajectory() {
    var holder = progressHolder();
    var video = findVideo();
    var duration = episodeDuration(video);
    var sn = D.snFromUrl(location.href) || "";
    if (!settings.enabled || !settings.trajectory || !isWatch() || !holder || !duration) return;
    var width = holder.clientWidth;
    if (width < 20) return;
    var key = sn + ":" + Math.round(duration) + ":" + Math.round(width);
    if (holder.dataset.aniplusHeat === key && holder.querySelector(".aniplus-heat")) return;
    holder.dataset.aniplusHeat = key;
    var items = await loadDanmu(sn);
    if (destroyed || !holder.isConnected || progressHolder() !== holder) return;
    if (Math.round(episodeDuration(findVideo()) || 0) !== Math.round(duration)) return;
    var times = items.map(function (item) { return item.time; }).filter(function (time) { return Number.isFinite(time); });
    holder.querySelectorAll(".aniplus-heat, .aniplus-foot").forEach(function (el) { el.remove(); });
    if (!times.length) return;
    var buckets = D.densityBuckets(times, duration, 10);
    var hot = D.highDensityMask(buckets);
    var canvas = document.createElement("canvas");
    canvas.className = "aniplus-heat";
    canvas.setAttribute("aria-hidden", "true");
    canvas.width = Math.round(width);
    canvas.height = 8;
    var ctx = canvas.getContext("2d");
    var max = 0;
    buckets.forEach(function (n) { if (n > max) max = n; });
    var slot = canvas.width / Math.max(1, buckets.length);
    buckets.forEach(function (n, index) {
      var h = max ? Math.max(1, Math.round(n / max * 8)) : 1;
      ctx.fillStyle = hot[index] ? "rgba(255,122,162,0.9)" : "rgba(126,182,255,0.55)";
      ctx.fillRect(Math.round(index * slot), 8 - h, Math.max(1, Math.round(slot)), h);
    });
    holder.insertBefore(canvas, holder.firstChild);
    D.parseFootprints(items).slice(0, 24).forEach(function (print) {
      if (print.seconds < 0 || print.seconds > duration) return;
      var tick = document.createElement("button");
      tick.type = "button";
      tick.className = "aniplus-foot";
      tick.title = (print.airborne ? "空降 " : "") + D.formatTime(print.seconds);
      tick.style.left = (print.seconds / duration * 100) + "%";
      tick.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        seekTo(print.seconds);
      });
      holder.appendChild(tick);
    });
  }

  function showDanmakuMenu(x, y, info, node) {
    var old = document.getElementById("aniplus-menu");
    if (old) old.remove();
    var menu = document.createElement("div");
    menu.id = "aniplus-menu";
    menu.style.left = Math.max(8, x) + "px";
    menu.style.top = Math.max(8, y) + "px";
    function item(label, fn) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", function (event) {
        event.stopPropagation();
        fn();
        menu.remove();
      });
      menu.appendChild(button);
    }
    if (info) {
      item("複製彈幕", function () {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(info.text).catch(function () {});
        toast("已複製");
      });
      item("屏蔽這則文字", function () {
        if (settings.blockedTexts.indexOf(info.text) < 0) settings.blockedTexts.push(info.text);
        saveSettings();
        applyDanmakuFilter();
      });
      if (info.user) {
        item("屏蔽使用者", function () {
          if (settings.blockedUsers.indexOf(info.user) < 0) settings.blockedUsers.push(info.user);
          saveSettings();
          applyDanmakuFilter();
        });
      }
      item("檢舉", function () {
        var report = document.querySelector("[data-action='report'], button[title*='檢舉'], a[title*='檢舉']");
        if (report) {
          try { report.click(); toast("已點擊網站的檢舉按鈕"); return; }
          catch (e) { /* 下面改複製 */ }
        }
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(info.text).catch(function () {});
        toast("找不到動畫瘋的檢舉按鈕，已改為複製內容");
      });
    }
    settings.jumpPoints.forEach(function (point) {
      item("跳到 " + point.label, function () { seekTo(point.seconds); });
    });
    item("跳過片頭", skipOp);
    document.body.appendChild(menu);
    setTimeout(function () {
      document.addEventListener("click", function once() {
        menu.remove();
        document.removeEventListener("click", once);
      });
    }, 0);
    if (node) node.classList.add("aniplus-picked");
  }

  function onContextMenu(event) {
    if (!settings.enabled || !isWatch()) return;
    var node = event.target && event.target.closest ? event.target.closest("[class*='danmu'], [class*='danmaku']") : null;
    if (node && node.closest && node.closest("#aniplus-root")) node = null;
    if (!node) return;
    event.preventDefault();
    event.stopPropagation();
    showDanmakuMenu(event.clientX, event.clientY, nodeInfo(node), node);
  }

  function toggleRecord() {
    if (record) stopRecord(false);
    else startRecord();
  }

  function goNextNow() {
    var next = D.pickNextEpisode(collectEpisodes(), D.snFromUrl(location.href));
    if (next) goNext(next);
    else toast("找不到下一集");
  }

  /* 頁面內快捷鍵與附加元件捷徑共用同一組動作。 */
  var ACTIONS = {
    keyScreenshot: function () { capture("shot"); },
    keyCover: function () { capture("cover"); },
    keyShots: function () { toggleStash(); },
    keyRecord: toggleRecord,
    keyPip: openPip,
    keyDanmaku: toggleDanmaku,
    keySkipOp: skipOp,
    keyNext: goNextNow
  };

  var COMMANDS = {
    "screenshot": "keyScreenshot",
    "cover": "keyCover",
    "open-shots": "keyShots",
    "record": "keyRecord",
    "toggle-danmaku": "keyDanmaku",
    "skip-op": "keySkipOp",
    "next-episode": "keyNext"
  };

  function onKeyDown(event) {
    if (!alive()) return;
    if (!settings.enabled || !isWatch() || event.repeat || event.isComposing) return;
    if (D.isTypingTarget(event.target)) return;
    var binding = D.bindingFromEvent(event);
    if (!binding) return;
    for (var i = 0; i < D.KEY_FIELDS.length; i++) {
      var field = D.KEY_FIELDS[i].key;
      if (settings[field] && settings[field] === binding) {
        /* 窗口捕獲階段先攔下，網站播放器不會再拿同一顆鍵做別的事。 */
        event.preventDefault();
        event.stopImmediatePropagation();
        ACTIONS[field]();
        return;
      }
    }
  }

  function onCommand(command) {
    if (!settings.enabled) return;
    var field = COMMANDS[command];
    if (!field) return;
    if (!isWatch()) { toast("請在播放頁使用"); return; }
    ACTIONS[field]();
  }

  function ensureHost() {
    var parent = playerBox() || (isWatch() ? document.body : null);
    if (!parent) return null;
    var host = document.getElementById("aniplus-host");
    if (!host) {
      host = document.createElement("div");
      host.id = "aniplus-host";
    }
    if (host.parentElement !== parent) parent.appendChild(host);
    root = host;
    return host;
  }

  function ctrlButton(id, title, fn) {
    var el = document.createElement("button");
    el.type = "button";
    el.className = "vjs-control vjs-button vjs-show-tip aniplus-ctl";
    el.title = title;
    el.setAttribute("aria-label", title);
    el.dataset.aniplus = id;
    var text = document.createElement("span");
    text.className = "vjs-control-text";
    text.textContent = title;
    el.appendChild(text);
    el.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      fn(el);
    });
    return el;
  }

  function closeMenus() {
    document.querySelectorAll("#aniplus-menu, .aniplus-bar-menu").forEach(function (el) { el.remove(); });
  }

  function openJumpMenu(anchor) {
    var old = anchor.querySelector(".aniplus-bar-menu");
    if (old) { old.remove(); return; }
    closeMenus();
    var menu = document.createElement("div");
    menu.className = "aniplus-bar-menu";
    function item(label, fn) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", function (event) {
        event.preventDefault();
        event.stopPropagation();
        fn();
        menu.remove();
      });
      menu.appendChild(button);
    }
    settings.jumpPoints.forEach(function (point) {
      item(point.label, function () { seekTo(point.seconds); });
    });
    item("記住片頭", function () {
      var video = findVideo();
      if (!video) return;
      settings.opBySeries[seriesKey()] = Math.round(video.currentTime || 0);
      settings.rememberOpBySeries = true;
      saveSettings();
      toast("已記住片頭 " + D.formatTime(video.currentTime || 0));
    });
    anchor.appendChild(menu);
  }

  function activeControlHost() {
    var box = playerBox();
    var bar = box && box.querySelector(".vjs-control-bar");
    if (!bar) bar = document.querySelector(".vjs-control-bar");
    if (!bar) return null;
    return bar.querySelector(".control-bar-rightbtn") || bar;
  }

  function refreshPlayerChrome() {
    var stale = document.querySelectorAll(".aniplus-ctl");
    if (!settings.enabled || !isWatch()) {
      stale.forEach(function (el) { el.remove(); });
      closeMenus();
      return;
    }
    var host = activeControlHost();
    if (!host) return;
    stale.forEach(function (el) { if (!host.contains(el)) el.remove(); });
    var specs = [
      ["shot", "截圖", "keyScreenshot", function () { capture("shot"); }],
      ["cover", "封面", "keyCover", function () { capture("cover"); }],
      ["shots", "截圖暫存區", "keyShots", function () { toggleStash(); }],
      ["record", "錄影", "keyRecord", toggleRecord],
      ["pip", "子母畫面", "keyPip", openPip],
      ["op", "跳過片頭", "keySkipOp", skipOp],
      ["jump", "時間跳躍", "", function (el) { openJumpMenu(el); }],
      ["qr", "QR Code", "", openQr]
    ];
    if (host.querySelector(".aniplus-ctl")) {
      /* 設定變了只更新提示文字，不重建按鈕。 */
      specs.forEach(function (spec) {
        var existing = host.querySelector(".aniplus-ctl[data-aniplus='" + spec[0] + "']");
        if (!existing) return;
        var title = spec[1] + (spec[2] ? keyHint(spec[2]) : "");
        /* 只有真的變了才寫。這裡在 MutationObserver 的回呼裡跑，每次寫 textContent
           都會換掉文字節點、再觸發一次回呼，無條件寫會無限循環把頁面卡死。 */
        if (existing.title !== title) existing.title = title;
        if (existing.getAttribute("aria-label") !== title) existing.setAttribute("aria-label", title);
        var text = existing.querySelector(".vjs-control-text");
        if (text && text.textContent !== title) text.textContent = title;
      });
      syncStashToggle();
      return;
    }
    var fs = host.querySelector(".vjs-fullscreen-control");
    var reversed = false;
    try { reversed = getComputedStyle(host).flexDirection.indexOf("reverse") >= 0; } catch (e) { reversed = false; }
    /* row-reverse 時全螢幕是第一個子節點、視覺上在最右。插在它下一個之前，按鈕就緊貼在全螢幕左邊。 */
    var ref = fs ? (reversed ? fs.nextSibling : fs) : null;
    specs.forEach(function (spec) {
      var el = ctrlButton(spec[0], spec[1] + (spec[2] ? keyHint(spec[2]) : ""), spec[3]);
      if (fs) host.insertBefore(el, ref);
      else host.appendChild(el);
    });
    syncStashToggle();
  }

  function syncStashToggle() {
    /* 控制列的暫存區按鈕顯示面板開著沒；同樣只在值不同時才寫。 */
    var pressed = stash.open ? "true" : "false";
    document.querySelectorAll(".aniplus-ctl[data-aniplus='shots']").forEach(function (button) {
      if (button.getAttribute("aria-pressed") !== pressed) button.setAttribute("aria-pressed", pressed);
      if (button.classList.contains("is-on") !== stash.open) button.classList.toggle("is-on", stash.open);
    });
  }

  function settingRow(labelText, control) {
    var row = document.createElement("div");
    row.className = "ani-setting-item ani-flex";
    var label = document.createElement("div");
    label.className = "ani-setting-label";
    var main = document.createElement("span");
    main.className = "ani-setting-label__mian";
    main.textContent = labelText;
    label.appendChild(main);
    var value = document.createElement("div");
    value.className = "ani-setting-value ani-set-flex-right";
    value.appendChild(control);
    row.appendChild(label);
    row.appendChild(value);
    return row;
  }

  function danmakuSection() {
    var tab = document.getElementById("ani-tab-content-2");
    if (!tab) return null;
    var marked = tab.querySelector("#danmu-show, #ani-size-range, #ani-opacity-range");
    if (marked && marked.closest) {
      var section = marked.closest(".ani-setting-section");
      if (section) return section;
    }
    return tab;
  }

  function readControl(box, name) {
    return box.querySelector("[data-aniplus-field='" + name + "']");
  }

  function mountDanmakuSettings() {
    var old = document.getElementById("aniplus-danmaku-settings");
    if (!settings.enabled || !isWatch()) {
      if (old) old.remove();
      return;
    }
    var section = danmakuSection();
    if (!section) return;
    if (old && section.contains(old)) {
      if (!old.contains(document.activeElement)) syncDanmakuFields(old);
      return;
    }
    if (old) old.remove();
    var box = document.createElement("div");
    box.id = "aniplus-danmaku-settings";

    var hover = document.createElement("input");
    hover.type = "checkbox";
    hover.dataset.aniplusField = "hoverPause";
    hover.addEventListener("change", function () {
      settings.hoverPause = hover.checked;
      applyAppearance();
      saveSettings();
    });
    var hoverWrap = document.createElement("div");
    hoverWrap.className = "ani-checkbox";
    var hoverLabel = document.createElement("label");
    hoverLabel.className = "ani-checkbox__label";
    var hoverFace = document.createElement("div");
    hoverFace.className = "ani-checkbox__button";
    hoverLabel.appendChild(hover);
    hoverLabel.appendChild(hoverFace);
    hoverWrap.appendChild(hoverLabel);
    box.appendChild(settingRow("滑過時暫停", hoverWrap));

    function numberField(name, label, min, max, step) {
      var input = document.createElement("input");
      input.type = "number";
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.className = "ani-input";
      input.dataset.aniplusField = name;
      input.addEventListener("change", function () {
        settings[name] = Number(input.value);
        applyAppearance();
        saveSettings();
      });
      box.appendChild(settingRow(label, input));
    }

    var font = document.createElement("input");
    font.type = "text";
    font.className = "ani-input";
    font.placeholder = "不填則不改";
    font.dataset.aniplusField = "danmakuFont";
    font.addEventListener("change", function () {
      settings.danmakuFont = font.value.trim();
      applyAppearance();
      saveSettings();
    });
    box.appendChild(settingRow("字型", font));
    numberField("danmakuSize", "字級（0 不改）", 0, 72, 1);
    numberField("danmakuOpacity", "不透明度（1 不改）", 0.15, 1, 0.05);
    numberField("danmakuShadow", "陰影", 0, 24, 1);
    numberField("danmakuOutline", "外框", 0, 12, 1);

    var keywords = document.createElement("textarea");
    keywords.className = "ani-input ani-input--keyword";
    keywords.rows = 3;
    keywords.placeholder = "一行一個，re: 開頭為正規表達式";
    keywords.dataset.aniplusField = "keywords";
    keywords.addEventListener("change", function () {
      settings.keywords = keywords.value.split(/\n/).map(function (line) { return line.trim(); }).filter(Boolean);
      saveSettings();
      applyDanmakuFilter();
    });
    box.appendChild(settingRow("過濾關鍵字", keywords));
    syncDanmakuFields(box);
    section.appendChild(box);
  }

  function syncDanmakuFields(box) {
    var hover = readControl(box, "hoverPause");
    if (hover) hover.checked = Boolean(settings.hoverPause);
    var font = readControl(box, "danmakuFont");
    if (font) font.value = settings.danmakuFont || "";
    ["danmakuSize", "danmakuOpacity", "danmakuShadow", "danmakuOutline"].forEach(function (name) {
      var input = readControl(box, name);
      if (input) input.value = String(settings[name]);
    });
    var keywords = readControl(box, "keywords");
    if (keywords) keywords.value = (settings.keywords || []).join("\n");
  }

  function mountChrome() {
    ensureHost();
    refreshPlayerChrome();
    mountDanmakuSettings();
    if (!settings.enabled || !settings.trajectory) {
      document.querySelectorAll(".aniplus-heat, .aniplus-foot").forEach(function (el) { el.remove(); });
    }
  }

  function placeHost() {
    ensureHost();
  }

  async function saveSettings() {
    settings = D.migrate(settings);
    try { await Store.save(settings); }
    catch (e) { toast("設定儲存失敗"); }
  }

  async function reloadSettings() {
    if (!alive()) return;
    try {
      var loaded = await Store.load();
      settings = loaded.settings;
    } catch (e) { settings = D.defaults(); }
    applyAppearance();
    if (!settings.nextEpisode) clearCountdown();
    mountChrome();
  }

  function refreshPlayerChromeSafe() {
    try { refreshPlayerChrome(); } catch (e) { /* 控制列還沒長出來 */ }
  }

  function scheduleRefresh() {
    if (destroyed) return;
    var href = location.href;
    if (href !== lastHref) {
      lastHref = href;
      navigating = false;
      /* 換集時取消還在等手勢的代按；暫存區改讀新的一集。 */
      clearResume();
      stash.selected.clear();
      stash.shots = [];
      stash.anchor = null;
      if (stash.open) loadStash();
      clearCountdown();
      var held = progressHolder();
      if (held) {
        delete held.dataset.aniplusHeat;
        delete held.dataset.aniplusHeatEmpty;
      }
      renderTrajectory();
      bootMediaSession();
    }
    try { bindVideo(findVideo()); } catch (e) { /* 播放器被換掉 */ }
    try { mountChrome(); } catch (e) { /* 控制列或設定區還沒長出來 */ }
    try { placeStash(); } catch (e) { /* 集數列表還沒長出來 */ }
    refreshPlayerChromeSafe();
    try { tickGuards(); } catch (e) { /* 分級或廣告節點消失 */ }
    applyAppearance();
    try { renderTrajectory(); } catch (e) { /* 進度條還沒有 */ }
  }

  function bootMediaSession() {
    try {
      if (!("mediaSession" in navigator) || !isWatch()) return;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: seriesKey(),
        artist: "巴哈姆特動畫瘋",
        album: "追番狐"
      });
    } catch (e) { /* 媒體工作階段不可用 */ }
  }

  async function focusComment(dataUrl) {
    var box = document.querySelector("textarea, [contenteditable='true']");
    if (box && box.focus) box.focus();
    toast(dataUrl ? "圖片已在擴充頁複製。若留言框是 Facebook，請在框裡貼上。" : "請在留言框貼上圖片");
  }

  /* Firefox MV3 事件頁閒置後會卸載，連線中的 runtime port 也會斷開。
     舊寫法把任何 disconnect 都當成「擴充功能重新載入」並 shutdown，
     一般使用時就會反覆跳出「請重新整理頁面」。
     只有 browser.runtime 真的失效時才是重新載入／停用；事件頁卸載則重連。 */
  function watchLifetime() {
    if (destroyed) return;
    var port;
    try {
      port = browser.runtime.connect({ name: "aniplus" });
    } catch (e) {
      shutdown(true);
      return;
    }
    port.onDisconnect.addListener(function () {
      if (!alive()) {
        shutdown(true);
        return;
      }
      watchLifetime();
    });
  }

  try {
    browser.runtime.onMessage.addListener(function (message) {
      if (!message || destroyed) return;
      if (message.type === "command") onCommand(message.command);
      if (message.type === "insert-image") focusComment(message.dataUrl);
      if (message.type === "subscribe-current") {
        var title = seriesKey();
        var sn = D.snFromUrl(location.href);
        settings.watchlist = (settings.watchlist || []).filter(function (item) {
          return D.normalizeTitle(item.title) !== D.normalizeTitle(title);
        });
        settings.watchlist.push({ title: title, lastSn: sn, href: location.href, seen: Boolean(sn) });
        saveSettings();
        toast("已加入訂閱：" + title);
      }
    });
    watchLifetime();
  } catch (e) {
    shutdown(true);
    return;
  }

  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("click", noteGateChoice, true);
  document.addEventListener("contextmenu", onContextMenu, true);
  document.addEventListener("fullscreenchange", placeHost);
  window.addEventListener("popstate", scheduleRefresh);
  window.addEventListener("hashchange", scheduleRefresh);
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) scheduleRefresh();
  });

  var observer = new MutationObserver(function (records) {
    if (destroyed) return;
    records.forEach(function (record) {
      Array.from(record.addedNodes || []).forEach(maybeHideNag);
    });
    scheduleRefresh();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  browser.storage.onChanged.addListener(function (changes, area) {
    if (!alive()) return;
    var keys = changes ? Object.keys(changes) : [];
    if (area === "local" && keys.length && keys.every(function (key) { return key === "aniplusSiteDark"; })) return;
    reloadSettings();
  });

  try {
    var colorScheme = window.matchMedia("(prefers-color-scheme: dark)");
    var onScheme = function () { if (alive() && settings.darkMode === "system") applyAppearance(); };
    if (colorScheme.addEventListener) colorScheme.addEventListener("change", onScheme);
    else if (colorScheme.addListener) colorScheme.addListener(onScheme);
  } catch (e) { /* 沒有 matchMedia 就維持淺色，除非使用者選深色 */ }

  locationTimer = setInterval(function () {
    if (!alive()) { clearInterval(locationTimer); return; }
    if (location.href !== lastHref) scheduleRefresh();
  }, 800);

  reloadSettings().then(function () {
    if (!document.body) return;
    mountChrome();
    scheduleRefresh();
    bootMediaSession();
    renderTrajectory();
    Array.from(document.querySelectorAll("[role='dialog'], .modal")).forEach(maybeHideNag);
  }).catch(function () {
    mountChrome();
  });
})();
