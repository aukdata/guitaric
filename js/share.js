/* ===== share links: send songs to another device (link, QR codes, camera, Quest) ===== */
// the link itself carries the songs (songio.js), so nothing is stored anywhere and nothing costs money.
// A link too long for one easy-to-read QR code is split into several codes, each also a link:
// <app URL>#q=<set id>.<part>.<parts>.<piece of the #s= data>. The app's camera reader collects them,
// and opening one with the phone's own camera opens the reader to pick up the rest.

const QUEST_SEND = "https://www.oculus.com/open_url/?url=";
const onQuest = /OculusBrowser|Quest/.test(navigator.userAgent);
const QR_ONE = 1000;   // a link up to this long goes into one QR code
const QR_PIECE = 600;  // otherwise each code carries this much of the data
const QR_STEP_MS = 900;
let shareLink = "", shareName = "", shareCodes = [], shareAt = 0, shareTimer = 0;

function qrSvg(text) {
  const qr = qrcode(0, "L"); qr.addData(text, "Byte"); qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
}
// the QR codes' texts for a share link
function qrTexts(link) {
  if (link.length <= QR_ONE) return [link];
  const base = link.slice(0, link.indexOf("#")), data = link.slice(link.indexOf("#s=") + 3);
  let h = 0; for (let i = 0; i < data.length; i++) h = (h * 31 + data.charCodeAt(i)) >>> 0;
  const id = h.toString(36), n = Math.ceil(data.length / QR_PIECE);
  return Array.from({ length: n }, (_, i) => `${base}#q=${id}.${i + 1}.${n}.${data.slice(i * QR_PIECE, (i + 1) * QR_PIECE)}`);
}

function showCode(i) {
  shareAt = (i + shareCodes.length) % shareCodes.length;
  $("shareQr").innerHTML = shareCodes[shareAt];
  $("shareQrAt").textContent = `${shareAt + 1} / ${shareCodes.length}`;
}
function playCodes(on) {
  clearInterval(shareTimer); shareTimer = 0;
  if (on) shareTimer = setInterval(() => showCode(shareAt + 1), QR_STEP_MS);
  const b = $("shareQrPlay"), label = on ? "一時停止" : "自動で切り替え";
  setIcon(b, on ? "pause" : "play"); b.title = label; b.setAttribute("aria-label", label);
}

async function openShare(songs, name) {
  shareName = name; shareLink = ""; shareCodes = [];
  $("shareTitle").textContent = name;
  $("shareMsg").textContent = "";
  $("shareQr").replaceChildren();
  $("shareQrNav").hidden = true;
  $("shareNative").hidden = !navigator.share;
  $("shareQuest").hidden = onQuest;
  $("shareDlg").showModal();
  try { shareLink = await songsToLink(songs); } catch (e) { $("shareMsg").textContent = "リンクを作れませんでした"; return; }
  if (typeof qrcode !== "function") return;
  try { shareCodes = qrTexts(shareLink).map(qrSvg); } catch (e) { shareCodes = []; }
  if (!shareCodes.length) return;
  showCode(0);
  // several codes take turns, so the camera reader picks them all up
  $("shareQrNav").hidden = shareCodes.length < 2;
  if (shareCodes.length > 1) playCodes(true);
}
$("shareDlg").addEventListener("close", () => playCodes(false));
$("shareQrPrev").addEventListener("click", () => { playCodes(false); showCode(shareAt - 1); });
$("shareQrNext").addEventListener("click", () => { playCodes(false); showCode(shareAt + 1); });
$("shareQrPlay").addEventListener("click", () => playCodes(!shareTimer));

$("shareCopy").addEventListener("click", async () => {
  if (!shareLink) return;
  try { await navigator.clipboard.writeText(shareLink); $("shareMsg").textContent = "コピーしました"; }
  catch (e) { $("shareMsg").textContent = "コピーできませんでした"; }
});
$("shareNative").addEventListener("click", async () => {
  if (!shareLink) return;
  try { await navigator.share({ title: shareName, url: shareLink }); } catch (e) { /* closed without sharing */ }
});
$("shareQuest").addEventListener("click", () => {
  if (shareLink) window.open(QUEST_SEND + encodeURIComponent(shareLink), "_blank", "noopener");
});

/* ----- receiving ----- */
async function importFromLink(link) {
  const r = await addSongLink(link);
  if (!r) return false;
  // a link opened while the reader waits for more codes (e.g. the last code opened by the phone's own camera)
  if ($("scanDlg").open) $("scanDlg").close();
  showView("songs");
  if (r.added.length) renderSongList();
  $("eFileMsg").textContent = importMessage(r);
  return true;
}
const cleanHash = () => history.replaceState(null, "", location.pathname + location.search + "#songs");

// split codes collected so far (kept in this browser, so the phone's own camera can open them one by one)
const PARTS_KEY = "guitaric.qrParts";
let qrParts = null;
try { qrParts = JSON.parse(localStorage.getItem(PARTS_KEY) || "null"); } catch (e) {}
if (qrParts && Date.now() - qrParts.t > 3600e3) qrParts = null;

// takes one scanned or opened text; true when it finished an import
async function takeCode(text) {
  const q = /#q=([0-9a-z]+)\.(\d+)\.(\d+)\.([A-Za-z0-9_-]+)/.exec(text);
  if (!q) return /#s=/.test(text) && importFromLink(text);
  const [, id, i, n, piece] = q;
  if (!qrParts || qrParts.id !== id) qrParts = { id, n: +n, parts: {} };
  qrParts.parts[i] = piece; qrParts.t = Date.now();
  try { localStorage.setItem(PARTS_KEY, JSON.stringify(qrParts)); } catch (e) {}
  showParts();
  if (Object.keys(qrParts.parts).length < qrParts.n) return false;
  const data = Array.from({ length: qrParts.n }, (_, k) => qrParts.parts[k + 1]).join("");
  qrParts = null; try { localStorage.removeItem(PARTS_KEY); } catch (e) {}
  return importFromLink("#s=" + data);
}
function showParts() {
  const box = $("scanParts");
  if (!qrParts) { box.replaceChildren(); return; }
  const got = Object.keys(qrParts.parts).length, dots = [];
  for (let k = 1; k <= qrParts.n; k++) {
    const d = document.createElement("span"); d.className = "scan-part" + (qrParts.parts[k] ? " got" : ""); dots.push(d);
  }
  const t = document.createElement("span"); t.className = "scan-count"; t.textContent = `${got} / ${qrParts.n}`;
  box.replaceChildren(t, ...dots);
}

/* ----- camera reader ----- */
// the browser's own QR reader where there is one (Chrome on Android / Mac), else jsQR (loaded when needed)
let scanStream = null, scanLoop = 0, detector = null;
function loadScript(src) {
  return new Promise((ok, fail) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = fail; document.head.append(s); });
}
async function qrReader() {
  if ("BarcodeDetector" in window) {
    try {
      if ((await BarcodeDetector.getSupportedFormats()).includes("qr_code")) {
        detector = detector || new BarcodeDetector({ formats: ["qr_code"] });
        return async v => (await detector.detect(v)).map(c => c.rawValue);
      }
    } catch (e) {}
  }
  if (typeof jsQR !== "function") await loadScript("js/vendor/jsqr.js");
  const cv = document.createElement("canvas"), ctx = cv.getContext("2d", { willReadFrequently: true });
  return async v => {
    const k = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
    cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k);
    ctx.drawImage(v, 0, 0, cv.width, cv.height);
    const r = jsQR(ctx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: "dontInvert" });
    return r ? [r.data] : [];
  };
}
async function openScanner() {
  const dlg = $("scanDlg"), video = $("scanVideo");
  $("scanMsg").textContent = "";
  showParts();
  if (!dlg.open) dlg.showModal();
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  } catch (e) { $("scanMsg").textContent = "カメラを使えません"; return; }
  if (!dlg.open) { stopScanner(); return; }
  video.srcObject = scanStream; await video.play().catch(() => {});
  let read;
  try { read = await qrReader(); } catch (e) { $("scanMsg").textContent = "QRコードを読めません"; return; }
  const id = ++scanLoop;
  let last = "";
  while (id === scanLoop && dlg.open) {
    if (video.readyState >= 2) {
      let texts = [];
      try { texts = await read(video); } catch (e) {}
      for (const t of texts) {
        if (t === last) continue;
        last = t;
        if (await takeCode(t)) { dlg.close(); return; }
        if (!/#[sq]=/.test(t)) $("scanMsg").textContent = "Guitaricの QRコードではありません";
      }
    }
    await new Promise(r => setTimeout(r, 120));
  }
}
function stopScanner() {
  scanLoop++;
  if (scanStream) scanStream.getTracks().forEach(t => t.stop());
  scanStream = null; $("scanVideo").srcObject = null;
}
$("scanDlg").addEventListener("close", stopScanner);

async function pasteLink() {
  let text = "";
  try { text = await navigator.clipboard.readText(); } catch (e) {}
  if (!/#[sq]=/.test(text)) text = prompt("共有リンク") || "";
  if (!text) return;
  if (!/#[sq]=/.test(text)) { $("eFileMsg").textContent = "共有リンクではありません"; return; }
  if (!(await takeCode(text))) openScanner();
}

// opening a share link (#s=...) or one of several QR codes (#q=...)
async function takeHash() {
  const h = location.hash;
  if (!/^#[sq]=/.test(h)) return false;
  cleanHash();
  if (!(await takeCode(h))) { showView("songs"); openScanner(); }
  return true;
}
