import React from 'react';
import {
  AbsoluteFill,
  Easing,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type { SceneMotionGraphic, VideoScene } from '@studio/schema';
import { REEL_LIMITS } from '@studio/schema/quality';
import { getFontFamily } from './fonts';

interface MotionTheme {
  bg: string;
  ink: string;
  accent: string;
  accentSecondary: string;
  handle: string;
  displayFont: string;
  bodyFont: string;
  motionPreset?: string;
  upperCaptions: boolean;
  alternateLayout?: boolean;
}

// Keep the full-bleed backdrop independent of the text area. Reserve two
// caption lines plus padding and entrance travel, even between caption groups.
function MotionContent({ theme, inset, gap, children }: {
  theme: MotionTheme;
  inset: number;
  gap?: number;
  children: React.ReactNode;
}) {
  const top = theme.upperCaptions ? REEL_LIMITS.top + 236 : 400;
  const bottom = REEL_LIMITS.bottom - (theme.upperCaptions ? 64 : 216);
  const content = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const el = content.current;
    if (!el) return;
    // Measure before transforms so player zoom and spring animations don't
    // change the fit. Recalculate when local fonts finish loading.
    const fit = () => {
      const scale = Math.min(1, (bottom - top) / Math.max(1, el.offsetHeight));
      el.style.transform = 'scale(' + scale + ')';
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [top, bottom]);

  return (
    <div style={{ position: 'absolute', top, height: bottom - top, left: inset, right: inset,
      display: 'flex', alignItems: 'center', direction: 'rtl' }}>
      <div ref={content} style={{ width: '100%', minWidth: 0, display: 'flex',
        flexDirection: 'column', alignItems: 'center', gap, overflowWrap: 'anywhere' }}>
        {children}
      </div>
    </div>
  );
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (full.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(full)) {
    return 0.1;
  }
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function isLightColor(hex: string): boolean {
  return hexLuminance(hex) > 0.42;
}

export function pickContrastText(bgHex: string, preferredInk?: string): string {
  const bgLight = isLightColor(bgHex);
  if (preferredInk) {
    const inkLight = isLightColor(preferredInk);
    if (bgLight !== inkLight) return preferredInk;
  }
  return bgLight ? '#17171A' : '#FAF6EE';
}

/**
 * Ambient editorial texture layer: radial spotlight + subtle drifting halftone grid + corner framing ticks.
 */
const EditorialBackdrop: React.FC<{
  bg: string;
  accent: string;
  accentSecondary: string;
  variant?: 'dark' | 'vox';
}> = ({ bg, accent, accentSecondary, variant = 'dark' }) => {
  const frame = useCurrentFrame();
  const driftX = interpolate(frame, [0, 180], [0, 28], { extrapolateRight: 'extend' });
  const driftY = interpolate(frame, [0, 180], [0, -20], { extrapolateRight: 'extend' });
  const pulse = 0.85 + Math.sin(frame / 18) * 0.15;

  const isLightBackdrop = variant === 'vox' || isLightColor(bg);
  const baseBg = variant === 'vox' ? '#F5EFE2' : bg;
  const dotColor = isLightBackdrop ? 'rgba(20, 33, 61, 0.10)' : `${accent}22`;

  return (
    <AbsoluteFill style={{ backgroundColor: baseBg, overflow: 'hidden' }}>
      {/* Radial depth glow */}
      <AbsoluteFill
        style={{
          background:
            variant === 'vox'
              ? `radial-gradient(circle at 50% 30%, rgba(255,255,255,0.75) 0%, #EFE5D1 65%, #E3D5BA 100%)`
              : isLightBackdrop
                ? `radial-gradient(circle at 50% 32%, rgba(255,255,255,0.58) 0%, ${accent}14 42%, ${bg} 82%)`
                : `radial-gradient(circle at 50% 32%, ${accent}2E 0%, ${accentSecondary}12 36%, ${bg} 74%)`,
          opacity: pulse,
        }}
      />

      {/* Subtle drifting halftone dot texture */}
      <AbsoluteFill
        style={{
          backgroundImage: `radial-gradient(${dotColor} 2px, transparent 2px)`,
          backgroundSize: '34px 34px',
          backgroundPosition: `${driftX}px ${driftY}px`,
          opacity: 0.65,
        }}
      />

      {/* Subtle editorial frame border */}
      <div
        style={{
          position: 'absolute',
          inset: 38,
          borderRadius: 28,
          border: `1.5px solid ${isLightBackdrop ? 'rgba(20,33,61,0.14)' : 'rgba(255,255,255,0.08)'}`,
          pointerEvents: 'none',
        }}
      />
    </AbsoluteFill>
  );
};

/**
 * Masked word-by-word baseline wipe reveal (from kinetic-typography skill).
 * Uses overflow:hidden per word so glyphs rise cleanly out of their baseline.
 */
const MaskedWordReveal: React.FC<{
  text: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  accent: string;
  startFrame?: number;
  staggerFrames?: number;
  highlightLastWords?: number;
}> = ({
  text,
  fontFamily,
  fontSize,
  color,
  accent,
  startFrame = 3,
  staggerFrames = 3,
  highlightLastWords = 1,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const words = text.trim().split(/\s+/).filter(Boolean);

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'center',
        alignItems: 'center',
        columnGap: 18,
        rowGap: 10,
        direction: 'rtl',
        textAlign: 'center',
        fontFamily,
        fontSize,
        fontWeight: 900,
        lineHeight: 1.22,
      }}
    >
      {words.map((word, idx) => {
        const delay = startFrame + idx * staggerFrames;
        const progress = spring({
          frame: frame - delay,
          fps,
          config: { damping: 18, stiffness: 220, mass: 0.8 },
        });
        const translateY = interpolate(progress, [0, 1], [115, 0]);
        const opacity = interpolate(progress, [0, 0.35, 1], [0, 1, 1]);
        const isHighlighted = words.length >= 2 && idx >= words.length - highlightLastWords;

        return (
          <span
            key={`${word}-${idx}`}
            style={{
              display: 'inline-block',
              overflow: 'hidden',
              paddingBottom: 6,
              paddingTop: 4,
            }}
          >
            <span
              style={{
                display: 'inline-block',
                color: isHighlighted ? accent : color,
                transform: `translateY(${translateY}%)`,
                opacity,
                textShadow: isHighlighted
                  ? `0 8px 28px ${accent}38`
                  : isLightColor(color)
                    ? '0 6px 24px rgba(0,0,0,0.35)'
                    : '0 2px 10px rgba(23,23,26,0.10)',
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

/**
 * 1. Kinetic Slam Scene: Masked word-by-word reveal + animated accent sweep bar + optional badge & subtitle.
 */
const KineticSlamScene: React.FC<{
  text: string;
  mg?: SceneMotionGraphic;
  theme: MotionTheme;
  durationFrames: number;
}> = ({ text, mg, theme, durationFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const cardIn = spring({ frame, fps, config: { damping: 17, stiffness: 210 } });
  const ruleWidth = interpolate(frame, [4, 24], [0, 220], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const subIn = spring({ frame: frame - 14, fps, config: { damping: 20, stiffness: 190 } });
  const exitOpacity = interpolate(frame, [Math.max(1, durationFrames - 8), durationFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const fontSize = text.length > 34 ? 66 : text.length > 22 ? 78 : 88;
  const lightBrand = isLightColor(theme.bg);
  const cardTextColor = lightBrand
    ? pickContrastText('#FFFBF2', theme.ink)
    : pickContrastText('#121622', theme.ink);
  const subtitleColor = lightBrand ? 'rgba(23, 23, 26, 0.74)' : 'rgba(255,255,255,0.82)';

  return (
    <AbsoluteFill style={{ opacity: exitOpacity }}>
      <EditorialBackdrop
        bg={theme.bg}
        accent={theme.accent}
        accentSecondary={theme.accentSecondary}
      />

      <MotionContent theme={theme} inset={78}>
        <div
          style={{
            width: '100%',
            padding: '54px 48px',
            borderRadius: 34,
            border: `2px solid ${theme.accent}${lightBrand ? '77' : '66'}`,
            background: lightBrand
              ? 'linear-gradient(145deg, rgba(255,252,245,0.96) 0%, rgba(250,242,226,0.92) 100%)'
              : 'linear-gradient(145deg, rgba(18,22,34,0.88) 0%, rgba(10,12,20,0.78) 100%)',
            boxShadow: lightBrand
              ? `0 24px 60px rgba(23,23,26,0.14), 0 0 36px ${theme.accent}1A`
              : `0 28px 70px rgba(0,0,0,0.55), 0 0 48px ${theme.accent}1E`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 26,
            transform: `scale(${interpolate(cardIn, [0, 1], [0.92, 1])}) translateY(${interpolate(cardIn, [0, 1], [28, 0])}px)`,
          }}
        >
          {mg?.accentBadge && (
            <div
              style={{
                padding: '8px 24px',
                borderRadius: 999,
                backgroundColor: `${theme.accent}${lightBrand ? '18' : '22'}`,
                border: `1.5px solid ${theme.accent}`,
                color: theme.accent,
                fontFamily: getFontFamily(theme.bodyFont),
                fontSize: 28,
                fontWeight: 800,
              }}
            >
              {mg.accentBadge}
            </div>
          )}

          <div
            style={{
              width: ruleWidth,
              height: 6,
              borderRadius: 999,
              background: `linear-gradient(90deg, ${theme.accentSecondary}, ${theme.accent})`,
            }}
          />

          <MaskedWordReveal
            text={text}
            fontFamily={getFontFamily(theme.displayFont)}
            fontSize={fontSize}
            color={cardTextColor}
            accent={theme.accent}
          />

          {mg?.subtitle && (
            <div
              style={{
                fontFamily: getFontFamily(theme.bodyFont),
                fontSize: 34,
                fontWeight: 600,
                color: subtitleColor,
                textAlign: 'center',
                lineHeight: 1.45,
                opacity: subIn,
                transform: `translateY(${interpolate(subIn, [0, 1], [14, 0])}px)`,
              }}
            >
              {mg.subtitle}
            </div>
          )}
        </div>
      </MotionContent>
    </AbsoluteFill>
  );
};

/**
 * 2. Vox-Style Documentary Paper Card (from vox-explainer skill):
 * Stepped crisp motion, cream editorial paper aesthetic, tilted accent tape, halftone backdrop.
 */
const VoxPaperScene: React.FC<{
  text: string;
  mg?: SceneMotionGraphic;
  theme: MotionTheme;
  durationFrames: number;
}> = ({ text, mg, theme, durationFrames }) => {
  const rawFrame = useCurrentFrame();
  // Stepped on twos (15fps feel on 30fps timeline) for authentic Vox editorial rhythm
  const frame = Math.floor(rawFrame / 2) * 2;
  const { fps } = useVideoConfig();

  const cardPop = spring({ frame, fps, config: { damping: 16, stiffness: 250 } });
  const tapePop = spring({ frame: frame - 4, fps, config: { damping: 14, stiffness: 280 } });
  const exitOpacity = interpolate(
    rawFrame,
    [Math.max(1, durationFrames - 7), durationFrames],
    [1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );

  const inkDark = '#14213D';
  const accentRed = '#C4322B';

  return (
    <AbsoluteFill style={{ opacity: exitOpacity }}>
      <EditorialBackdrop bg={theme.bg} accent={accentRed} accentSecondary={theme.accent} variant="vox" />

      <MotionContent theme={theme} inset={72}>
        <div
          style={{
            position: 'relative',
            width: '100%',
            backgroundColor: '#FBF7EE',
            border: `4px solid ${inkDark}`,
            borderRadius: 14,
            padding: '64px 48px 52px',
            boxShadow: `14px 16px 0px ${inkDark}`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 24,
            transform: `translateY(${interpolate(cardPop, [0, 1], [44, 0])}px) rotate(${interpolate(cardPop, [0, 1], [-2.5, -0.6])}deg)`,
          }}
        >
          {/* Top torn-tape editorial badge */}
          <div
            style={{
              position: 'absolute',
              top: -28,
              backgroundColor: theme.accent,
              color: pickContrastText(theme.accent),
              border: `3px solid ${inkDark}`,
              padding: '8px 32px',
              fontFamily: getFontFamily(theme.bodyFont),
              fontSize: 30,
              fontWeight: 900,
              transform: `rotate(2deg) scale(${interpolate(tapePop, [0, 1], [0.7, 1])})`,
              boxShadow: `5px 5px 0px ${inkDark}`,
            }}
          >
            {mg?.accentBadge || theme.handle}
          </div>

          <MaskedWordReveal
            text={text}
            fontFamily={getFontFamily(theme.displayFont)}
            fontSize={text.length > 28 ? 72 : 84}
            color={inkDark}
            accent={accentRed}
            startFrame={4}
            staggerFrames={3}
          />

          {mg?.subtitle && (
            <div
              style={{
                fontFamily: getFontFamily(theme.bodyFont),
                fontSize: 32,
                fontWeight: 700,
                color: '#3A4660',
                textAlign: 'center',
                lineHeight: 1.4,
              }}
            >
              {mg.subtitle}
            </div>
          )}

          <div
            style={{
              marginTop: 8,
              fontFamily: getFontFamily(theme.bodyFont),
              fontSize: 24,
              fontWeight: 800,
              color: accentRed,
              letterSpacing: 0.5,
            }}
          >
            {theme.handle}
          </div>
        </div>
      </MotionContent>
    </AbsoluteFill>
  );
};

/**
 * 3. Comparison Split Scene (Option A vs Option B / Before vs After).
 */
const ComparisonSplitScene: React.FC<{
  text: string;
  mg: SceneMotionGraphic;
  theme: MotionTheme;
  durationFrames: number;
}> = ({ text, mg, theme, durationFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const headerIn = spring({ frame, fps, config: { damping: 18, stiffness: 220 } });
  const leftIn = spring({ frame: frame - 6, fps, config: { damping: 16, stiffness: 210 } });
  const rightIn = spring({ frame: frame - 14, fps, config: { damping: 16, stiffness: 210 } });
  const vsPop = spring({ frame: frame - 10, fps, config: { damping: 13, stiffness: 260 } });
  const exitOpacity = interpolate(frame, [Math.max(1, durationFrames - 8), durationFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const sideBySide = theme.alternateLayout;
  const leftLabel = mg.compareLeft || 'گزینه اول';
  const rightLabel = mg.compareRight || 'گزینه دوم';
  const lightBrand = isLightColor(theme.bg);
  const headerColor = pickContrastText(theme.bg, theme.ink);
  const card1TextColor = lightBrand
    ? pickContrastText('#FFFBF2', theme.ink)
    : 'rgba(255,255,255,0.88)';

  return (
    <AbsoluteFill style={{ opacity: exitOpacity }}>
      <EditorialBackdrop
        bg={theme.bg}
        accent={theme.accent}
        accentSecondary={theme.accentSecondary}
      />

      <MotionContent theme={theme} inset={64} gap={28}>
        <div
          style={{
            fontFamily: getFontFamily(theme.displayFont),
            fontSize: 64,
            fontWeight: 900,
            color: headerColor,
            textAlign: 'center',
            opacity: headerIn,
            transform: `translateY(${interpolate(headerIn, [0, 1], [-24, 0])}px)`,
          }}
        >
          {text}
        </div>

        <div
          style={{
            width: '100%',
            display: 'flex',
            flexDirection: sideBySide ? 'row' : 'column',
            gap: sideBySide ? 14 : 18,
            alignItems: 'center',
          }}
        >
          {/* Card 1 (Anchor / Before) */}
          <div
            style={{
              width: '100%',
              boxSizing: 'border-box',
              flex: sideBySide ? '1 1 0' : undefined,
              minWidth: 0,
              lineHeight: 1.35,
              padding: sideBySide ? '40px 18px' : '26px 36px',
              borderRadius: 28,
              backgroundColor: lightBrand ? 'rgba(255, 252, 245, 0.92)' : 'rgba(20, 24, 36, 0.86)',
              border: lightBrand
                ? '2px solid rgba(23, 23, 26, 0.16)'
                : '2px solid rgba(255,255,255,0.16)',
              textAlign: 'center',
              fontFamily: getFontFamily(theme.displayFont),
              fontSize: sideBySide ? 46 : 54,
              fontWeight: 800,
              color: card1TextColor,
              transform: `translateX(${interpolate(leftIn, [0, 1], [80, 0])}px)`,
              opacity: leftIn,
              boxShadow: lightBrand
                ? '0 16px 38px rgba(23,23,26,0.12)'
                : '0 18px 42px rgba(0,0,0,0.45)',
            }}
          >
            {leftLabel}
          </div>

          {/* Animated VS / Arrow Divider */}
          <div
            style={{
              flexShrink: 0,
              width: 82,
              height: 82,
              borderRadius: 999,
              backgroundColor: theme.accent,
              color: pickContrastText(theme.accent),
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: getFontFamily(theme.displayFont),
              fontSize: 38,
              fontWeight: 900,
              transform: `scale(${interpolate(vsPop, [0, 1], [0.3, 1])})`,
              boxShadow: `0 12px 32px ${theme.accent}66`,
            }}
          >
            VS
          </div>

          {/* Card 2 (Highlighted Contrast / After) */}
          <div
            style={{
              width: '100%',
              boxSizing: 'border-box',
              flex: sideBySide ? '1 1 0' : undefined,
              minWidth: 0,
              lineHeight: 1.35,
              padding: sideBySide ? '40px 18px' : '28px 36px',
              borderRadius: 28,
              background: lightBrand
                ? `linear-gradient(135deg, ${theme.accent}1A 0%, rgba(255, 252, 245, 0.96) 100%)`
                : `linear-gradient(135deg, ${theme.accent}2A 0%, rgba(20, 24, 36, 0.94) 100%)`,
              border: `3px solid ${theme.accent}`,
              textAlign: 'center',
              fontFamily: getFontFamily(theme.displayFont),
              fontSize: sideBySide ? 46 : 56,
              fontWeight: 900,
              color: theme.accent,
              transform: `translateX(${interpolate(rightIn, [0, 1], [-80, 0])}px) scale(${interpolate(rightIn, [0, 1], [0.94, 1])})`,
              opacity: rightIn,
              boxShadow: lightBrand
                ? `0 18px 44px rgba(23,23,26,0.14), 0 0 28px ${theme.accent}22`
                : `0 22px 54px rgba(0,0,0,0.55), 0 0 36px ${theme.accent}33`,
            }}
          >
            {rightLabel}
          </div>
        </div>
      </MotionContent>
    </AbsoluteFill>
  );
};

/**
 * 4. Stat / Metric Highlight Scene (animated number pop + progress bar sweep).
 */
const StatCounterScene: React.FC<{
  text: string;
  mg: SceneMotionGraphic;
  theme: MotionTheme;
  durationFrames: number;
}> = ({ text, mg, theme, durationFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const pop = spring({ frame: frame - 3, fps, config: { damping: 14, stiffness: 200 } });
  const barFill = interpolate(frame, [8, 34], [0, 100], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  });
  const exitOpacity = interpolate(frame, [Math.max(1, durationFrames - 8), durationFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const lightBrand = isLightColor(theme.bg);
  const labelColor = lightBrand
    ? pickContrastText('#FFFBF2', theme.ink)
    : pickContrastText('#0E121C', theme.ink);
  const subtitleColor = lightBrand ? 'rgba(23, 23, 26, 0.72)' : 'rgba(255,255,255,0.75)';

  return (
    <AbsoluteFill style={{ opacity: exitOpacity }}>
      <EditorialBackdrop
        bg={theme.bg}
        accent={theme.accent}
        accentSecondary={theme.accentSecondary}
      />

      <MotionContent theme={theme} inset={76}>
        <div
          style={{
            width: '100%',
            padding: '58px 48px',
            flexDirection: theme.alternateLayout ? 'column-reverse' : 'column',
            borderRadius: 36,
            backgroundColor: lightBrand ? 'rgba(255, 252, 245, 0.95)' : 'rgba(14, 18, 28, 0.88)',
            border: `2.5px solid ${theme.accent}`,
            boxShadow: lightBrand
              ? `0 24px 60px rgba(23,23,26,0.14), 0 0 36px ${theme.accent}1E`
              : `0 26px 68px rgba(0,0,0,0.58), 0 0 44px ${theme.accent}28`,
            display: 'flex',
            alignItems: 'center',
            gap: 22,
          }}
        >
          <div
            style={{
              fontFamily: getFontFamily(theme.displayFont),
              fontSize: 126,
              fontWeight: 900,
              color: theme.accent,
              lineHeight: 1.05,
              transform: `scale(${interpolate(pop, [0, 1], [0.65, 1])})`,
              opacity: pop,
              textShadow: `0 12px 36px ${theme.accent}38`,
            }}
          >
            {mg.metricValue || text}
          </div>

          {/* Animated accent meter bar */}
          <div
            style={{
              width: '82%',
              height: 12,
              borderRadius: 999,
              backgroundColor: lightBrand ? 'rgba(23,23,26,0.10)' : 'rgba(255,255,255,0.12)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: `${barFill}%`,
                height: '100%',
                borderRadius: 999,
                background: `linear-gradient(90deg, ${theme.accentSecondary}, ${theme.accent})`,
              }}
            />
          </div>

          <div
            style={{
              fontFamily: getFontFamily(theme.displayFont),
              fontSize: 54,
              fontWeight: 800,
              color: labelColor,
              textAlign: 'center',
              lineHeight: 1.3,
            }}
          >
            {mg.metricLabel || text}
          </div>

          {mg.subtitle && (
            <div
              style={{
                fontFamily: getFontFamily(theme.bodyFont),
                fontSize: 30,
                fontWeight: 600,
                color: subtitleColor,
                textAlign: 'center',
              }}
            >
              {mg.subtitle}
            </div>
          )}
        </div>
      </MotionContent>
    </AbsoluteFill>
  );
};

/**
 * Dispatcher for kinetic-text and title-card scenes.
 * Chooses the best rich motion template automatically even when motionGraphic is omitted.
 */
export const RichMotionScene: React.FC<{
  scene: VideoScene;
  durationFrames: number;
  theme: MotionTheme;
}> = ({ scene, durationFrames, theme }) => {
  const mg = scene.motionGraphic;
  const text = scene.text ?? '';
  const variant =
    mg?.variant ??
    (scene.kind === 'title-card' ? 'vox-paper' : 'kinetic-slam');

  if (variant === 'comparison-split' && mg && (mg.compareLeft || mg.compareRight)) {
    return (
      <ComparisonSplitScene
        text={text}
        mg={mg}
        theme={theme}
        durationFrames={durationFrames}
      />
    );
  }

  if (variant === 'stat-counter' && mg?.metricValue) {
    return (
      <StatCounterScene
        text={text}
        mg={mg}
        theme={theme}
        durationFrames={durationFrames}
      />
    );
  }

  if ((variant === 'vox-paper') !== !!theme.alternateLayout) {
    return (
      <VoxPaperScene
        text={text}
        mg={mg}
        theme={theme}
        durationFrames={durationFrames}
      />
    );
  }

  return (
    <KineticSlamScene
      text={text}
      mg={mg}
      theme={theme}
      durationFrames={durationFrames}
    />
  );
};

/**
 * Floating editorial callout badge over clip/still footage (positioned cleanly in the upper safe zone).
 */
export const SceneCalloutOverlay: React.FC<{
  text: string;
  accent: string;
  ink: string;
  bodyFont: string;
  durationFrames: number;
}> = ({ text, accent, ink, bodyFont, durationFrames }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame: frame - 5, fps, config: { damping: 16, stiffness: 240 } });
  const exit = interpolate(frame, [Math.max(12, durationFrames - 10), durationFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  // Keep overlay concise so it never clutters the frame
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 55) return null;

  return (
    <div
      style={{
        position: 'absolute',
        top: REEL_LIMITS.top + 16,
        left: 64,
        right: 64,
        display: 'flex',
        justifyContent: 'center',
        direction: 'rtl',
        pointerEvents: 'none',
        zIndex: 40,
        opacity: enter * exit,
        transform: `translateY(${interpolate(enter, [0, 1], [-22, 0])}px) scale(${interpolate(enter, [0, 1], [0.9, 1])})`,
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 14,
          padding: '14px 28px',
          borderRadius: 999,
          backgroundColor: 'rgba(10, 12, 20, 0.80)',
          border: `2px solid ${accent}`,
          boxShadow: `0 14px 36px rgba(0,0,0,0.5), 0 0 22px ${accent}33`,
          fontFamily: getFontFamily(bodyFont),
          fontSize: 32,
          fontWeight: 800,
          color: pickContrastText('#0A0C14', ink),
        }}
      >
        <span
          style={{
            width: 12,
            height: 12,
            borderRadius: 999,
            backgroundColor: accent,
            boxShadow: `0 0 12px ${accent}`,
            flexShrink: 0,
          }}
        />
        <span>{trimmed}</span>
      </div>
    </div>
  );
};

/**
 * Smooth cinematic cut transition wrapper for scenes (micro zoom-punch + fade-in).
 */
export const SceneTransitionWrapper: React.FC<{
  children: React.ReactNode;
  sceneIndex: number;
  durationFrames: number;
  transitionStyle?: string;
}> = ({ children, sceneIndex, durationFrames, transitionStyle = 'whip-cut' }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (sceneIndex === 0) {
    return <AbsoluteFill>{children}</AbsoluteFill>;
  }

  const enter = spring({
    frame,
    fps,
    config: { damping: 20, stiffness: 260, mass: 0.65 },
  });

  const fadeOut = interpolate(
    frame,
    [Math.max(1, durationFrames - 4), durationFrames],
    [1, 0.88],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );

  const isSlide = transitionStyle.includes('slide') || transitionStyle.includes('whip');
  const scale = interpolate(enter, [0, 1], [1.04, 1]);
  const translateX = isSlide
    ? interpolate(enter, [0, 1], [sceneIndex % 2 === 0 ? 36 : -36, 0])
    : 0;
  const opacity = interpolate(enter, [0, 0.45, 1], [0.25, 1, 1]) * fadeOut;

  return (
    <AbsoluteFill
      style={{
        overflow: 'hidden',
        opacity,
        transform: `scale(${scale}) translateX(${translateX}px)`,
      }}
    >
      {children}
    </AbsoluteFill>
  );
};
