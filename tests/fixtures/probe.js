window.__clicks = { adult: 0, skip: 0 };
document.getElementById("adult").addEventListener("click", function () { window.__clicks.adult += 1; });
document.getElementById("adSkipButton").addEventListener("click", function () { window.__clicks.skip += 1; });
