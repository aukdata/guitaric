/* ===== practice: wait mode (advance when the expected chord/note is played) ===== */
// (the judging itself is in judge.js)
const practice = {
  song: null, idx: 0, tab: null, stream: null, source: null, raf: 0,
  tracker: createTracker(), okRun: 0, missRun: 0, fresh: true, silent: 0, wrongShown: false, sameAsPrev: false, loose: false, lastOk: false, ringing: [], strummed: false,
  onsetDet: null, tap: null, tapOut: null, onsets: [], lastStrum: -1,
  marks: [], startedAt: 0, mutedUntil: 0, wakeLock: null
};
const model = { sources: [], timers: [], gain: null, from: null, cur: 0 };

function currentSongId() { try { return localStorage.getItem("guitaric.song"); } catch (e) { return null; } }
function setCurrentSongId(id) { try { localStorage.setItem("guitaric.song", id); } catch (e) {} }

// practice a saved song by id (falls back to the first song)
function loadPractice(id) {
  const s = allSongs().find(x => x.id === id) || allSongs()[0];
  setCurrentSongId(s.id);
  loadPracticeSong(s, false);
}

// practice a song object; fromEditor = the editor's unsaved content (編集 goes back to that draft)
function loadPracticeSong(s, fromEditor) {
  if (model.sources.length) stopModel();
  practice.fromEditor = fromEditor;
  practice.songId = fromEditor ? null : s.id;
  // view: the song as written (drawn); song: as played, repeats written out (judged step by step)
  practice.view = buildSong(s);
  practice.song = expandSong(practice.view);
  practice.at = practice.view.steps.map(() => []); // written step -> its places in the played song
  practice.song.steps.forEach((st, k) => practice.at[st.src].push(k));
  practice.tab = renderTab($("pTab"), practice.view, { onStepClick: practiceStepClick });
  $("prTitle").textContent = (s.title || "無題の曲") + (fromEditor ? "（未保存）" : "");
  setMetroSong(practice.song);
  restartPractice();
}

function openPractice(id) {
  loadPractice(id);
  location.hash = "practice";
}

// a tap moves there; a second tap on the same note plays just that note
// (i: the written step; inside a repeat, the time through nearest to where the practice is)
let lastStepTap = { i: -1, t: 0 };
function practiceStepClick(i) {
  const now = performance.now(), again = lastStepTap.i === i && now - lastStepTap.t < 400;
  lastStepTap = { i, t: now };
  if (again) {
    // the speaker's note must not be judged as played
    const end = previewStep(practice.view, i, transport.rate);
    if (end) { practice.mutedUntil = Math.max(practice.mutedUntil, end); practice.tracker.reset(); }
    return;
  }
  if (model.sources.length) stopModel();
  gotoStep(nearestPlace(i));
}

// the place of written step i in the played song: of its times through, the one nearest to now
// (a later one wins a tie, so the next time through shows as not played yet)
function nearestPlace(i) {
  const places = practice.at[i] || [i];
  return places.reduce((a, k) => (Math.abs(k - practice.idx) <= Math.abs(a - practice.idx) ? k : a));
}
// a written step shows the state of its nearest time through
function showStep(i) {
  if (practice.at[i]) practice.tab.setState(i, practice.marks[nearestPlace(i)] || "");
}
// the written step being practiced (for scrolling the TAB to it)
const practiceSrc = () => { const st = practice.song.steps[Math.min(practice.idx, practice.song.steps.length - 1)]; return st ? st.src : 0; };
function markStep(k, state) { practice.marks[k] = state; showStep(practice.song.steps[k].src); }


function restartPractice() {
  practice.startedAt = 0;
  $("pResult").hidden = true;
  practice.tab.clearStates(); practice.marks = [];
  gotoStep(0);
}

function gotoStep(i) {
  const steps = practice.song.steps;
  // steps from here on are unplayed again; a step left "current" by jumping ahead is cleared too
  for (let k = 0; k < steps.length; k++) if (k >= i || practice.marks[k] === "current") practice.marks[k] = "";
  practice.idx = i;
  practice.view.steps.forEach((_, s) => showStep(s));
  practice.okRun = 0; practice.missRun = 0; practice.fresh = false;
  if (i >= steps.length) { finishPractice(); return; }
  const prev = steps.slice(0, i).reverse().find(x => x.notes.length);
  practice.sameAsPrev = !!prev && soundKey(prev) === soundKey(steps[i]);
  const next = steps.slice(i + 1).find(x => x.notes.length);
  // the last strum before a chord change: the fretting hand is already moving to the next chord,
  // so open strings and half-released notes are expected; any strum passes.
  // Bridge-muted notes are short and dull, so any played sound passes them too.
  practice.loose = !!steps[i].loose || !!steps[i].pm || (!!steps[i].chord && practice.sameAsPrev && !!next && soundKey(next) !== soundKey(steps[i]));
  practice.ringing = prev ? stepMidis(prev).map(m => m % 12) : [];
  practice.last = null;
  practice.strummed = false;
  markStep(i, "current");
  practice.tab.scrollTo(steps[i].src);
  const st = steps[i];
  $("pWhere").textContent = practice.loose ? (st.loose || st.pm ? "判定ゆるめ" : "コードチェンジ前（判定ゆるめ）") : "";
  $("pProgress").textContent = `${i + 1} / ${steps.length}`;
  setFeedback("", "");
}

function setFeedback(msg, kind) {
  const el = $("pFeedback"); el.textContent = msg; el.dataset.kind = kind;
}

// the practice screen is showing (the metronome only clicks then)
const practiceShown = () => !$("view-practice").hidden;
const practiceLevel = db => { $("pMeter").style.width = Math.max(0, Math.min(100, (db + 70) / 60 * 100)) + "%"; };

function finishPractice() {
  const steps = practice.song.steps;
  const secs = practice.startedAt ? (performance.now() - practice.startedAt) / 1000 : 0;
  $("pWhere").textContent = "";
  $("pProgress").textContent = `${steps.length} / ${steps.length}`;
  setFeedback("最後まで弾けました", "ok");
  $("pResultText").textContent = `かかった時間 ${secs.toFixed(1)} 秒`;
  $("pResult").hidden = false;
}

function showWrong(st, res, tr, j) {
  practice.wrongShown = true;
  if (!practice.startedAt) practice.startedAt = performance.now();
  const heard = st.chord && tr.cands && tr.cands[0] ? tr.cands[0].name.replace("（単音）", "")
    : res.notes.slice().sort((a, b) => b.salience - a.salience).slice(0, st.notes.length > 1 ? 3 : 1).map(n => noteName(n.midi)).join(" ");
  const why = [j.missing.length ? `${j.missing.join("・")} が聞こえません` : "", j.extra.length ? `余計な音 ${j.extra.join("・")} が鳴っています` : ""].filter(Boolean).join("、");
  setFeedback(`今鳴っているのは ${heard || "—"}` + (why ? `（${why}）` : ""), "ng");
}

function passStep() {
  if (!practice.startedAt) practice.startedAt = performance.now();
  markStep(practice.idx, "done");
  practice.lastOk = false;
  gotoStep(playableIndex(practice.idx + 1));
  if (practice.idx < practice.song.steps.length) setFeedback("OK", "ok");
}


async function keepScreenOn() {
  try {
    practice.wakeLock = await navigator.wakeLock.request("screen");
    practice.wakeLock.addEventListener("release", () => { practice.wakeLock = null; });
  } catch (e) {}
}

async function startPracticeMic() {
  setAudioSession(true);
  ensureContext();
  if (typeof micStream !== "undefined" && micStream) stopMic();
  stopPlayback();
  try {
    practice.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    setFeedback("マイクを使えませんでした（" + (e.name || "error") + "）。ブラウザのマイク許可を確認してください。", "ng");
    return;
  }
  practice.source = ctx.createMediaStreamSource(practice.stream);
  practice.source.connect(analyser);
  practice.tracker.reset();
  // stream the raw input to the onset detector in small blocks
  practice.onsetDet = createOnsetDetector(ctx.sampleRate);
  practice.onsets = []; practice.lastStrum = -1;
  practice.tap = ctx.createScriptProcessor(1024, 1, 1);
  practice.tap.onaudioprocess = e => {
    const x = e.inputBuffer.getChannelData(0);
    practice.onsets.push(...practice.onsetDet.push(x, ctx.currentTime - x.length / ctx.sampleRate));
  };
  practice.tapOut = ctx.createGain(); practice.tapOut.gain.value = 0;
  practice.source.connect(practice.tap); practice.tap.connect(practice.tapOut); practice.tapOut.connect(ctx.destination);
  $("pMic").setAttribute("aria-pressed", "true"); $("pMic").setAttribute("aria-label", "マイクを停止"); $("pMic").title = "マイクを停止";
  setFeedback("", "");
  updateMetronome();
  await keepScreenOn();
  const buf = new Float32Array(FFT_SIZE);
  let last = 0;
  const loop = t => {
    practice.raf = requestAnimationFrame(loop);
    if (t - last < 70) return; last = t;
    analyser.getFloatTimeDomainData(buf);
    practiceTick(buf);
  };
  practice.raf = requestAnimationFrame(loop);
}

function stopPracticeMic() {
  setAudioSession(false);
  cancelAnimationFrame(practice.raf); practice.raf = 0;
  if (practice.stream) practice.stream.getTracks().forEach(t => t.stop());
  [practice.source, practice.tap, practice.tapOut].forEach(n => n && n.disconnect());
  if (practice.tap) practice.tap.onaudioprocess = null;
  practice.stream = practice.source = practice.tap = practice.tapOut = null;
  if (practice.wakeLock) { practice.wakeLock.release().catch(() => {}); practice.wakeLock = null; }
  $("pMic").setAttribute("aria-pressed", "false"); $("pMic").setAttribute("aria-label", "マイクを開始"); $("pMic").title = "マイクを開始（判定を始める）";
  $("pMeter").style.width = "0%";
  updateMetronome();
}

// (model = the sources and timers of the playback in progress, declared at the top)
// Plays the song from the current step at the practice tempo, highlighting each step as it sounds.
// Judging pauses meanwhile so the speaker can't pass steps; pressing again stops it.
// On stop the practice position goes back to where playback began, or to where it stopped.

function stopModel(natural) {
  const wasPlaying = model.sources.length > 0;
  if (!natural) model.sources.forEach(src => { try { src.stop(); } catch (e) {} });
  model.timers.forEach(clearTimeout);
  if (model.gain) { const g = model.gain; if (natural) setTimeout(() => g.disconnect(), 2500); else g.disconnect(); }
  model.sources = []; model.timers = []; model.gain = null;
  if (practice.tab) practice.tab.setPlaying(-1);
  if (wasPlaying && model.from != null && practice.song) {
    const to = transport.stopMode === "return" ? model.from : model.cur;
    if (to !== practice.idx && to < practice.song.steps.length) gotoStep(to);
    else if (practice.tab) practice.tab.scrollTo(practiceSrc());
  }
  practice.mutedUntil = natural ? practice.mutedUntil : Math.min(practice.mutedUntil, ctx ? ctx.currentTime : 0);
  practice.tracker.reset();
  setIcon($("pModel"), "play"); $("pModel").setAttribute("aria-label", "お手本を再生"); $("pModel").classList.remove("on");
  updateMetronome();
}

function playModel() {
  ensureContext();
  if (ctx.state === "suspended") ctx.resume();
  if (model.sources.length) { stopModel(); return; }
  const from = Math.min(practice.idx, practice.song.steps.length - 1), rate = transport.rate;
  stopMetronome();
  const gain = ctx.createGain(); gain.gain.value = transportGain(); gain.connect(ctx.destination);
  const r = scheduleSong(practice.song, from, rate, gain, i => {
    model.cur = i; const src = practice.song.steps[i].src;
    practice.tab.setPlaying(src); practice.tab.scrollTo(src);
  });
  scheduleSongClicks(practice.song, from, rate, r.start, gain);
  model.sources = r.sources; model.timers = r.timers; model.gain = gain; model.from = from; model.cur = from;
  const end = r.end + 1.6;
  model.timers.push(whenHeard([{ t: r.end, fn: () => stopModel(true) }]));
  practice.mutedUntil = end + 0.2;
  practice.tracker.reset();
  setIcon($("pModel"), "square"); $("pModel").setAttribute("aria-label", "停止"); $("pModel").classList.add("on");
}

transport.listeners.push(key => {
  if (key === "vol" && model.gain) model.gain.gain.value = transportGain();
  // restart the playback with the new speed or click from the step being played
  if ((key === "rate" || key === "click") && model.sources.length) {
    const from = model.from, cur = model.cur;
    model.from = null; stopModel(); gotoStep(cur); playModel(); model.from = from;
  }
});

$("pMic").addEventListener("click", () => (practice.stream ? stopPracticeMic() : startPracticeMic()));
$("pAgain").addEventListener("click", restartPractice);
$("pPrev").addEventListener("click", () => {
  if (practice.idx > 0) gotoStep(Math.min(practice.idx, practice.song.steps.length) - 1);
});
$("pNext").addEventListener("click", () => {
  if (practice.idx >= practice.song.steps.length) return;
  if (judged(practice.song.steps[practice.idx])) markStep(practice.idx, "skipped");
  gotoStep(practice.idx + 1);
});
$("pModel").addEventListener("click", playModel);
document.addEventListener("keydown", e => {
  if ($("view-practice").hidden || e.target.closest("input, textarea, select")) return;
  if (e.key === "ArrowRight") $("pNext").click();
  else if (e.key === "ArrowLeft") $("pPrev").click();
  else if (e.key === " ") { e.preventDefault(); playModel(); }
});
document.addEventListener("visibilitychange", async () => {
  if (practice.stream && document.visibilityState === "visible" && !practice.wakeLock) {
    await keepScreenOn();
  }
});

// ⏮: start over from the top (clears the results too)
$("prHome").addEventListener("click", () => { if (model.sources.length) { model.from = null; stopModel(); } restartPractice(); });
$("prBack").addEventListener("click", () => { location.hash = "songs"; });
// 編集: back to the editor's draft when practicing it, else open this song in the editor
$("prEdit").addEventListener("click", () => {
  if (practice.fromEditor) { location.hash = "edit"; return; }
  const s = allSongs().find(x => x.id === practice.songId);
  if (!s) return;
  if (ed.loaded && ed.id === s.id && !s.preset) { location.hash = "edit"; return; }
  openEditor(s.preset ? { ...s, id: null, title: s.title + "（コピー）" } : s);
});

loadPractice(currentSongId());
