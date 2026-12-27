import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { CaptionWord, VideoScene } from '@studio/schema';
import { REEL_LIMITS, captionGroups } from '@studio/schema/quality';
import { getFontFamily } from './fonts';

export interface CaptionsEngineProps {
  captions: CaptionWord[];
  scenes: VideoScene[];
  styleType: 'word-highlight' | 'pill' | 'minimal';
  position: 'lower-third' | 'center' | 'upper-third';
  fontName: string;
  accentColor: string;
  secondaryAccent?: string;
  inkColor?: string;
}

/**
 * Word-level Persian RTL captions engine.
 * CRITICAL: Never splits inside a Persian word (preserves ligatures and ZWNJ/نیم‌فاصله).
 */
export const CaptionsEngine: React.FC<CaptionsEngineProps> = ({
  captions,
  scenes,
  styleType,
  position,
  fontName,
  accentColor,
  secondaryAccent = '#F5B73B',
  inkColor = '#FAF6EE',
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentMs = (frame / fps) * 1000;

  const chunks = React.useMemo(() => captionGroups(captions), [captions]);
  const activeChunk = chunks.find((chunk, index) => {
    const end = chunk[chunk.length - 1].endMs;
    return currentMs >= chunk[0].startMs &&
      currentMs < Math.min(end + 120, chunks[index + 1]?.[0].startMs ?? Infinity);
  });

  if (!activeChunk) return null;

  const chunkStartFrame = Math.floor((activeChunk[0].startMs / 1000) * fps);
  const localFrame = Math.max(0, frame - chunkStartFrame);
  const enter = spring({
    frame: localFrame,
    fps,
    config: { damping: 18, stiffness: 280, mass: 0.55 },
  });

  // Match Sequence boundaries exactly, including captions spanning cuts.
  const centerOnFootage = position === 'center' && !scenes.some(scene =>
    (scene.kind === 'title-card' || scene.kind === 'kinetic-text') &&
    frame >= Math.round((scene.startMs / 1000) * fps) &&
    frame < Math.round((scene.endMs / 1000) * fps));
  const posStyle: React.CSSProperties =
    position === 'upper-third'
      ? { top: REEL_LIMITS.top + 24 }
      : centerOnFootage
        ? { top: '46%' }
        : { bottom: 1920 - REEL_LIMITS.bottom + 24 };

  const containerStyle: React.CSSProperties =
    styleType === 'minimal'
      ? {
          backgroundColor: 'transparent',
          padding: '8px 16px',
          textShadow: '0 4px 18px rgba(0,0,0,0.88)',
        }
      : styleType === 'pill'
        ? {
            backgroundColor: 'rgba(11, 14, 20, 0.86)',
            border: `2px solid ${accentColor}`,
            borderRadius: 999,
            padding: '14px 32px',
            boxShadow: '0 12px 30px rgba(0, 0, 0, 0.48)',
          }
        : {
            backgroundColor: 'rgba(10, 12, 18, 0.74)',
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            borderRadius: 20,
            padding: '14px 28px',
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.45)',
          };

  return (
    <div
      style={{
        position: 'absolute',
        left: REEL_LIMITS.inset,
        right: REEL_LIMITS.inset,
        ...posStyle,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 55,
      }}
    >
      <div
        style={{
          ...containerStyle,
          boxSizing: 'border-box',
          overflowWrap: 'anywhere',
          maxWidth: 900,
          direction: 'rtl',
          textAlign: 'center',
          fontFamily: getFontFamily(fontName),
          fontSize: 40,
          fontWeight: 800,
          lineHeight: 1.45,
          transform: `translateY(${interpolate(enter, [0, 1], [12, 0])}px)`,
          opacity: interpolate(enter, [0, 0.4, 1], [0, 0.95, 1]),
        }}
      >
        {activeChunk.map((w, idx) => {
          const isCurrent = currentMs >= w.startMs && currentMs <= w.endMs + 40;
          const isSpoken = currentMs >= w.startMs;
          const highlightHex = w.emphasis ? accentColor : secondaryAccent;

          return (
            <span data-caption=""
              key={`${w.segmentId}-${idx}-${w.startMs}`}
              style={{
                display: 'inline-block',
                maxWidth: '100%',
                marginLeft: 10,
                color: isCurrent
                  ? highlightHex
                  : isSpoken
                    ? inkColor
                    : 'rgba(250, 246, 238, 0.52)',
                transform: isCurrent ? 'scale(1.07)' : 'scale(1)',
                textShadow: isCurrent ? `0 0 16px ${highlightHex}55` : 'none',
              }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
    </div>
  );
};
