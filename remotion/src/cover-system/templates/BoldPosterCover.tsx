import React from 'react';
import { AbsoluteFill, Img } from 'remotion';
import { DynamicCoverInputProps } from '@studio/schema';
import { resolveAssetUrl } from '../../shared/assets';
import { getFontFamily } from '../../shared/fonts';
import { SafeZoneGuides } from '../../shared/SafeZoneGuides';

const HighlightedLine: React.FC<{
  text: string;
  highlightWords?: string[];
  accentHex: string;
}> = ({ text, highlightWords = [], accentHex }) => {
  const words = highlightWords.filter((w) => w.trim().length > 0 && text.includes(w));
  if (words.length === 0) return <>{text}</>;
  const target = words[0];
  const idx = text.indexOf(target);
  return (
    <>
      {text.slice(0, idx)}
      <span style={{ color: accentHex }}>{text.slice(idx, idx + target.length)}</span>
      {text.slice(idx + target.length)}
    </>
  );
};

/**
 * Bold high-contrast poster cover template:
 * - Full-bleed artwork with strong top/bottom contrast blocks
 * - Oversized display typography + sharp angled sticker badge
 */
export const BoldPosterCover: React.FC<DynamicCoverInputProps> = ({
  cover,
  brandCover,
  showGuides = false,
}) => {
  const { colors, layout, displayFont, bodyFont, brandFooter } = brandCover;
  const lines = cover.headline.split('\n').filter((l) => l.trim().length > 0);
  const longestLine = Math.max(...lines.map((l) => l.length), 1);
  const headlineSize = longestLine > 22 ? 104 : longestLine > 16 ? 118 : 132;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: colors.background,
        overflow: 'hidden',
        fontFamily: getFontFamily(bodyFont),
      }}
    >
      {/* Full-bleed background visual */}
      <AbsoluteFill>
        <Img
          src={resolveAssetUrl(cover.rawImageKey)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center bottom',
            filter: 'contrast(1.12) saturate(1.08)',
          }}
        />
      </AbsoluteFill>

      {/* Bold top color-block & bottom scrim */}
      <AbsoluteFill
        style={{
          background: `linear-gradient(180deg, ${colors.background} 0%, ${colors.background}F2 34%, ${colors.background}33 62%, ${colors.background}EB 100%)`,
          pointerEvents: 'none',
        }}
      />

      {/* Top accent stripe */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 16,
          backgroundColor: colors.accentPrimary,
          zIndex: 20,
        }}
      />

      {/* Poster Headline + Angled Sticker Badge */}
      <div
        style={{
          position: 'absolute',
          top: layout.headlineTop,
          left: 56,
          right: 56,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: layout.headlineToBadgeGap,
          direction: 'rtl',
          zIndex: 15,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            fontFamily: getFontFamily(displayFont),
            fontWeight: 900,
            fontSize: headlineSize,
            lineHeight: 1.08,
            color: colors.ink,
            textShadow: '0 10px 28px rgba(0, 0, 0, 0.65)',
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
          <div
            style={{
              backgroundColor: colors.badgeBg,
              color: colors.badgeText,
              fontFamily: getFontFamily(bodyFont),
              fontWeight: 900,
              fontSize: 44,
              padding: '12px 38px',
              borderRadius: 10,
              transform: 'rotate(-1.5deg)',
              boxShadow: '0 12px 28px rgba(0, 0, 0, 0.5)',
            }}
          >
            {cover.badgeText}
          </div>
        )}
      </div>

      {/* Bottom brand stamp */}
      {brandFooter && (
        <div
          style={{
            position: 'absolute',
            bottom: 44,
            left: 0,
            right: 0,
            display: 'flex',
            justifyContent: 'center',
            zIndex: 15,
            pointerEvents: 'none',
          }}
        >
          <span
            style={{
              direction: 'rtl',
              fontFamily: getFontFamily(bodyFont),
              fontWeight: 900,
              fontSize: 34,
              color: colors.background,
              backgroundColor: colors.accentPrimary,
              padding: '6px 26px',
              borderRadius: 8,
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
