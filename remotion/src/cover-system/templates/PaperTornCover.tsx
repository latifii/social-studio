import React from 'react';
import { AbsoluteFill, Img } from 'remotion';
import { DynamicCoverInputProps } from '@studio/schema';
import { resolveAssetUrl } from '../../shared/assets';
import { getFontFamily } from '../../shared/fonts';
import { SafeZoneGuides } from '../../shared/SafeZoneGuides';
import { TornTapeBadge } from '../TornTapeBadge';

const HighlightedLine: React.FC<{
  text: string;
  highlightWords?: string[];
  accentHex: string;
}> = ({ text, highlightWords = [], accentHex }) => {
  const words = highlightWords.filter((w) => w.trim().length > 0 && text.includes(w));
  if (words.length === 0) return <>{text}</>;

  // Highlight first matching phrase cleanly
  const target = words[0];
  const idx = text.indexOf(target);
  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + target.length);
  const after = text.slice(idx + target.length);

  return (
    <>
      {before}
      <span style={{ color: accentHex }}>{match}</span>
      {after}
    </>
  );
};

export const PaperTornCover: React.FC<DynamicCoverInputProps> = ({
  cover,
  brandCover,
  showGuides = false,
}) => {
  const { colors, layout, displayFont, bodyFont, brandFooter } = brandCover;
  const lines = cover.headline.split('\n').filter((l) => l.trim().length > 0);
  const longestLine = Math.max(...lines.map((l) => l.length), 1);
  const headlineSize = longestLine > 22 ? 112 : longestLine > 18 ? 124 : 134;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: colors.background,
        overflow: 'hidden',
        fontFamily: getFontFamily(bodyFont),
      }}
    >
      {/* Hero text-free artwork */}
      <AbsoluteFill style={{ overflow: 'hidden' }}>
        <Img
          src={resolveAssetUrl(cover.rawImageKey)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center bottom',
            transform: 'scale(1.12)',
            transformOrigin: '50% 94%',
          }}
        />
      </AbsoluteFill>

      {/* Top background feather */}
      <AbsoluteFill
        style={{
          background: `linear-gradient(180deg, ${colors.background} 0%, ${colors.background}B8 26%, transparent 45%)`,
          opacity: 0.35,
          pointerEvents: 'none',
        }}
      />

      {/* Warm print vignette */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse at 50% 24%, rgba(255,250,242,0.22) 0%, rgba(246,223,193,0) 62%, rgba(168,125,74,0.08) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Master Typography Lockup */}
      <div
        style={{
          position: 'absolute',
          top: layout.headlineTop,
          left: 54,
          right: 54,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: layout.headlineToBadgeGap,
          direction: 'rtl',
          zIndex: 10,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            fontFamily: getFontFamily(displayFont),
            fontWeight: 400,
            fontSize: headlineSize,
            lineHeight: 1.08,
            color: colors.ink,
            WebkitTextStroke: '1.5px currentColor',
            paintOrder: 'stroke fill',
          }}
        >
          {lines.map((line, i) => (
            <div key={i}>
              <HighlightedLine
                text={line}
                highlightWords={cover.highlightWords}
                accentHex={colors.accentPrimary}
              />
            </div>
          ))}
        </div>

        {cover.badgeText && (
          <TornTapeBadge
            label={cover.badgeText}
            bgColor={colors.badgeBg}
            textColor={colors.badgeText}
            displayFont={displayFont}
          />
        )}
      </div>

      {/* Centered Brand Footer */}
      {brandFooter && (
        <div
          style={{
            position: 'absolute',
            bottom: 40,
            left: 0,
            right: 0,
            display: 'flex',
            justifyContent: 'center',
            zIndex: 12,
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              direction: 'rtl',
              fontFamily: getFontFamily(bodyFont),
              fontWeight: 900,
              fontSize: 36,
              color: colors.ink,
              padding: '4px 18px',
              borderRadius: 999,
              textShadow: `0 0 18px ${colors.background}, 0 0 8px ${colors.background}`,
            }}
          >
            {brandFooter}
          </span>
        </div>
      )}

      {showGuides && <SafeZoneGuides mode="cover" />}
    </AbsoluteFill>
  );
};
