// Mini Player: a tiny local audio player. Files are chosen with the webview's own file input and played from
// blob: URLs, so no extra Rust command / asset protocol is needed. One <audio> element, no timers: RAM stays flat.
export type Track = { url: string; name: string };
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
    a.src = t.url;
    if (autoplay) a.play().then(() => { playing = true; onChange(); }).catch(() => { playing = false; onChange(); });
    else onChange();
  }
  const release = () => { tracks.forEach((t) => URL.revokeObjectURL(t.url)); tracks = []; };

  return {
    get active() { return tracks.length > 0; },
    get playing() { return playing; },
    get count() { return tracks.length; },
    title: () => (tracks[index] ? stem(tracks[index]!.name) : ''),
    subtitle: () => (tracks.length > 1 ? `Pemutar lokal · ${index + 1}/${tracks.length}` : 'Pemutar lokal'),
    pick() {
      return new Promise<boolean>((resolve) => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = 'audio/*'; inp.multiple = true;
        inp.addEventListener('change', () => {
          const list = Array.from(inp.files ?? []).slice(0, 30);
          if (!list.length) { resolve(false); return; }
          if (audio) { audio.pause(); }
          release();
          tracks = list.map((f) => ({ url: URL.createObjectURL(f), name: f.name }));
          index = 0; load(true); resolve(true);
        });
        inp.addEventListener('cancel', () => resolve(false));
        inp.click();
      });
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
      audio = null; release(); index = 0; playing = false; onChange();
    },
  };
}
