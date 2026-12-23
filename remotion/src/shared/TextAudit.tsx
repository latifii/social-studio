import React, { useLayoutEffect, useRef, useState } from 'react';
import { Artifact, continueRender, delayRender, getRemotionEnvironment, useCurrentFrame, useVideoConfig } from 'remotion';
import { COVER_LIMITS, REEL_LIMITS } from '@studio/schema/quality';

import { loadLocalFonts } from './fonts';

// Measure DOM text in Chromium. Images and baked-in lettering need manual review.
export function TextAudit({ cover = false }: { cover?: boolean }) {
  const marker = useRef<HTMLDivElement>(null);
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const [ready, setReady] = useState(false);
  const [report, setReport] = useState<{ frame: number; content: string }>();
  useLayoutEffect(() => {
    if (!getRemotionEnvironment().isRendering) return;
    const handle = delayRender('Wait for typography');
    let active = true;
    void loadLocalFonts().then(() => document.fonts.ready).then(() => {
      if (active) {
        setReady(true);
        continueRender(handle);
        active = false;
      }
    });
    return () => {
      if (active) continueRender(handle);
      active = false;
    };
  }, []);
  useLayoutEffect(() => {
    const root = marker.current?.parentElement;
    if (!root || !ready) return;
    const bounds = root.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const limits = cover ? COVER_LIMITS : REEL_LIMITS;
    const sx = bounds.width / width;
    const sy = bounds.height / height;
    const captions: DOMRect[] = [];
    const others: DOMRect[] = [];
    const flags = new Set<string>();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (!el || !node.textContent?.trim() || el.closest('style,script,defs')) continue;
      let opacity = 1;
      for (let p: Element | null = el; p && p !== root; p = p.parentElement) {
        const style = getComputedStyle(p);
        opacity *= style.visibility === 'hidden' ? 0 : Number(style.opacity);
        if (opacity < 0.5) break;
      }
      if (opacity < 0.5) continue;
      const caption = !!el.closest('[data-caption]');
      range.selectNodeContents(node);
      for (const box of Array.from(range.getClientRects())) {
        if (!box.width || !box.height) continue;
        (caption ? captions : others).push(box);
        if (box.left < bounds.left + limits.inset * sx - 1 ||
            box.right > bounds.right - limits.inset * sx + 1 ||
            box.top < bounds.top + limits.top * sy - 1 ||
            box.bottom > bounds.top + limits.bottom * sy + 1) {
          flags.add(caption ? 'captionOutsideMs' : 'outsideMs');
        }
      }
    }
    if (captions.some(c => others.some(o => Math.min(c.right, o.right) - Math.max(c.left, o.left) > 4 * sx &&
      Math.min(c.bottom, o.bottom) - Math.max(c.top, o.top) > 4 * sy))) flags.add('collisionMs');
    setReport({ frame, content: Math.round(frame * 1000 / fps) + ':' + [...flags].join(',') });
  }, [ready, frame, cover, width, height, fps]);
  return <>
    <div hidden ref={marker} />
    {report?.frame === frame && <Artifact filename={`layout-${frame}.txt`} content={report.content} />}
  </>;
}
