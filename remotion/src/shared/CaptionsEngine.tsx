import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { CaptionWord, VideoScene, VideoProps } from '@studio/schema';
import { REEL_LIMITS, captionGroups } from '@studio/schema/quality';
import { getFontFamily } from './fonts';

export interface CaptionsEngineProps {
  captions: CaptionWord[];
  scenes: VideoScene[];
  styleType: VideoProps['brand']['captions']['style'];
  fontSize?: number;
  lowerOffset?: number;
  motion?: VideoProps['brand']['captions']['motion'];
  position: 'lower-third' | 'center' | 'upper-third';
  hasStepBadge?: boolean;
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
  fontSize = 40,
  lowerOffset = 0,
  motion = 'none',
  position,
  hasStepBadge,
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
    frame: localFrame + 1,
    fps,
    config: { damping: 18, stiffness: 280, mass: 0.55 },
  });

  // Match Sequence boundaries exactly, including captions spanning cuts.
  const scene = scenes.find(s =>
    frame >= Math.round((s.startMs / 1000) * fps) &&
    frame < Math.round((s.endMs / 1000) * fps));
  const placement = scene?.captionPosition ?? position;
  const centerOnFootage = placement === 'center' &&
    scene?.kind !== 'title-card' && scene?.kind !== 'kinetic-text';
  const posStyle: React.CSSProperties =
    placement === 'upper-third'
      ? { top: REEL_LIMITS.top + (hasStepBadge || scene?.overlayBadge ? 136 : 24) }
      : centerOnFootage
        ? { top: '46%' }
        : { bottom: 1920 - REEL_LIMITS.bottom + 24 - lowerOffset };

  const containerStyle: React.CSSProperties =
    styleType === 'paper' ? { background: '#fff8e7', padding: '12px 30px', borderRadius: 8, boxShadow: '0 6px 0 #161619' }
    : styleType === 'cinema' ? { background: '#080809', padding: '10px 38px', width: '100%' }
    : styleType === 'minimal' || styleType === 'outline' || styleType === 'yellow' || styleType === 'marker'
      ? {
          backgroundColor: 'transparent',
          WebkitTextStroke: styleType === 'outline' ? '5px #090911' : undefined,
          paintOrder: 'stroke fill',
          padding: '8px 16px',
          textShadow: '0 2px 4px #000, 0 0 12px #000, 0 0 2px #000',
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
          fontSize,
          fontWeight: 800,
          lineHeight: 1.45,
          transform: motion !== 'bounce' ? undefined : `translateY(${interpolate(enter, [0, 1], [12, 0])}px)`,
          opacity: motion === 'none' ? 1 : interpolate(enter, [0, 1], [0.35, 1]),
        }}
      >
        {activeChunk.map((w, idx) => {
          const live = currentMs >= w.startMs && currentMs < w.endMs;
          const marker = styleType === 'marker' && live;
          const highlight = styleType === 'word-highlight' || styleType === 'pill';
          const color = styleType === 'paper' ? '#17171a'
            : marker ? '#101016'
            : styleType === 'yellow' ? '#ffda36'
            : highlight && live ? (w.emphasis ? accentColor : secondaryAccent)
            : highlight && currentMs < w.startMs ? 'rgba(250,246,238,0.78)' : inkColor;
          return (
            <span data-caption=""
              key={`${w.segmentId}-${idx}-${w.startMs}`}
              style={{
                display: 'inline-block',
                maxWidth: '100%',
                marginLeft: 10,
                color,
                backgroundColor: marker ? '#a4ffbb' : undefined,
                paddingInline: styleType === 'marker' ? 6 : 0,
                borderRadius: 8,
                transform: motion === 'bounce' && live ? 'scale(1.07)' : undefined,
                textShadow: marker ? 'none' : 'inherit',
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
