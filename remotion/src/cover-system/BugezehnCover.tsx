import React from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import {
  COVER_COLORS,
  COVER_DISPLAY_FONT,
  COVER_FONT,
  COVER_LAYOUT,
  HIGHLIGHT_HEX,
  HighlightTone,
} from './tokens';
import { TornTapeBadge } from './TornTapeBadge';

export interface BugezehnCoverProps {
  /** Episode number for registry/metadata (e.g., 1 -> "01") */
  episodeNumber: number;
  /** First line of the curiosity hook headline (2–4 short Persian words) */
  line1: string;
  /** Second line of the curiosity hook headline (2–4 short Persian words) */
  line2: string;
  /** Exact word or phrase inside line1 or line2 to highlight in accent color */
  highlightText: string;
  /** Accent color for highlightText (terracotta red by default, ochre gold optional) */
  highlightTone?: HighlightTone;
  /** Cognitive bias name shown on the signature hand-torn cobalt-blue paper strip */
  biasName: string;
  /** Path under remotion/public/ for the text-free 9:16 hero illustration */
  artworkSrc: string;
  /** Optional fine-tuning for artwork vertical alignment / zoom */
  artworkScale?: number;
  artworkOffsetY?: number;
  /** Vertical transform origin (e.g. '94%' keeps bottom edge locked while scaling subject upward) */
  artworkOriginY?: string;
  /** Optional subtle brightness/warmth grade to unify artwork cream tone with #FAE7CE */
  artworkFilter?: string;
  /** Optional top cream feather strength (0 = natural studio paper, 1 = full #FAE7CE cover) */
  topFeatherOpacity?: number;
  /** Optional custom headline font size (default 92px; auto-fits long lines) */
  headlineFontSize?: number;
  /** Brand footer signature (defaults to «باگ ذهن») */
  brandFooter?: string;
  /** Optional footer text color override if artwork bottom is dark */
  footerLight?: boolean;
  /** Toggle safe-zone crop guides (3:4 profile grid + 1:1 square) for QA inspection */
  showGuides?: boolean;
}

const HighlightedLine: React.FC<{
  text: string;
  highlightText: string;
  accentHex: string;
}> = ({ text, highlightText, accentHex }) => {
  if (!highlightText || !text.includes(highlightText)) {
    return <>{text}</>;
  }

  const idx = text.indexOf(highlightText);
  const before = text.slice(0, idx);
  const match = text.slice(idx, idx + highlightText.length);
  const after = text.slice(idx + highlightText.length);

  return (
    <>
      {before}
      <span style={{ color: accentHex }}>{match}</span>
      {after}
    </>
  );
};

/**
 * Reusable @bugezehn («باگ ذهن») Instagram Reels Cover System (1080×1920)
 *
 * Visual Architecture:
 * 1. Seamless warm cream paper canvas (#FAE7CE) with subtle paper grain
 * 2. Full-bleed text-free tactile miniature illustration in bottom ~60% with smooth top cream feather
 * 3. Top lockup (strictly aligned across all episodes):
 *    - 2-line ultra-bold Persian hook headline (Vazirmatn 900) with 1–2 terracotta/ochre highlight words
 *    - Signature hand-torn cobalt-blue paper strip containing the cognitive bias name
 * 4. Minimal centered «باگ ذهن» brand signature at bottom edge
 */
export const BugezehnCover: React.FC<BugezehnCoverProps> = ({
  line1,
  line2,
  highlightText,
  highlightTone = 'terracotta',
  biasName,
  artworkSrc,
  artworkScale = 1.12,
  artworkOffsetY = 0,
  artworkOriginY = '94%',
  artworkFilter = 'brightness(1.035) saturate(1.05)',
  topFeatherOpacity = 0.22,
  headlineFontSize,
  brandFooter = 'باگ ذهن',
  footerLight = false,
  showGuides = false,
}) => {
  const accentHex = HIGHLIGHT_HEX[highlightTone];

  // Auto-fit headline font size cleanly based on max line character length
  const longestLine = Math.max(line1.length, line2.length);
  const computedHeadlineSize =
    headlineFontSize ?? (longestLine > 22 ? 112 : longestLine > 18 ? 124 : 136);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COVER_COLORS.cream,
        overflow: 'hidden',
        fontFamily: COVER_FONT,
      }}
    >
      {/* Layer 1: Hero tactile miniature artwork — anchored cleanly to bottom edge (zero seam!) */}
      <AbsoluteFill style={{ overflow: 'hidden' }}>
        <Img
          src={staticFile(artworkSrc)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center bottom',
            transform: `translateY(${artworkOffsetY}px) scale(${artworkScale})`,
            transformOrigin: `50% ${artworkOriginY}`,
            filter: artworkFilter,
          }}
        />
      </AbsoluteFill>

      {/* Layer 2: Subtle top cream feather to unify brightness without erasing studio paper texture */}
      {topFeatherOpacity > 0 && (
        <AbsoluteFill
          style={{
            background: `linear-gradient(
              180deg,
              ${COVER_COLORS.cream} 0%,
              rgba(250, 231, 206, 0.72) 26%,
              rgba(250, 231, 206, 0) 44%
            )`,
            opacity: topFeatherOpacity,
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Layer 3: Subtle warm paper vignette & grain across whole canvas for unified print cohesion */}
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse at 50% 24%, rgba(255,250,242,0.22) 0%, rgba(246,223,193,0) 62%, rgba(168,125,74,0.08) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* Layer 4: Master Typography Lockup (Hook Headline + Hand-Torn Cobalt Bias Strip) */}
      <div
        style={{
          position: 'absolute',
          top: COVER_LAYOUT.headlineTop,
          left: COVER_LAYOUT.sidePadding,
          right: COVER_LAYOUT.sidePadding,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: COVER_LAYOUT.headlineToBadgeGap,
          direction: 'rtl',
          zIndex: 10,
        }}
      >
        {/* Tier 1: 2-Line Ultra-Heavy Display Hook Headline (Lalezar) */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            fontFamily: COVER_DISPLAY_FONT,
            fontWeight: 400,
            fontSize: computedHeadlineSize,
            lineHeight: 1.06,
            letterSpacing: '0em',
            color: COVER_COLORS.ink,
            WebkitTextStroke: '1.5px currentColor',
            paintOrder: 'stroke fill',
          }}
        >
          <div>
            <HighlightedLine text={line1} highlightText={highlightText} accentHex={accentHex} />
          </div>
          <div>
            <HighlightedLine text={line2} highlightText={highlightText} accentHex={accentHex} />
          </div>
        </div>

        {/* Tier 2: Hand-Torn Cobalt Paper Strip with Cognitive Bias Name */}
        <TornTapeBadge label={biasName} />
      </div>

      {/* Layer 5: Minimal Centered Brand Footer («باگ ذهن») */}
      {brandFooter && (
        <div
          style={{
            position: 'absolute',
            bottom: COVER_LAYOUT.footerBottom,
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
              fontFamily: COVER_FONT,
              fontWeight: 900,
              fontSize: 36,
              color: footerLight ? COVER_COLORS.paperWhite : COVER_COLORS.ink,
              letterSpacing: '-0.01em',
              padding: '4px 18px',
              borderRadius: 999,
              textShadow: footerLight
                ? '0 2px 12px rgba(0, 0, 0, 0.55)'
                : '0 0 18px rgba(250, 231, 206, 0.95), 0 0 8px rgba(250, 231, 206, 0.9)',
            }}
          >
            {brandFooter}
          </span>
        </div>
      )}

      {/* Optional QA Safe-Zone Guides (Instagram 3:4 Profile Grid & 1:1 Center) */}
      {showGuides && (
        <AbsoluteFill style={{ pointerEvents: 'none', zIndex: 50 }}>
          {/* 3:4 Profile Grid crop lines (y: 240..1680) */}
          <div
            style={{
              position: 'absolute',
              top: COVER_LAYOUT.grid3x4Top,
              left: 0,
              right: 0,
              bottom: COVER_LAYOUT.height - COVER_LAYOUT.grid3x4Bottom,
              borderTop: '3px dashed rgba(190, 55, 35, 0.85)',
              borderBottom: '3px dashed rgba(190, 55, 35, 0.85)',
            }}
          />
          <div
            style={{
              position: 'absolute',
              top: COVER_LAYOUT.grid3x4Top + 8,
              left: 16,
              backgroundColor: 'rgba(190, 55, 35, 0.9)',
              color: '#fff',
              padding: '4px 10px',
              borderRadius: 6,
              fontSize: 18,
              fontWeight: 700,
            }}
          >
            3:4 Profile Grid Safe Area (1080×1440)
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
