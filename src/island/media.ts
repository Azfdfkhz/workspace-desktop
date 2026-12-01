// Mini Player: a tiny local audio player (files chosen through the native dialog; played from the asset protocol).
// One <audio> element, no timers: RAM stays flat while idle.
import { invoke, convertFileSrc } from '@tauri-apps/api/core';

export type Track = { path: string; name: string };
export type Media = {
  readonly active: boolean;
  readonly playing: boolean;
  readonly count: number;
  title(): string;
  subtitle(): string;
  /** Choose audio files and start playing. Resolves false when nothing was chosen. */
  pick(): Promise<boolean>;
  toggle(): void;
  next(): void;
  prev(): void;
  stop(): void;
};

const stem = (n: string) => n.replace(/\.[^.]+$/, '');

export function createMedia(onChange: () => void): Media {
  let tracks: Track[] = [];
  let index = 0;
  let audio: HTMLAudioElement | null = null;
  let playing = false;

  const el = () => {
    if (audio) return audio;
    audio = new Audio();
    audio.preload = 'metadata';
    audio.addEventListener('ended', () => {
      if (index < tracks.length - 1) { index++; load(true); }
      else { playing = false; onChange(); }
    });
    audio.addEventListener('error', () => { playing = false; onChange(); });
    return audio;
  };
  function load(autoplay: boolean) {
    const t = tracks[index];
    if (!t) return;
    const a = el();
    a.src = convertFileSrc(t.path);
    if (autoplay) a.play().then(() => { playing = true; onChange(); }).catch(() => { playing = false; onChange(); });
    else onChange();
  }

  return {
    get active() { return tracks.length > 0; },
    get playing() { return playing; },
    get count() { return tracks.length; },
    title: () => (tracks[index] ? stem(tracks[index]!.name) : ''),
    subtitle: () => (tracks.length > 1 ? `Pemutar lokal · ${index + 1}/${tracks.length}` : 'Pemutar lokal'),
    async pick() {
      const r = await invoke<{ files: Track[] }>('pick_audio').catch(() => null);
      if (!r || r.files.length === 0) return false;
      tracks = r.files; index = 0;
      load(true);
      return true;
    },
    toggle() {
      if (!tracks.length) return;
      const a = el();
      if (!a.src) { load(true); return; }
      if (a.paused) a.play().then(() => { playing = true; onChange(); }).catch(() => { playing = false; onChange(); });
      else { a.pause(); playing = false; onChange(); }
    },
    next() { if (index < tracks.length - 1) { index++; load(true); } else if (tracks.length) { index = 0; load(true); } },
    prev() {
      const a = audio;
      if (a && a.currentTime > 3) { a.currentTime = 0; return; }
      index = index > 0 ? index - 1 : tracks.length - 1;
      load(true);
    },
    stop() {
      if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
      audio = null; tracks = []; index = 0; playing = false; onChange();
    },
  };
}
