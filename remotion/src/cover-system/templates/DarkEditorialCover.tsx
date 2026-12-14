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
 * Contrasting dark editorial cover template:
 * - Deep charcoal/obsidian canvas with top editorial hairline & episode tag
 * - Full-bleed text-free artwork blended with moody gradient scrim
 * - Sharp right/center-aligned modern display typography + geometric accent badge
 */
export const DarkEditorialCover: React.FC<DynamicCoverInputProps> = ({
  cover,
  brandCover,
  showGuides = false,
}) => {
  const { colors, layout, displayFont, bodyFont, brandFooter } = brandCover;
  const lines = cover.headline.split('\n').filter((l) => l.trim().length > 0);
  const longestLine = Math.max(...lines.map((l) => l.length), 1);
  const headlineSize = longestLine > 22 ? 96 : longestLine > 16 ? 110 : 122;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: colors.background,
        overflow: 'hidden',
        fontFamily: getFontFamily(bodyFont),
      }}
    >
      {/* Background artwork */}
      <AbsoluteFill>
        <Img
          src={resolveAssetUrl(cover.rawImageKey)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center bottom',
            filter: 'contrast(1.06) brightness(0.9)',
          }}
        />
      </AbsoluteFill>

      {/* Deep editorial vertical scrim */}
      <AbsoluteFill
        style={{
          background: `linear-gradient(180deg, ${colors.background} 0%, ${colors.background}E6 28%, ${colors.background}44 58%, ${colors.background}D9 100%)`,
          pointerEvents: 'none',
        }}
      />

      {/* Subtle grid accent line at top */}
      <div
        style={{
          position: 'absolute',
          top: 76,
          left: 64,
          right: 64,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          direction: 'rtl',
          borderBottom: `1px solid ${colors.ink}26`,
          paddingBottom: 14,
          zIndex: 10,
        }}
      >
        <span
          style={{
            fontFamily: getFontFamily(bodyFont),
            fontWeight: 700,
            fontSize: 24,
            color: colors.accentSecondary,
            letterSpacing: '0.02em',
          }}
        >
          {cover.episodeLabel || brandFooter}
        </span>
        <span
          style={{
            width: 14,
            height: 14,
            borderRadius: 999,
            backgroundColor: colors.accentPrimary,
            boxShadow: `0 0 14px ${colors.accentPrimary}`,
          }}
        />
      </div>

      {/* Main editorial typography lockup */}
      <div
        style={{
          position: 'absolute',
          top: layout.headlineTop + 20,
          left: 64,
          right: 64,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: layout.headlineToBadgeGap,
          direction: 'rtl',
          zIndex: 12,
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
            lineHeight: 1.15,
            color: colors.ink,
            textShadow: '0 8px 32px rgba(0,0,0,0.75)',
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
              fontSize: 42,
              padding: '14px 36px',
              borderRadius: 14,
              border: `2px solid ${colors.accentSecondary}88`,
              boxShadow: '0 10px 26px rgba(0, 0, 0, 0.45)',
            }}
          >
            {cover.badgeText}
          </div>
        )}
      </div>

      {/* Footer signature */}
      {brandFooter && (
        <div
          style={{
            position: 'absolute',
            bottom: 44,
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
              fontWeight: 800,
              fontSize: 32,
              color: colors.ink,
              opacity: 0.9,
              padding: '6px 22px',
              borderRadius: 999,
              border: `1px solid ${colors.ink}33`,
              backgroundColor: `${colors.background}99`,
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
