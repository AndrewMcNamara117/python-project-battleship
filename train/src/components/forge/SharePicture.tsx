'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { CARD, drawShareCard, type ShareContent } from '@/lib/share/card';

/** The official mark file, as an image a canvas can use without being tainted. */
async function loadMark(): Promise<HTMLImageElement | null> {
  try {
    const svg = await (await fetch('/brand/iron-miles-mark-transparent.svg')).text();
    const img = new Image();
    // Firefox draws nothing from an SVG without a size of its own; the shape is untouched
    const sized = svg.replace('<svg ', "<svg width='780' height='660' ");
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
    await img.decode();
    return img;
  } catch {
    return null; // the wordmark still says whose it is
  }
}

/**
 * The picture, ready before it is asked for: phones only open the share sheet
 * from a tap, and rendering first would use that tap up.
 */
export function SharePicture({ content, onBack }: { content: ShareContent; onBack: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [mark, setMark] = useState<HTMLImageElement | null | undefined>(undefined);
  const [photo, setPhoto] = useState<ImageBitmap | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const family = getComputedStyle(document.body).fontFamily;
    void Promise.all([loadMark(), document.fonts?.load(`800 100px ${family}`), document.fonts?.load(`600 40px ${family}`)])
      .then(([m]) => live && setMark(m))
      .catch(() => live && setMark(null));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || mark === undefined) return;
    let live = true;
    drawShareCard(ctx, content, { font: getComputedStyle(document.body).fontFamily, mark, photo });
    c.toBlob(
      (blob) => {
        if (live && blob) setFile(new File([blob], 'iron-miles-session.jpg', { type: 'image/jpeg' }));
      },
      'image/jpeg',
      0.92,
    );
    return () => {
      live = false;
    };
  }, [content, mark, photo]);

  async function choose(picked: File | undefined) {
    if (!picked) return;
    setNote(null);
    try {
      // a phone photo is far larger than a story; shrink it as it is read
      const full = await createImageBitmap(picked);
      const scale = Math.min(1, Math.max(CARD.width / full.width, CARD.height / full.height));
      const fitted =
        scale < 1
          ? await createImageBitmap(full, {
              resizeWidth: Math.ceil(full.width * scale),
              resizeHeight: Math.ceil(full.height * scale),
              resizeQuality: 'high',
            })
          : full;
      if (fitted !== full) full.close();
      setPhoto(fitted);
    } catch {
      setNote('That photo could not be opened. Try another one.');
    }
  }

  function save(picture: File) {
    const url = URL.createObjectURL(picture);
    const a = document.createElement('a');
    a.href = url;
    a.download = picture.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  async function share() {
    if (!file) return;
    if (!navigator.canShare?.({ files: [file] })) {
      save(file);
      setNote('Picture saved. Add it to your story from your photos.');
      return;
    }
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      // closing the share sheet is a choice, not a failure
      if ((error as Error).name === 'AbortError') return;
      save(file);
      setNote('Picture saved. Add it to your story from your photos.');
    }
  }

  return (
    <div className="mx-auto flex min-h-full max-w-[440px] flex-col justify-center gap-4 px-5 py-6 text-center">
      <canvas
        ref={canvas}
        width={CARD.width}
        height={CARD.height}
        role="img"
        aria-label={`Iron Miles picture: ${content.headline}. ${content.hero.value}, ${content.hero.label}.`}
        className="mx-auto h-[min(62dvh,620px)] w-auto rounded-md bg-charcoal ring-1 ring-steel"
      />
      <input
        ref={picker}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose a photo"
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <Button size="lg" className="w-full" onClick={share} disabled={!file}>
        {file ? 'Share picture' : 'Getting it ready…'}
      </Button>
      <div className="flex gap-3">
        <Button variant="ghost" className="flex-1" onClick={() => (photo ? setPhoto(null) : picker.current?.click())}>
          {photo ? 'Remove photo' : 'Add your photo'}
        </Button>
        <Button variant="ghost" className="flex-1" onClick={onBack}>
          Back
        </Button>
      </div>
      <p role="status" className="min-h-5 text-[13px] text-ink-secondary">
        {note ?? 'Your photo stays on your phone. No map or location is shown.'}
      </p>
    </div>
  );
}
