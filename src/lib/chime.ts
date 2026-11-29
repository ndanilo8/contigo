// The notification chime: plays src/assets/notification_sound.mp3 when the
// other partner has added a letter, memory, bucket-list dream or song
// since this device last chimed for one — while the app is open (polled),
// or the next time it is opened. Browser-only; Shell.svelte starts it
// once for the logged-in partner. The comparison itself lives in
// src/lib/activity.ts.
//
// "Already heard" is remembered per device and per partner in
// localStorage (two partners can share a browser; each device chimes once
// for a given addition). A device with nothing remembered yet — first
// visit, cleared storage — just records the current marks silently: there
// is no way to tell old additions from new ones without a baseline, and
// chiming for the whole history on first login would be wrong.
import soundUrl from '../assets/notification_sound.mp3';
import { hasNewActivity, mergeMarks, parseMarks, type ActivityMarks } from './activity';

const POLL_MS = 30_000;

/** Starts watching; returns a stop function. */
export function watchPartnerActivity(partnerId: number): () => void {
  const storageKey = `contigo:heard:${partnerId}`;
  const audio = new Audio(soundUrl);
  audio.preload = 'auto';

  function readSeen(): ActivityMarks | null {
    try {
      return parseMarks(JSON.parse(localStorage.getItem(storageKey) ?? 'null'));
    } catch {
      return null;
    }
  }

  function writeSeen(marks: ActivityMarks) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(marks));
    } catch {
      // Storage unavailable (private mode, quota): the chime still plays
      // this session; it just can't be remembered across reloads.
    }
  }

  // Marks waiting on a sound that the browser refused to play. Browsers
  // block audio until the page has had a user gesture — exactly the "open
  // the app later" case — so the chime is held and played on the first
  // tap/key instead, and only THEN recorded as heard: closing the tab
  // before touching it must not swallow the notification.
  let unheard: ActivityMarks | null = null;
  let checking = false;
  let stopped = false;

  async function play(marks: ActivityMarks) {
    try {
      audio.currentTime = 0;
      await audio.play();
      unheard = null;
      writeSeen(marks);
    } catch {
      unheard = marks;
    }
  }

  function onGesture() {
    if (unheard) void play(unheard);
  }

  async function check() {
    if (checking || stopped || document.hidden) return;
    checking = true;
    try {
      const res = await fetch('/api/activity');
      if (!res.ok) return;
      const current = parseMarks(await res.json());
      if (!current) return;
      const seen = readSeen();
      if (!seen) {
        writeSeen(current);
        return;
      }
      if (hasNewActivity(seen, current)) {
        await play(mergeMarks(seen, current));
      }
    } catch {
      // Offline or a failed poll: try again on the next tick.
    } finally {
      checking = false;
    }
  }

  function onVisibility() {
    if (!document.hidden) void check();
  }

  void check();
  const timer = setInterval(check, POLL_MS);
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('pointerdown', onGesture);
  document.addEventListener('keydown', onGesture);

  return () => {
    stopped = true;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('pointerdown', onGesture);
    document.removeEventListener('keydown', onGesture);
  };
}
