/* ===== export / import songs as files (曲の一覧の …) ===== */
// (the file format is in songio.js)

async function importFiles(files) {
  const r = await addSongFiles(files);
  if (r.added.length) renderSongList();
  $("eFileMsg").textContent = importMessage(r);
}

function exportAllSongs() {
  const mine = loadUserSongs();
  if (!mine.length) { $("eFileMsg").textContent = "書き出す自分の曲がありません"; return; }
  exportSongs(mine, `guitaric-songs-${dateStamp()}`);
  $("eFileMsg").textContent = `${mine.length}曲を書き出しました`;
}

function shareAllSongs() {
  const mine = loadUserSongs();
  if (!mine.length) { $("eFileMsg").textContent = "共有する自分の曲がありません"; return; }
  openShare(mine, `自分の曲（${mine.length}曲）`);
}

$("eMenu").addEventListener("click", e => showMenu(e.currentTarget, [
  { label: "自分の曲をすべて共有", icon: "share-2", run: shareAllSongs },
  { label: "QRコードを読み取る", icon: "scan-qr-code", run: openScanner },
  { label: "共有リンクから読み込む", icon: "clipboard-paste", run: pasteLink },
  { label: "自分の曲をすべて書き出す", icon: "download", run: exportAllSongs },
  { label: "ファイルから読み込む", icon: "upload", file: true, multiple: true, accept: ".json,.txt,application/json,text/plain", run: files => { if (files.length) importFiles([...files]); } },
]));
