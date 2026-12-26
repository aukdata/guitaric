/* ===== share links: send songs to another device (link, QR code, Quest) ===== */
// the link itself carries the songs (songio.js), so nothing is stored anywhere and nothing costs money

const QUEST_SEND = "https://www.oculus.com/open_url/?url=";
const onQuest = /OculusBrowser|Quest/.test(navigator.userAgent);
let shareLink = "", shareName = "";

async function openShare(songs, name) {
  const dlg = $("shareDlg");
  shareName = name; shareLink = "";
  $("shareTitle").textContent = name;
  $("shareMsg").textContent = "";
  $("shareQr").replaceChildren();
  $("shareNative").hidden = !navigator.share;
  $("shareQuest").hidden = onQuest;
  dlg.showModal();
  try { shareLink = await songsToLink(songs); } catch (e) { $("shareMsg").textContent = "リンクを作れませんでした"; return; }
  // a QR code for a phone's camera; very long links make codes too dense to read off a screen
  if (typeof qrcode === "function" && shareLink.length <= 1600) {
    try {
      const qr = qrcode(0, "L"); qr.addData(shareLink, "Byte"); qr.make();
      $("shareQr").innerHTML = qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
    } catch (e) { /* too long for a QR code: the other ways still work */ }
  }
}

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

// opening a share link: add its songs and show the song list
async function importFromLink(link) {
  const r = await addSongLink(link);
  if (!r) return false;
  history.replaceState(null, "", location.pathname + location.search + "#songs");
  showView("songs");
  if (r.added.length) renderSongList();
  $("eFileMsg").textContent = importMessage(r);
  return true;
}
async function pasteLink() {
  let text = "";
  try { text = await navigator.clipboard.readText(); } catch (e) {}
  if (!/#s=/.test(text)) text = prompt("共有リンク") || "";
  if (text && !(await importFromLink(text))) $("eFileMsg").textContent = "共有リンクではありません";
}
