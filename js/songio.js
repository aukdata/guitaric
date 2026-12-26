/* ===== song files: the .guitaric.json format, shared by Guitaric and Guitaric MR ===== */
// File format: { "app": "guitaric", "version": 1, "songs": [{ "title", "text", "grid"? }] } (the tempo is "@bpm" in the text;
// files from before that carry "bpm", which import puts into the text)
// Import also takes a bare song or an array of songs, and a plain .txt file of song text.
// Share links carry the same file in the URL: <app URL>#s=<deflate-raw, base64url> (no server: the songs are
// in the link itself). Opening one adds its songs, like importing the file.

const fileSafe = name => name.replace(/[\\/:*?"<>|]+/g, "_").trim() || "guitaric";

const songFileData = songs => ({ app: "guitaric", version: 1,
  songs: songs.map(s => ({ title: s.title, text: textWithBpm(s), ...(s.grid && s.grid !== 8 ? { grid: s.grid } : {}) })) });

function exportSongs(songs, name) {
  const blob = new Blob([JSON.stringify(songFileData(songs), null, 2) + "\n"], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileSafe(name) + ".guitaric.json";
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// the songs in one file's contents (throws when nothing usable is found)
function songsFromFile(name, content) {
  let data;
  try { data = JSON.parse(content); } catch (e) {
    // not JSON: the whole file is song text, titled after the file
    const text = content.trim();
    if (!text) throw new Error("空のファイルです");
    return [{ title: name.replace(/(\.guitaric)?\.(txt|json)$/i, ""), text }];
  }
  const list = Array.isArray(data) ? data : Array.isArray(data.songs) ? data.songs : [data];
  const songs = list.filter(s => s && typeof s.text === "string" && s.text.trim()).map(s => ({
    title: String(s.title || "無題の曲").slice(0, 100),
    text: textWithBpm({ bpm: +s.bpm >= 30 && +s.bpm <= 240 ? +s.bpm : 0, text: s.text.slice(0, 20000) }),
    ...([4, 16].includes(+s.grid) ? { grid: +s.grid } : {})
  }));
  if (!songs.length) throw new Error("曲が見つかりません");
  return songs;
}

// adds the songs in these files to the saved songs (localStorage, shared by both apps); a song already
// saved (same title and text) is not added twice. Returns { added, skipped, problems, saved }.
async function addSongFiles(files) {
  const mine = loadUserSongs(), added = [], problems = [];
  let skipped = 0;
  for (const f of files) {
    try {
      for (const s of songsFromFile(f.name, await f.text())) {
        if (mine.some(x => x.title === s.title && x.text === s.text)) { skipped++; continue; }
        const song = buildSong(s);
        if (!song.steps.length) { problems.push(`「${s.title}」は読めませんでした`); continue; }
        const entry = { id: "song-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...s, updated: Date.now() };
        mine.unshift(entry); added.push(entry);
      }
    } catch (e) { problems.push(`${f.name}：${e.message}`); }
  }
  const saved = !added.length || saveUserSongs(mine);
  return { added, skipped, problems, saved };
}

/* ----- share links ----- */
// where links point: this page when it is on the web, the published app when opened from a file
const SHARE_HOME = "https://aukdata.github.io/guitaric/";
const shareBase = () => /^https?:$/.test(location.protocol) && !/^(localhost|127\.)/.test(location.hostname) ? location.origin + location.pathname : SHARE_HOME;

async function pipeBytes(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}
async function songsToLink(songs) {
  const z = await pipeBytes(new TextEncoder().encode(JSON.stringify(songFileData(songs))), new CompressionStream("deflate-raw"));
  let bin = ""; for (const b of z) bin += String.fromCharCode(b);
  return shareBase() + "#s=" + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
// the song-file contents in a share link (or in just its "#s=..." part), or null when it isn't one
async function linkContent(link) {
  const m = /#s=([A-Za-z0-9_-]+)/.exec(String(link || "").trim());
  if (!m) return null;
  const bin = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
  const z = Uint8Array.from(bin, c => c.charCodeAt(0));
  return new TextDecoder().decode(await pipeBytes(z, new DecompressionStream("deflate-raw")));
}
// adds the songs in a share link, like addSongFiles (null when the text has no link)
async function addSongLink(link) {
  let content;
  try { content = await linkContent(link); } catch (e) { return { added: [], skipped: 0, problems: ["リンクが壊れています"], saved: true }; }
  return content === null ? null : addSongFiles([{ name: "link", text: async () => content }]);
}

// the message after an import
function importMessage(r) {
  if (!r.saved) return "このブラウザでは保存できませんでした";
  const msg = [r.added.length ? `${r.added.length}曲を読み込みました` : "", r.skipped ? `${r.skipped}曲は保存済みのため省きました` : "", ...r.problems].filter(Boolean);
  return msg.join(" / ") || "読み込める曲がありませんでした";
}

// today's date for file names (20261226)
function dateStamp() {
  const d = new Date(), pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}
