import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT_FAMILY } from '../theme';

export const KineticHeadline: React.FC<{
  text: string;
  accentWord?: string;
  accentColor?: string;
  fontSize?: number;
  delayFrames?: number;
  align?: 'center' | 'right';
}> = ({
  text,
  accentWord,
  accentColor = COLORS.gold,
  fontSize = 62,
  delayFrames = 0,
  align = 'center',
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = text.split(' ');

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: align === 'center' ? 'center' : 'flex-start',
        gap: '10px 14px',
        direction: 'rtl',
        fontFamily: FONT_FAMILY,
        fontWeight: 900,
        fontSize,
        lineHeight: 1.2,
        textShadow: '0 8px 28px rgba(0,0,0,0.72)',
      }}
    >
      {words.map((word, idx) => {
        const wordStart = delayFrames + idx * 2;
        const progress = spring({
          frame: frame - wordStart,
          fps,
          config: { damping: 18, stiffness: 230, mass: 0.65 },
        });
        const y = interpolate(progress, [0, 1], [58, 0]);
        const opacity = interpolate(progress, [0, 0.45, 1], [0, 0.9, 1]);
        const isAccent = accentWord && word.includes(accentWord);

        return (
          <span
            key={`${word}-${idx}`}
            style={{ display: 'inline-block', overflow: 'hidden', paddingBottom: 4 }}
          >
            <span
              style={{
                display: 'inline-block',
                transform: `translateY(${y}px)`,
                opacity,
                color: isAccent ? accentColor : COLORS.cream,
              }}
            >
              {word}
            </span>
          </span>
        );
      })}
    </div>
  );
};

/** Compact, ultra-clean editorial badge with vector icon + 1-3 words + animated SVG underline */
export const EditorialTag: React.FC<{
  icon: React.ReactNode;
  label: string;
  sublabel?: string;
  accentColor?: string;
  delayFrames?: number;
  showUnderline?: boolean;
}> = ({
  icon,
  label,
  sublabel,
  accentColor = COLORS.gold,
  delayFrames = 3,
  showUnderline = false,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame: frame - delayFrames,
    fps,
    config: { damping: 18, stiffness: 220, mass: 0.7 },
  });
  const lineDraw = interpolate(frame - delayFrames, [8, 28], [220, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      style={{
        display: 'inline-flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        transform: `translateY(${interpolate(enter, [0, 1], [-22, 0])}px) scale(${interpolate(enter, [0, 1], [0.9, 1])})`,
        opacity: interpolate(enter, [0, 0.4, 1], [0, 0.95, 1]),
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 14,
          direction: 'rtl',
          backgroundColor: 'rgba(12, 14, 20, 0.76)',
          backdropFilter: 'blur(12px)',
          border: `1.5px solid ${accentColor}88`,
          borderRadius: 999,
          padding: '12px 26px 12px 28px',
          boxShadow: `0 12px 32px rgba(0,0,0,0.45), 0 0 22px ${accentColor}22`,
          fontFamily: FONT_FAMILY,
        }}
      >
        <div
          style={{
            width: 42,
            height: 42,
            borderRadius: '50%',
            backgroundColor: `${accentColor}22`,
            border: `1.5px solid ${accentColor}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: accentColor,
            flexShrink: 0,
          }}
        >
          {icon}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
          <span style={{ fontSize: 34, fontWeight: 900, color: COLORS.cream, lineHeight: 1.15 }}>
            {label}
          </span>
          {sublabel && (
            <span style={{ fontSize: 20, fontWeight: 700, color: accentColor, letterSpacing: 1.2 }}>
              {sublabel}
            </span>
          )}
        </div>
      </div>

      {showUnderline && (
        <svg width="210" height="14" viewBox="0 0 210 14" style={{ overflow: 'visible' }}>
          <path
            d="M 10 9 Q 105 2 200 8"
            fill="none"
            stroke={accentColor}
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray="220"
            strokeDashoffset={lineDraw}
          />
        </svg>
      )}
    </div>
  );
};

/** Vox-style editorial callout: animated SVG marker ring + leader line + concise icon tag */
export const CalloutMarker: React.FC<{
  icon: React.ReactNode;
  label: string;
  accentColor?: string;
  x?: number;
  y?: number;
  delayFrames?: number;
}> = ({ icon, label, accentColor = COLORS.coral, x = 210, y = 480, delayFrames = 4 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const ringProgress = interpolate(frame - delayFrames, [0, 16], [170, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const lineProgress = interpolate(frame - delayFrames, [10, 24], [140, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const tagIn = spring({
    frame: frame - (delayFrames + 14),
    fps,
    config: { damping: 16, stiffness: 220, mass: 0.7 },
  });

  return (
    <div style={{ position: 'absolute', left: x, top: y, pointerEvents: 'none' }}>
      <svg width="340" height="170" viewBox="0 0 340 170" style={{ overflow: 'visible' }}>
        {/* Pulsing outer halo */}
        <circle
          cx="36"
          cy="130"
          r={24 + Math.sin(frame * 0.25) * 3}
          fill="none"
          stroke={accentColor}
          strokeWidth="2"
          opacity={0.35}
        />
        {/* Crisp drawn target ring */}
        <circle
          cx="36"
          cy="130"
          r="20"
          fill={`${accentColor}22`}
          stroke={accentColor}
          strokeWidth="3.5"
          strokeDasharray="170"
          strokeDashoffset={ringProgress}
        />
        <circle cx="36" cy="130" r="5" fill={accentColor} opacity={ringProgress < 120 ? 1 : 0} />
        {/* Diagonal editorial leader line */}
        <polyline
          points="52,116 112,56 172,56"
          fill="none"
          stroke={accentColor}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="140"
          strokeDashoffset={lineProgress}
        />
      </svg>

      <div
        style={{
          position: 'absolute',
          left: 170,
          top: 24,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 10,
          direction: 'rtl',
          backgroundColor: 'rgba(12, 14, 20, 0.84)',
          border: `1.5px solid ${accentColor}`,
          borderRadius: 16,
          padding: '10px 20px',
          fontFamily: FONT_FAMILY,
          boxShadow: `0 10px 28px rgba(0,0,0,0.5), 0 0 18px ${accentColor}33`,
          transform: `translateX(${interpolate(tagIn, [0, 1], [-18, 0])}px) scale(${interpolate(tagIn, [0, 1], [0.9, 1])})`,
          opacity: tagIn,
          whiteSpace: 'nowrap',
        }}
      >
        <span style={{ color: accentColor, display: 'flex' }}>{icon}</span>
        <span style={{ fontSize: 28, fontWeight: 900, color: COLORS.cream }}>{label}</span>
      </div>
    </div>
  );
};
