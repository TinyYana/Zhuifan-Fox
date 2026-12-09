window.__clicks = { adult: 0, skip: 0, disagree: 0 };
/* 與 anime_player.js 相同：同意鈕只掛 onclick，不同意鈕不該被點到。 */
document.getElementById("adult").onclick = function () { window.__clicks.adult += 1; };
document.getElementById("not-adult").onclick = function () { window.__clicks.disagree += 1; };
document.getElementById("adSkipButton").addEventListener("click", function () { window.__clicks.skip += 1; });
