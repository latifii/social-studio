import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { CaptionWord } from '@studio/schema';
import { getFontFamily } from './fonts';

export interface CaptionsEngineProps {
  captions: CaptionWord[];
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

  if (captions.length === 0) return null;

  // Group words into chunks of up to 5 words within the same segmentId
  const chunks: CaptionWord[][] = [];
  for (const word of captions) {
    const last = chunks[chunks.length - 1];
    if (last && last[0].segmentId === word.segmentId && last.length < 5) {
      last.push(word);
    } else {
      chunks.push([word]);
    }
  }

  const activeChunk = chunks.find((chunk) => {
    const start = chunk[0].startMs;
    const end = chunk[chunk.length - 1].endMs;
    return currentMs >= start && currentMs <= end + 120;
  });

  if (!activeChunk) return null;

  const chunkStartFrame = Math.floor((activeChunk[0].startMs / 1000) * fps);
  const localFrame = Math.max(0, frame - chunkStartFrame);
  const enter = spring({
    frame: localFrame,
    fps,
    config: { damping: 18, stiffness: 280, mass: 0.55 },
  });

  const posStyle: React.CSSProperties =
    position === 'upper-third'
      ? { top: 280 }
      : position === 'center'
        ? { top: '46%' }
        : { bottom: 250 };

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
        left: 60,
        right: 60,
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
            <span
              key={`${w.segmentId}-${idx}-${w.startMs}`}
              style={{
                display: 'inline-block',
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
