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
  /* 內容腳本的 click() 沒有使用者手勢。分級 promise resolve 之後網站才 play()，
     Firefox 會以 NotAllowedError 拒絕。暫時靜音時網站會把 ANIME_mute 寫成 true，
     所以必須立刻還原儲存值，並在第一次真正的使用者手勢時恢復聲音。 */
  var resumePlay = false;
  var resumeBusy = false;
  var muteSnap = null;
  var unmuteArmed = false;
  var unmuteHandler = null;
  var storageGuard = null;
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
      root.appendChild(el);
    }
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 4200);
  }

  function shutdown(showBanner) {
    destroyed = true;
    clearInterval(locationTimer);
    clearInterval(countdownTimer);
    if (record && record.stop) {
      try { record.stop(true); } catch (e) { /* 錄影收尾失敗就放掉 */ }
    }
    if (showBanner && document.body) {
      var banner = document.createElement("div");
      banner.className = "aniplus-reload-banner";
      banner.textContent = "動畫瘋·Plus 已重新載入，請重新整理頁面後繼續使用。";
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
    if (wired && D.shouldClickAgeGate({ enabled: settings.ageGate, gateVisible: true, attempts: tries })) {
      ageClicks.set(age, tries + 1);
      try { age.click(); } catch (e) { /* 分級按鈕已卸下 */ }
      resumePlay = true;
      tryResume(findVideo());
    }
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

  function readSiteMuteStorage() {
    try {
      return {
        mute: localStorage.getItem("ANIME_mute"),
        volume: localStorage.getItem("ANIME_volume")
      };
    } catch (e) {
      return { mute: null, volume: null };
    }
  }

  function writeSiteMuteStorage(snap) {
    if (!snap) return;
    try {
      if (snap.mute == null) localStorage.removeItem("ANIME_mute");
      else localStorage.setItem("ANIME_mute", snap.mute);
      if (snap.volume == null) localStorage.removeItem("ANIME_volume");
      else localStorage.setItem("ANIME_volume", snap.volume);
    } catch (e) { /* 無痕可能封鎖 */ }
  }

  function siteWantedMuted(snap) {
    return Boolean(snap && snap.mute === "true");
  }

  function autoplayAllowed() {
    try {
      if (typeof navigator.getAutoplayPolicy === "function") {
        return navigator.getAutoplayPolicy("mediaelement") === "allowed";
      }
    } catch (e) { /* 舊版沒有這個 API */ }
    return false;
  }

  function stopStorageGuard() {
    if (!storageGuard) return;
    try { storageGuard(); } catch (e) { /* 已卸下 */ }
    storageGuard = null;
  }

  function startStorageGuard(video, snap) {
    stopStorageGuard();
    function keep() { writeSiteMuteStorage(snap); }
    /* 網站在 volumechange 與 canplay 都會寫 ANIME_mute。 */
    video.addEventListener("volumechange", keep);
    video.addEventListener("canplay", keep);
    storageGuard = function () {
      video.removeEventListener("volumechange", keep);
      video.removeEventListener("canplay", keep);
    };
    keep();
  }

  function disarmUnmute() {
    if (!unmuteHandler) {
      unmuteArmed = false;
      return;
    }
    document.removeEventListener("pointerdown", unmuteHandler, true);
    document.removeEventListener("keydown", unmuteHandler, true);
    document.removeEventListener("touchstart", unmuteHandler, true);
    unmuteHandler = null;
    unmuteArmed = false;
  }

  function armUnmute(video, snap) {
    if (unmuteArmed || siteWantedMuted(snap)) return;
    disarmUnmute();
    unmuteArmed = true;
    function onActivate(event) {
      if (!event || !event.isTrusted) return;
      disarmUnmute();
      stopStorageGuard();
      try {
        if (snap && snap.volume != null) {
          var vol = Number(snap.volume);
          if (Number.isFinite(vol)) video.volume = vol;
        }
        video.muted = siteWantedMuted(snap);
      } catch (e) { /* 播放器已被換掉 */ }
      writeSiteMuteStorage(snap);
      if (video.paused) {
        var pending = video.play();
        if (pending && pending.catch) pending.catch(function () {});
      }
      muteSnap = null;
    }
    unmuteHandler = onActivate;
    /* 不用 once：非 trusted 事件也會觸發 listener，once 會先拆掉。trusted 時再自行卸下。 */
    document.addEventListener("pointerdown", onActivate, { capture: true, passive: true });
    document.addEventListener("keydown", onActivate, { capture: true, passive: true });
    document.addEventListener("touchstart", onActivate, { capture: true, passive: true });
  }

  function clearResume() {
    resumePlay = false;
    resumeBusy = false;
    stopStorageGuard();
    disarmUnmute();
    muteSnap = null;
  }

  function tryResume(video) {
    if (!resumePlay || !video || resumeBusy) return;
    if (!video.paused && video.currentTime > 0.25 && !adMedia(video) && video.duration > 60) {
      resumePlay = false;
      return;
    }
    if (autoplayAllowed() && video.muted && muteSnap && !siteWantedMuted(muteSnap)) {
      try { video.muted = false; } catch (e) { /* 略過 */ }
      writeSiteMuteStorage(muteSnap);
    }
    resumeBusy = true;
    var pending = video.play();
    if (!pending || !pending.then) {
      resumeBusy = false;
      return;
    }
    pending.then(function () {
      resumeBusy = false;
      if (!resumePlay) return;
      if (!video.paused && !adMedia(video) && video.duration > 60) resumePlay = false;
    }).catch(function (err) {
      if (!resumePlay || !err || err.name !== "NotAllowedError") {
        resumeBusy = false;
        return;
      }
      /* 政策已允許有聲播放時，絕不要改 muted；只再試 play。 */
      if (autoplayAllowed()) {
        resumeBusy = false;
        return;
      }
      if (!muteSnap) muteSnap = readSiteMuteStorage();
      if (video.muted && siteWantedMuted(muteSnap)) {
        resumeBusy = false;
        resumePlay = false;
        return;
      }
      startStorageGuard(video, muteSnap);
      try { video.muted = true; } catch (e) {
        resumeBusy = false;
        return;
      }
      writeSiteMuteStorage(muteSnap);
      var again = video.play();
      if (!again || !again.then) {
        resumeBusy = false;
        resumePlay = false;
        armUnmute(video, muteSnap);
        return;
      }
      again.then(function () {
        writeSiteMuteStorage(muteSnap);
        resumeBusy = false;
        resumePlay = false;
        armUnmute(video, muteSnap);
      }).catch(function () {
        stopStorageGuard();
        writeSiteMuteStorage(muteSnap);
        try { video.muted = siteWantedMuted(muteSnap); } catch (e2) { /* 略過 */ }
        resumeBusy = false;
        resumePlay = false;
      });
    });
  }

  function bindVideo(video) {
    if (!video || boundVideos.has(video)) return;
    boundVideos.add(video);
    video.addEventListener("ended", onEnded);
    video.addEventListener("loadedmetadata", function () {
      maybeAutostart(video);
      refreshPlayerChrome();
      tryResume(video);
    });
    video.addEventListener("durationchange", function () {
      var holder = progressHolder();
      if (holder) delete holder.dataset.aniplusHeat;
      tryResume(video);
      renderTrajectory();
    });
    video.addEventListener("emptied", function () { refreshPlayerChrome(); });
    maybeAutostart(video);
    tryResume(video);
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

  function drawFrame(video, includeDanmaku, includeInfo, withShadow) {
    var canvas = document.createElement("canvas");
    var width = settings.screenshotWidth;
    var height = settings.screenshotHeight;
    canvas.width = width;
    canvas.height = height;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(video, 0, 0, width, height);
    ctx.getImageData(0, 0, 1, 1);
    if (includeDanmaku) paintDanmaku(ctx, video, withShadow);
    if (includeInfo) paintInfo(ctx, seriesKey(), D.formatTime(video.currentTime || 0));
    return canvas;
  }

  function filename(kind, ext) {
    var sn = D.snFromUrl(location.href) || "sn";
    return D.sanitizeFilename(seriesKey()) + "_" + sn + "_" + D.formatTime(findVideo() ? findVideo().currentTime : 0).replace(/:/g, "-") + (kind ? ("_" + kind) : "") + "." + ext;
  }

  async function storeAndDownload(canvas, kind, auto) {
    var dataUrl = canvas.toDataURL("image/jpeg", 0.86);
    var shot = {
      id: Date.now() + "-" + Math.random().toString(16).slice(2),
      created: Date.now(),
      title: seriesKey(),
      sn: D.snFromUrl(location.href),
      time: findVideo() ? findVideo().currentTime : 0,
      href: location.href,
      kind: kind,
      dataUrl: dataUrl
    };
    try { await browser.runtime.sendMessage({ type: "save-shot", shot: shot }); }
    catch (e) { toast("預覽存不起來，仍會嘗試下載"); }
    renderThumbs();
    if (auto || settings.shotAutoDownload) {
      var result = { ok: false };
      try { result = await browser.runtime.sendMessage({ type: "download", filename: filename(kind, "jpg"), dataUrl: dataUrl }); }
      catch (e) { result = { ok: false }; }
      if (!result || !result.ok) {
        var link = document.createElement("a");
        link.href = dataUrl;
        link.download = filename(kind, "jpg");
        link.click();
      }
    }
    toast(kind === "cover" ? "已擷取封面" : "已截圖");
  }

  async function capture(kind) {
    var video = findVideo();
    if (!video || !video.videoWidth) { toast("影片還沒準備好"); return; }
    try {
      var canvas = drawFrame(video, kind !== "cover" && settings.shotDanmaku, kind !== "cover" && settings.shotInfo, false);
      await storeAndDownload(canvas, kind || "shot", true);
    } catch (e) {
      toast("讀不到畫面。影片若是跨網域且沒有開放 CORS，瀏覽器會擋住截圖。");
    }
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
    var sent = { ok: false };
    try { sent = await browser.runtime.sendMessage({ type: "download", filename: filename("rec", "gif"), dataUrl: dataUrl }); }
    catch (e) { sent = { ok: false }; }
    if (!sent || !sent.ok) {
      var link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = filename("rec", "gif");
      link.click();
    }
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
      record = null;
      toast("無法開始錄影");
      return;
    }
    recorder.ondataavailable = function (event) { if (event.data && event.data.size) chunks.push(event.data); };
    recorder.onstop = async function () {
      var blob = new Blob(chunks, { type: record && record.mime ? record.mime : recorder.mimeType });
      var ext = /mp4/.test(blob.type) ? "mp4" : "webm";
      var dataUrl = await blobToDataUrl(blob);
      var sent = { ok: false };
      try { sent = await browser.runtime.sendMessage({ type: "download", filename: filename("rec", ext), dataUrl: dataUrl }); }
      catch (e) { sent = { ok: false }; }
      if (!sent || !sent.ok) {
        var link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = filename("rec", ext);
        link.click();
      }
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

  async function renderThumbs() {
    var mount = document.getElementById("aniplus-thumbs");
    if (!mount || !alive()) return;
    mount.textContent = "";
    var response = { shots: [] };
    try { response = await browser.runtime.sendMessage({ type: "list-shots" }); }
    catch (e) { return; }
    var shots = (response && response.shots ? response.shots : []).filter(function (shot) {
      return !shot.sn || shot.sn === D.snFromUrl(location.href);
    }).slice(-8);
    shots.forEach(function (shot) {
      var img = document.createElement("img");
      img.src = shot.dataUrl;
      img.alt = shot.kind || "截圖";
      img.addEventListener("click", function () {
        if (shot.href && shot.href !== location.href) location.assign(shot.href);
        else if (Number.isFinite(shot.time)) seekTo(shot.time);
      });
      mount.appendChild(img);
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

  function onKeyDown(event) {
    if (!settings.enabled || !isWatch() || event.repeat) return;
    if (D.isTypingTarget(event.target)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    var code = event.code || "";
    if (code && code === settings.keyScreenshot && code === settings.keyDanmaku) return;
    if (code && code === settings.keyScreenshot) { event.preventDefault(); capture("shot"); }
    else if (code && code === settings.keyDanmaku) { event.preventDefault(); toggleDanmaku(); }
    else if (code && code === settings.keySkipOp) { event.preventDefault(); skipOp(); }
    else if (code && code === settings.keyNext) {
      event.preventDefault();
      var next = D.pickNextEpisode(collectEpisodes(), D.snFromUrl(location.href));
      if (next) goNext(next);
      else toast("找不到下一集");
    }
  }

  function onCommand(command) {
    if (command === "screenshot") capture("shot");
    else if (command === "toggle-danmaku") toggleDanmaku();
    else if (command === "skip-op") skipOp();
    else if (command === "next-episode") {
      var next = D.pickNextEpisode(collectEpisodes(), D.snFromUrl(location.href));
      if (next) goNext(next);
      else toast("找不到下一集");
    }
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
    if (host.querySelector(".aniplus-ctl")) return;
    var specs = [
      ["shot", "截圖", function () { capture("shot"); }],
      ["cover", "封面", function () { capture("cover"); }],
      ["record", "錄影", function (el) {
        if (record) stopRecord(false);
        else startRecord();
        el.classList.toggle("is-on", Boolean(record));
        if (record) record.button = el;
      }],
      ["pip", "子母畫面", openPip],
      ["op", "跳過片頭", skipOp],
      ["jump", "時間跳躍", function (el) { openJumpMenu(el); }],
      ["qr", "QR Code", openQr]
    ];
    var fs = host.querySelector(".vjs-fullscreen-control");
    var reversed = false;
    try { reversed = getComputedStyle(host).flexDirection.indexOf("reverse") >= 0; } catch (e) { reversed = false; }
    /* row-reverse 時全螢幕是第一個子節點、視覺上在最右。插在它下一個之前，按鈕就緊貼在全螢幕左邊。 */
    var ref = fs ? (reversed ? fs.nextSibling : fs) : null;
    specs.forEach(function (spec) {
      var el = ctrlButton(spec[0], spec[1], spec[2]);
      if (fs) host.insertBefore(el, ref);
      else host.appendChild(el);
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
      /* 換集不沿用上一集的暫時靜音／恢復播放旗標。 */
      clearResume();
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
        album: "動畫瘋·Plus"
      });
    } catch (e) { /* 媒體工作階段不可用 */ }
  }

  async function focusComment(dataUrl) {
    var box = document.querySelector("textarea, [contenteditable='true']");
    if (box && box.focus) box.focus();
    toast(dataUrl ? "圖片已在擴充頁複製。若留言框是 Facebook，請在框裡貼上。" : "請在留言框貼上圖片");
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
    var port = browser.runtime.connect({ name: "aniplus" });
    port.onDisconnect.addListener(function () { shutdown(true); });
  } catch (e) {
    shutdown(true);
    return;
  }

  document.addEventListener("keydown", onKeyDown, true);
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
