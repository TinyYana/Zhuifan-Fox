# 開發說明

## 指令

```bash
npm install
npm test                    # node --test tests/*.test.js
npm run lint                # web-ext lint
npm run build               # web-ext build，產出在 dist/
node tests/firefox-harness.mjs
FIREFOX_BIN=/path/to/firefox python3 tests/firefox_extension.py
```

- `tests/*.test.js` 測純函式：設定遷移、分級代按次數、接續下一集與片頭的判斷、關鍵字、快捷鍵衝突、彈幕密度、訂閱、同步配額、QR Code、GIF 檔頭。
- `tests/firefox-harness.mjs` 用 Playwright 的 Firefox 打開 `tests/fixtures/player.html` 這個模擬播放頁，載入真正的內容腳本。它只驗證腳本邏輯，不代表在真實動畫瘋網站上的行為。
- `tests/firefox_extension.py` 用正式版 Firefox 安裝打包好的 xpi，打開彈出頁和真實網站。
- `tests/mute-autoplay-measure.mjs` 用有畫面的 Firefox 量測不同自動播放設定下的靜音行為，當初用來找開頭靜音的原因。

`tests/`、`docs/`、`node_modules/` 不會打進 xpi，排除清單在 `web-ext-config.mjs`。`dist/` 不提交。

程式裡的 `aniplus` 前綴（CSS class、IndexedDB 名稱、選單與鬧鐘 ID、`AniPlus*` 全域物件）是改名成追番狐之前留下的內部名稱，使用者看不到，所以沒有跟著改。

## 結構

| 路徑 | 內容 |
| --- | --- |
| `src/content/main.js` | 播放頁的內容腳本：控制列按鈕、彈幕、截圖、錄影、子母畫面、頁內截圖暫存區 |
| `src/content/fb.js` | Facebook 留言外掛的深色樣式 |
| `src/background.js` | 事件頁：快捷鍵、右鍵選單、下載、截圖暫存區、本季訂閱檢查 |
| `src/lib/decisions.js` | 不碰 DOM 的判斷邏輯，單元測試主要測這裡 |
| `src/lib/store.js` | 設定讀寫、遷移與 sync／local 分流 |
| `src/popup/`、`src/options/`、`src/shots/`、`src/collage/` | 工具列彈出頁、設定頁、完整截圖暫存區頁、圖像融合頁 |

## Firefox 上的實作取捨

| 項目 | 做法 |
| --- | --- |
| 背景 | `background.scripts` 事件頁，不用 service worker。 |
| API | 直接用 `browser.*` 的 Promise。`src/lib/browser.js` 只在沒有 `browser` 時把 `chrome` 掛上。 |
| 網站權限 | MV3 的主機權限在 Firefox 是選用的，第一次使用要在彈出頁按允許。 |
| 子母畫面 | 有 Document Picture-in-Picture（Firefox 151+）就把彈幕畫進浮動視窗，否則用 `HTMLVideoElement.requestPictureInPicture()`。 |
| 儲存 | 小開關放 `storage.sync`；關鍵字、訂閱、時間跳躍、屏蔽名單放 `storage.local`。同步失敗時整包改存本機。本季檢查狀態優先放 `storage.session`，不支援時寫 local 鏡像。分級是否已同意放頁面的 `sessionStorage`。 |
| 分級代按 | 內容腳本的 `click()` 不算使用者手勢，Firefox 會擋接著發生的有聲播放。所以只在 Firefox 已允許有聲播放時代按；否則等使用者第一次點頁面或按鍵再代按，不改成靜音。 |
| 換集 | 網址變了、`<video>` 被換掉、從往返快取回來都會重新綁定，不會重複加按鈕。 |
| 廣告 | 只代按網站自己的「跳過廣告」按鈕、隱藏擋廣告警告文字；不使用 `declarativeNetRequest`，不改網路請求。 |
| 截圖 | 只畫 `<video>` 本身到畫布。畫布被跨網域影片污染時只顯示提示。 |

## 還沒在真實網站上核對的部分

雲端測試環境連不到動畫瘋，或卡在 Cloudflare 驗證與地區限制，所以下面這些目前只用模擬頁面和純函式驗證：

- 分級提示、廣告、VIP 試看與登入牆的實際頁面結構
- `ajax/danmuGet.php` 目前回傳的欄位（程式接受陣列或物件，以及 `text`／`msg`／`content` 與 `time`／`userid`）
- 首頁週期表是否仍有 `sn=` 連結（沒有的話訂閱檢查會回報讀不到，不會亂通知）
- 飛過畫面的彈幕在深色模式下的顏色
