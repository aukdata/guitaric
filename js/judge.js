/* ===== practice judging, shared by Guitaric and Guitaric MR (wait mode) ===== */
// Each app keeps a global `practice` state object (see practice.js) and its own audio context `ctx`, and
// defines how the judged position is shown: gotoStep(i), passStep(), showWrong(st, res, tr, j) and
// practiceLevel(db) (the input level, once per frame).
// settle: seconds after a strum before judging (the 0.34 s chord window still holds the previous sound).
// A repeat of the same chord/note can only be told apart by a new strum, so it uses a stricter path.
const JUDGE = { present: 0.2, extra: 0.3, extraNote: 0.25, extraSal: 0.8, okFrames: 2, wrongAfter: 0.9, settle: 0.12, settleSame: 0.2, minGap: 0.3, attack: 2 };
// attack: a picked note must sound right within this time after its attack; later it is only the ring

// steps wait mode stops at: played ones, but not grace notes (the next note is judged)
const judged = st => isPlayed(st) && !st.grace;
function playableIndex(i) {
  const steps = practice.song.steps;
  while (i < steps.length && !judged(steps[i])) i++; // wait mode skips rests
  return i;
}

// Is the expected step sounding? Returns { ok, missing } (missing = note names not heard).
// A strum (or pluck) adds energy: either a big rise, or a clear rise with a strong spectral change.
// Fret squeaks and finger noise on a ringing chord measure below this (checked on real recordings).
// (thresholds from the real recordings: cannon.wav's 32 strums vs. its squeaks and finger noise)
const isStrum = o => o.rise >= 8 || (o.rise >= 3 && o.strength >= 0.025) || (o.rise >= 2 && o.strength >= 0.06);

// notes sounded by the fretting hand alone: no new pick attack to wait for
const noAttack = st => !st.chord && st.notes.length > 0 && st.notes.every(unpicked);

const soundKey = st => st.chord ? (chordPitchClasses(st.chord) || []).slice().sort().join() : stepMidis(st).sort().join();

// Is the expected step sounding, and nothing else? Returns { ok, missing, extra } (note names).
// repeat: the same chord was just confirmed, so a new strum only has to sound consistent with it
// (low roots such as G2 need ~0.5 s to show up, longer than a quick re-strum leaves them).
// ringing: pitch classes of the previous step, which may still sound under the new note.
function judgeStep(st, res, tr, repeat, ringing) {
  const ch = tr.chroma, total = ch.reduce((a, b) => a + b, 0);
  if (st.chord) {
    // chord names are the shapes as written; a capo raises what sounds
    const capo = st.capo || 0;
    const pcs = chordPitchClasses(st.chord) ? chordPitchClasses(st.chord).map(pc => (pc + capo) % 12) : [...new Set(stepMidis(st).map(m => m % 12))];
    if (!total) return { ok: false, missing: [], extra: [] };
    const missing = pcs.filter(pc => ch[pc] < JUDGE.present);
    // a tone outside the chord: a wrong fret or a string that should be muted
    // (tones of the previous step may still ring; they only count toward the overall ratio below)
    const extraPcs = ch.map((v, pc) => (!pcs.includes(pc) && !ringing.includes(pc) && v >= JUDGE.extraNote ? pc : -1)).filter(pc => pc >= 0);
    // the previous chord rings on for a while after a change; its tones don't count as foreign here
    // (playing the old chord again still fails, because then the new chord's own tones are missing)
    const extra = ch.reduce((a, v, pc) => a + (pcs.includes(pc) || ringing.includes(pc) ? 0 : v), 0) / total;
    const root = (parseChordName(st.chord).pc + capo) % 12;
    // four-note chords often lose their fifth; allow one missing tone except the root
    const allowed = pcs.length >= 4 ? 1 : 0;
    const ok = !extraPcs.length && (repeat ? missing.length < pcs.length && extra <= JUDGE.extra
      : !missing.includes(root) && missing.length <= allowed && extra <= JUDGE.extra);
    return { ok, missing: missing.map(pc => NOTE_NAMES[pc]), extra: extraPcs.map(pc => NOTE_NAMES[pc]) };
  }
  const want = stepMidis(st), wantPcs = want.map(m => m % 12);
  const top = Math.max(0, ...res.notes.map(n => n.salience));
  // a trill's other note is not a wrong one
  ringing = ringing.concat(st.notes.filter(n => markOf(n).move === "t").map(n => (OPEN_MIDI[n[0]] + (st.capo || 0) + n[2].trill) % 12));
  const bn = bendNote(st);
  if (bn) return judgeBend(st, bn, res, top, ringing);
  // strong notes of another pitch class that the previous step doesn't explain
  const extra = [...new Set(res.notes.filter(n => n.salience >= top * JUDGE.extraSal && !wantPcs.includes(n.midi % 12) && !ringing.includes(n.midi % 12)).map(n => noteName(n.midi)))];
  if (want.length === 1) {
    // the target must be one of the loudest notes, not the previous note still ringing under a new one
    const hit = res.notes.some(n => n.midi === want[0] && n.salience >= top * 0.7);
    return { ok: hit && !extra.length, missing: hit ? [] : [noteName(want[0])], extra };
  }
  const missing = want.filter(m => ch[m % 12] < JUDGE.present);
  return { ok: missing.length === 0 && !extra.length, missing: missing.map(noteName), extra };
}

// A bend passes once the pitch has risen most of the way: within 60 cents below the target (a slightly
// short bend is the usual miss) to 50 above. The fretted pitch and the pitches on the way up are the
// same string bending, not wrong notes. Vibrato (aim 0) wavers around the fretted pitch the same way.
function judgeBend(st, note, res, top, ringing) {
  const from = OPEN_MIDI[note[0]] + (st.capo || 0) + note[1], aim = bendOf(note[2]) * 100;
  const cents = n => 1200 * Math.log2(n.freq / midiToFreq(from));
  const loud = res.notes.filter(n => n.salience >= top * 0.6);
  const hit = loud.some(n => cents(n) >= aim - 60 && cents(n) <= aim + 50);
  const extra = [...new Set(res.notes.filter(n => n.salience >= top * JUDGE.extraSal && !(cents(n) > -50 && cents(n) < aim + 60) &&
    !ringing.includes(n.midi % 12)).map(n => noteName(n.midi)))];
  return { ok: hit && !extra.length, missing: hit ? [] : [noteName(from + aim / 100)], extra };
}

// one analysis frame (the newest FFT_SIZE samples) while the mic is on
function practiceTick(buf) {
  const cur = practice.song.steps[practice.idx];
  const res = detectNotes(buf, ctx.sampleRate, { anyPitch: !!cur && !!bendNote(cur) });
  const db = 20 * Math.log10(res.rms + 1e-9);
  practiceLevel(db);
  // strums found by the short-window onset detector since the last frame
  let strum = false;
  for (const o of practice.onsets.splice(0)) {
    // a strum must add energy; fret squeaks and finger noise on a ringing chord don't
    if (o.t < practice.mutedUntil || o.t - practice.lastStrum < JUDGE.minGap || !isStrum(o)) continue;
    practice.lastStrum = o.t; strum = true;
  }
  const steps = practice.song.steps;
  // the current step already sounded right but hadn't been confirmed yet (a slow root like G2) when the
  // next strum came: credit it now so the new strum counts for the next step instead of being used up
  if (strum && practice.lastOk && practice.idx < steps.length) passStep();
  // the previous strum on this step never passed and the player has moved on: say what was wrong
  // (chords only: single notes pick up small noises between notes that are not real attempts)
  else if (strum && practice.strummed && !practice.wrongShown && practice.last && practice.idx < steps.length && steps[practice.idx].chord)
    showWrong(steps[practice.idx], practice.last.res, practice.last.tr, practice.last.j);
  if (strum) practice.tracker.markOnset();
  const tr = practice.tracker.update(res);
  if (res.notes.length) practice.silent = 0;
  else if (++practice.silent === 6) practice.tracker.reset();
  practice.lastOk = false;
  if (ctx.currentTime < practice.mutedUntil) return;
  if (practice.idx >= steps.length) return;
  // cued on a rest: wait there, and the first strum is judged against the next note
  if (!judged(steps[practice.idx])) {
    if (!strum) return;
    gotoStep(playableIndex(practice.idx));
    if (practice.idx >= steps.length) return;
  }
  const st = steps[practice.idx];
  // a brushing stroke has no pitch: the strum itself passes it
  if (st.brush) { if (strum) passStep(); return; }
  if (strum) { practice.fresh = true; practice.okRun = 0; practice.strummed = true; practice.wrongShown = false; }
  // time since the attack itself (the onset event arrives ~0.1 s late, but carries its own time)
  const since = ctx.currentTime - practice.lastStrum;
  const j = practice.loose ? { ok: res.notes.length > 0, missing: [], extra: [] } : judgeStep(st, res, tr, practice.sameAsPrev, practice.ringing);
  // the attack's time is up: what still sounds is its ring, which never passes a picked step
  if (practice.fresh && !noAttack(st) && since > JUDGE.attack) practice.fresh = false;
  if (j.ok) {
    practice.missRun = 0;
    practice.lastOk = practice.fresh;
    // only a new attack counts, so a chord still ringing from the previous step can't pass the next one
    if (since < (practice.sameAsPrev ? JUDGE.settleSame : JUDGE.settle)) return;
    if (practice.fresh && ++practice.okRun >= (practice.sameAsPrev ? 1 : JUDGE.okFrames)) passStep();
    return;
  }
  practice.okRun = 0;
  // the target is not sounding now, so the next time it appears it is a fresh attempt
  // (only for hammer-ons, pull-offs, slides and bend releases, which have no pick attack; every
  // other note or chord needs its own attack, or one pluck could pass two steps of the same note)
  if (++practice.missRun >= 2 && noAttack(st)) practice.fresh = true;
  practice.last = { res, tr, j };
  // only a strum made while this step is current can be wrong (not the previous chord still ringing)
  // (a note held over from the previous step is not a mistake either: the new one may just be late)
  const loudest = res.notes.reduce((a, n) => (!a || n.salience > a.salience ? n : a), null);
  if (practice.strummed && !practice.wrongShown && loudest && since >= JUDGE.wrongAfter &&
      !(!st.chord && practice.ringing.includes(loudest.midi % 12))) {
    showWrong(st, res, tr, j);
    // a wrong single note used its pick up: fretting the right note on the ringing string doesn't count
    if (!st.chord && !noAttack(st)) practice.fresh = false;
  }
}
