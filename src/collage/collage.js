var canvas = document.getElementById("board");
var ctx = canvas.getContext("2d");
var items = [];
var selected = null;
var drag = null;
var tile = false;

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

function loadImage(src) {
  return new Promise(function (resolve, reject) {
    var img = new Image();
    img.onload = function () { resolve(img); };
    img.onerror = function () { reject(new Error("image")); };
    img.src = src;
  });
}

function starPath(g, x, y, r) {
  g.beginPath();
  for (var i = 0; i < 10; i++) {
    var radius = i % 2 ? r * 0.45 : r;
    var angle = -Math.PI / 2 + i * Math.PI / 5;
    var px = x + Math.cos(angle) * radius;
    var py = y + Math.sin(angle) * radius;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
}

function draw() {
  ctx.fillStyle = "#111018";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (tile) {
    var images = items.filter(function (item) { return item.type === "image"; });
    if (images[0]) {
      var img = images[0].image;
      for (var y = 0; y < canvas.height; y += img.height / 4) {
        for (var x = 0; x < canvas.width; x += img.width / 4) ctx.drawImage(img, x, y, img.width / 4, img.height / 4);
      }
    }
  }
  items.forEach(function (item) {
    ctx.save();
    if (item === selected) {
      ctx.strokeStyle = "#ff8fb3";
      ctx.strokeRect(item.x - 2, item.y - 2, item.w + 4, item.h + 4);
    }
    if (item.type === "image" && !tile) ctx.drawImage(item.image, item.x, item.y, item.w, item.h);
    if (item.type === "text") {
      ctx.fillStyle = item.color;
      ctx.font = item.h + "px sans-serif";
      ctx.fillText(item.text, item.x, item.y + item.h);
    }
    if (item.type === "circle" || item.type === "triangle" || item.type === "star") {
      ctx.fillStyle = item.color;
      if (item.type === "circle") {
        ctx.beginPath();
        ctx.arc(item.x + item.w / 2, item.y + item.h / 2, Math.min(item.w, item.h) / 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (item.type === "triangle") {
        ctx.beginPath();
        ctx.moveTo(item.x + item.w / 2, item.y);
        ctx.lineTo(item.x + item.w, item.y + item.h);
        ctx.lineTo(item.x, item.y + item.h);
        ctx.closePath();
        ctx.fill();
      } else {
        starPath(ctx, item.x + item.w / 2, item.y + item.h / 2, Math.min(item.w, item.h) / 2);
        ctx.fill();
      }
    }
    ctx.restore();
  });
}

function hit(x, y) {
  for (var i = items.length - 1; i >= 0; i--) {
    var item = items[i];
    if (x >= item.x && y >= item.y && x <= item.x + item.w && y <= item.y + item.h) return item;
  }
  return null;
}

canvas.addEventListener("pointerdown", function (event) {
  var rect = canvas.getBoundingClientRect();
  var x = (event.clientX - rect.left) * canvas.width / rect.width;
  var y = (event.clientY - rect.top) * canvas.height / rect.height;
  selected = hit(x, y);
  if (!selected) { draw(); return; }
  drag = { dx: x - selected.x, dy: y - selected.y };
  if (selected.type === "text" && event.detail === 2) {
    var next = window.prompt("文字", selected.text);
    if (next != null) selected.text = next.slice(0, 80);
  }
  draw();
});

canvas.addEventListener("pointermove", function (event) {
  if (!drag || !selected) return;
  var rect = canvas.getBoundingClientRect();
  var x = (event.clientX - rect.left) * canvas.width / rect.width;
  var y = (event.clientY - rect.top) * canvas.height / rect.height;
  selected.x = x - drag.dx;
  selected.y = y - drag.dy;
  draw();
});

canvas.addEventListener("pointerup", function () { drag = null; });

function addShape(type) {
  items.push({ type: type, x: 80, y: 80, w: 80, h: 80, color: "#ff8fb3" });
  selected = items[items.length - 1];
  draw();
}

function tool(label, fn) {
  var button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", fn);
  document.getElementById("tools").appendChild(button);
}

tool("文字", function () {
  items.push({ type: "text", text: "文字", x: 40, y: 40, w: 180, h: 36, color: "#ffffff" });
  selected = items[items.length - 1];
  draw();
});
tool("圓形", function () { addShape("circle"); });
tool("三角形", function () { addShape("triangle"); });
tool("星形", function () { addShape("star"); });
tool("滿版拼貼", function () { tile = !tile; draw(); });
tool("刪除選取", function () {
  items = items.filter(function (item) { return item !== selected; });
  selected = null;
  draw();
});

function exportCanvas(type, quality) {
  return new Promise(function (resolve) {
    canvas.toBlob(resolve, type, quality);
  });
}

tool("匯出 JPG", async function () {
  var blob = await exportCanvas("image/jpeg", 0.92);
  download(blob, "zhuifan-fox-collage.jpg");
});
tool("匯出 PNG", async function () {
  var blob = await exportCanvas("image/png");
  download(blob, "aniplus-collage.png");
});
tool("複製圖片", async function () {
  var blob = await exportCanvas("image/png");
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    flash("已複製");
  } catch (e) {
    download(blob, "aniplus-collage.png");
    flash("複製被瀏覽器拒絕，已改為下載");
  }
});
tool("插入留言板", async function () {
  var blob = await exportCanvas("image/jpeg", 0.9);
  var dataUrl = await blobToData(blob);
  try { await navigator.clipboard.write([new ClipboardItem({ "image/jpeg": blob })]); } catch (e) { /* 仍嘗試通知分頁 */ }
  var tabs = await browser.tabs.query({ url: "https://ani.gamer.com.tw/*" });
  if (!tabs.length) { flash("沒有開啟中的動畫瘋分頁"); return; }
  try {
    await browser.tabs.sendMessage(tabs[0].id, { type: "insert-image", dataUrl: dataUrl });
    flash("已請播放頁聚焦留言框。Facebook 留言需手動貼上。");
  } catch (e) { flash("播放頁還沒套用擴充功能，圖片已複製或可改按匯出。"); }
});

function download(blob, name) {
  var link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
}

function blobToData(blob) {
  return new Promise(function (resolve) {
    var reader = new FileReader();
    reader.onload = function () { resolve(reader.result); };
    reader.readAsDataURL(blob);
  });
}

function flash(text) {
  var note = document.getElementById("note");
  if (!note) {
    note = document.createElement("p");
    note.id = "note";
    document.querySelector("header").appendChild(note);
  }
  note.textContent = text;
}

async function init() {
  draw();
  var shots = [];
  try {
    var db = await idb();
    shots = await new Promise(function (resolve, reject) {
      var tx = db.transaction("shots", "readonly");
      var req = tx.objectStore("shots").getAll();
      req.onsuccess = function () { resolve(req.result || []); };
      req.onerror = function () { reject(req.error); };
    });
  } catch (e) { shots = []; }
  var aside = document.getElementById("shots");
  if (!shots.length) aside.textContent = "還沒有截圖。請先在播放頁截圖。";
  shots.sort(function (a, b) { return b.created - a.created; }).forEach(function (shot) {
    var img = document.createElement("img");
    img.loading = "lazy";
    img.decoding = "async";
    img.src = shot.dataUrl;
    img.alt = shot.title || "截圖";
    img.addEventListener("click", async function () {
      var image = await loadImage(shot.dataUrl);
      /* 照截圖原本的比例放進來，非 16:9 的不會被拉扁。 */
      var ratio = image.naturalWidth && image.naturalHeight ? image.naturalHeight / image.naturalWidth : 9 / 16;
      items.push({ type: "image", image: image, x: 40 + items.length * 12, y: 40, w: 320, h: Math.round(320 * ratio) });
      selected = items[items.length - 1];
      draw();
    });
    aside.appendChild(img);
  });
}

init();
