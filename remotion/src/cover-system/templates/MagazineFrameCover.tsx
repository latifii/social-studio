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
 * Print magazine framed editorial cover template:
 * - Outer ivory/light mat border with crisp ink hairline frame
 * - Masthead header strip with brandFooter + episodeLabel
 * - Framed hero artwork window inside bottom ~52%
 */
export const MagazineFrameCover: React.FC<DynamicCoverInputProps> = ({
  cover,
  brandCover,
  showGuides = false,
}) => {
  const { colors, layout, displayFont, bodyFont, brandFooter } = brandCover;
  const lines = cover.headline.split('\n').filter((l) => l.trim().length > 0);
  const longestLine = Math.max(...lines.map((l) => l.length), 1);
  const headlineSize = longestLine > 22 ? 98 : longestLine > 16 ? 112 : 124;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: colors.background,
        overflow: 'hidden',
        fontFamily: getFontFamily(bodyFont),
        padding: 46,
      }}
    >
      {/* Editorial inner hairline border */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          border: `2px solid ${colors.ink}`,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Top Masthead Bar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '22px 34px',
            borderBottom: `2px solid ${colors.ink}`,
            direction: 'rtl',
          }}
        >
          <span
            style={{
              fontFamily: getFontFamily(displayFont),
              fontSize: 38,
              color: colors.ink,
            }}
          >
            {brandFooter}
          </span>
          <span
            style={{
              fontFamily: getFontFamily(bodyFont),
              fontWeight: 700,
              fontSize: 24,
              color: colors.accentSecondary,
            }}
          >
            {cover.episodeLabel || 'ویژه‌نامه'}
          </span>
        </div>

        {/* Editorial Headline Lockup */}
        <div
          style={{
            paddingTop: Math.max(28, layout.headlineTop - 80),
            paddingLeft: 38,
            paddingRight: 38,
            paddingBottom: 28,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: layout.headlineToBadgeGap,
            direction: 'rtl',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              fontFamily: getFontFamily(displayFont),
              fontSize: headlineSize,
              lineHeight: 1.1,
              color: colors.ink,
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
                fontWeight: 800,
                fontSize: 34,
                padding: '10px 32px',
                borderRadius: 999,
              }}
            >
              {cover.badgeText}
            </div>
          )}
        </div>

        {/* Framed Hero Artwork Window */}
        <div
          style={{
            flex: 1,
            margin: '0 34px 34px',
            border: `2px solid ${colors.ink}`,
            overflow: 'hidden',
            position: 'relative',
          }}
        >
          <Img
            src={resolveAssetUrl(cover.rawImageKey)}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: 'center center',
            }}
          />
        </div>
      </div>

      {showGuides && <SafeZoneGuides mode="cover" />}
    </AbsoluteFill>
  );
};
