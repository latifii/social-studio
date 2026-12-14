import React from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  Calendar,
  CheckCircle2,
  Crown,
  Layers,
  MousePointer2,
  Scissors,
  Send,
  Sparkles,
  Target,
} from 'lucide-react';
import { COLORS, FONT_FAMILY } from '../theme';
import { KineticHeadline } from './KineticText';

const IconPlanToken: React.FC<{
  icon: React.ReactNode;
  title: string;
  price: string;
  accent?: string;
  highlighted?: boolean;
  scale?: number;
  opacity?: number;
  translateX?: number;
  translateY?: number;
  rotate?: number;
}> = ({
  icon,
  title,
  price,
  accent = 'rgba(255,255,255,0.22)',
  highlighted = false,
  scale = 1,
  opacity = 1,
  translateX = 0,
  translateY = 0,
  rotate = 0,
}) => (
  <div
    style={{
      width: 245,
      backgroundColor: highlighted ? 'rgba(18, 22, 34, 0.92)' : 'rgba(12, 15, 24, 0.80)',
      backdropFilter: 'blur(12px)',
      border: `2px solid ${accent}`,
      borderRadius: 24,
      padding: '18px 20px',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 8,
      direction: 'rtl',
      fontFamily: FONT_FAMILY,
      boxShadow: highlighted
        ? `0 18px 46px rgba(0,0,0,0.6), 0 0 28px ${accent}44`
        : '0 12px 30px rgba(0,0,0,0.45)',
      transform: `translate(${translateX}px, ${translateY}px) scale(${scale}) rotate(${rotate}deg)`,
      opacity,
    }}
  >
    <div
      style={{
        width: 44,
        height: 44,
        borderRadius: 14,
        backgroundColor: `${accent}22`,
        border: `1.5px solid ${accent}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: highlighted ? accent : COLORS.cream,
      }}
    >
      {icon}
    </div>
    <div style={{ fontSize: 24, fontWeight: 700, color: COLORS.muted }}>{title}</div>
    <div style={{ fontSize: 44, fontWeight: 900, color: highlighted ? accent : COLORS.cream, lineHeight: 1 }}>
      {price}
    </div>
  </div>
);

/** Scene 3 overlay: 2 sleek icon pricing tokens + animated cursor gliding and clicking Monthly */
export const TwoTierOverlay: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const leftIn = spring({ frame: frame - 4, fps, config: { damping: 16, stiffness: 200 } });
  const rightIn = spring({ frame: frame - 12, fps, config: { damping: 16, stiffness: 200 } });

  // Animated cursor glides in and clicks Monthly at frame ~88
  const cursorMove = spring({ frame: frame - 56, fps, config: { damping: 18, stiffness: 120 } });
  const clickBeat = spring({ frame: frame - 88, fps, config: { damping: 14, stiffness: 260 } });
  const rippleScale = interpolate(frame, [88, 114], [0.4, 2.2], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const rippleOpacity = interpolate(frame, [88, 114], [0.9, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const cursorX = interpolate(cursorMove, [0, 1], [340, 120]);
  const cursorY = interpolate(cursorMove, [0, 1], [190, 95]);
  const cursorScale = frame >= 86 && frame <= 94 ? 0.84 : 1;

  return (
    <div
      style={{
        position: 'absolute',
        top: 195,
        left: 60,
        right: 60,
        display: 'flex',
        justifyContent: 'center',
        gap: 32,
        direction: 'rtl',
      }}
    >
      <div style={{ position: 'relative' }}>
        <IconPlanToken
          icon={<Calendar size={24} strokeWidth={2.4} />}
          title="۱ ماهه"
          price="۱۰۰"
          accent={clickBeat > 0.2 ? COLORS.emerald : 'rgba(255,255,255,0.22)'}
          highlighted={clickBeat > 0.2}
          scale={interpolate(leftIn, [0, 1], [0.82, 1]) + clickBeat * 0.06}
          opacity={leftIn}
          translateY={interpolate(leftIn, [0, 1], [28, 0])}
        />
        {/* Click ripple ring */}
        {frame >= 88 && (
          <div
            style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              width: 72,
              height: 72,
              marginLeft: -36,
              marginTop: -36,
              borderRadius: '50%',
              border: `3px solid ${COLORS.emerald}`,
              transform: `scale(${rippleScale})`,
              opacity: rippleOpacity,
              pointerEvents: 'none',
            }}
          />
        )}
        {/* Animated vector cursor */}
        {frame >= 54 && (
          <div
            style={{
              position: 'absolute',
              left: cursorX,
              top: cursorY,
              transform: `scale(${cursorScale})`,
              filter: 'drop-shadow(0 8px 14px rgba(0,0,0,0.65))',
              pointerEvents: 'none',
            }}
          >
            <MousePointer2 size={46} fill={COLORS.cream} color="#0C0E14" strokeWidth={2.2} />
          </div>
        )}
      </div>

      <IconPlanToken
        icon={<Crown size={24} strokeWidth={2.4} />}
        title="۱ ساله"
        price="۶۰۰"
        accent="rgba(255,255,255,0.18)"
        scale={interpolate(rightIn, [0, 1], [0.82, 1]) - clickBeat * 0.04}
        opacity={rightIn * (1 - clickBeat * 0.3)}
        translateY={interpolate(rightIn, [0, 1], [28, 0])}
      />
    </div>
  );
};

/** Scene 4 overlay: Decoy 6-month tag drops on an animated SVG fishing-hook wire with pendulum swing */
export const DecoyDropOverlay: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const drop = spring({ frame: frame - 4, fps, config: { damping: 12, stiffness: 170, mass: 1.0 } });
  const t = Math.max(0, (frame - 8) / fps);
  const swingDeg = Math.sin(t * 7.5) * Math.exp(-t * 1.8) * 9;

  return (
    <div
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          transformOrigin: 'top center',
          transform: `translateY(${interpolate(drop, [0, 1], [-280, 0])}px) rotate(${swingDeg}deg)`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        {/* Drawn metallic fishing line + hook */}
        <svg width="70" height="195" viewBox="0 0 70 195">
          <line x1="35" y1="0" x2="35" y2="152" stroke={COLORS.coral} strokeWidth="3.5" strokeDasharray="6 4" />
          <path
            d="M 35 152 L 35 174 C 35 186, 52 186, 52 172 C 52 164, 46 162, 43 166"
            fill="none"
            stroke={COLORS.coral}
            strokeWidth="4.5"
            strokeLinecap="round"
          />
        </svg>

        <div style={{ marginTop: -12 }}>
          <IconPlanToken
            icon={<Target size={26} strokeWidth={2.5} />}
            title="۶ ماهه"
            price="۵۵۰"
            accent={COLORS.coral}
            highlighted
          />
        </div>
      </div>
    </div>
  );
};

/** Scene 5 overlay: Compact floating circular delta arc (550 -> 600, +50 Sparkles) */
export const PriceDeltaOverlay: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const pop = spring({ frame: frame - 6, fps, config: { damping: 16, stiffness: 210 } });
  const arcDraw = interpolate(frame, [14, 42], [220, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const pillIn = spring({ frame: frame - 32, fps, config: { damping: 14, stiffness: 220 } });

  return (
    <div
      style={{
        position: 'absolute',
        top: 175,
        left: 60,
        right: 60,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 14,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 18,
          direction: 'rtl',
          transform: `scale(${interpolate(pop, [0, 1], [0.85, 1])})`,
          opacity: pop,
        }}
      >
        <div
          style={{
            width: 118,
            height: 118,
            borderRadius: '50%',
            backgroundColor: 'rgba(12, 14, 20, 0.82)',
            border: `2px solid ${COLORS.coral}`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: FONT_FAMILY,
          }}
        >
          <span style={{ fontSize: 18, color: COLORS.muted, fontWeight: 700 }}>۶ ماه</span>
          <span style={{ fontSize: 36, color: COLORS.cream, fontWeight: 900 }}>۵۵۰</span>
        </div>

        <svg width="150" height="64" viewBox="0 0 150 64">
          <path
            d="M 136 44 Q 75 4 16 38"
            fill="none"
            stroke={COLORS.gold}
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeDasharray="220"
            strokeDashoffset={arcDraw}
          />
          <polygon points="8,40 24,28 22,48" fill={COLORS.gold} opacity={arcDraw < 35 ? 1 : 0} />
        </svg>

        <div
          style={{
            width: 126,
            height: 126,
            borderRadius: '50%',
            backgroundColor: 'rgba(20, 24, 36, 0.92)',
            border: `3px solid ${COLORS.gold}`,
            boxShadow: `0 0 32px ${COLORS.goldGlow}`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: FONT_FAMILY,
          }}
        >
          <Crown size={20} color={COLORS.gold} strokeWidth={2.5} />
          <span style={{ fontSize: 38, color: COLORS.gold, fontWeight: 900, lineHeight: 1.1 }}>۶۰۰</span>
          <span style={{ fontSize: 18, color: COLORS.cream, fontWeight: 700 }}>کل سال</span>
        </div>
      </div>

      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 10,
          direction: 'rtl',
          backgroundColor: COLORS.gold,
          color: '#0C0E14',
          fontFamily: FONT_FAMILY,
          fontSize: 30,
          fontWeight: 900,
          padding: '8px 26px',
          borderRadius: 999,
          boxShadow: `0 10px 26px ${COLORS.goldGlow}`,
          transform: `scale(${interpolate(pillIn, [0, 1], [0.8, 1])})`,
          opacity: pillIn,
        }}
      >
        <Sparkles size={22} strokeWidth={2.6} />
        <span>فقط +۵۰ تومن!</span>
      </div>
    </div>
  );
};

/** Pure Motion Scene 1 (Scene 6): Vox-Editorial Data Viz — اثر طعمه (DECOY EFFECT) */
export const DecoyRevealScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const bar1 = spring({ frame: frame - 2, fps, config: { damping: 16, stiffness: 200 } });
  const bar2 = spring({ frame: frame - 7, fps, config: { damping: 16, stiffness: 200 } });
  const bar3 = spring({ frame: frame - 12, fps, config: { damping: 16, stiffness: 200 } });
  const stamp = spring({ frame: frame - 20, fps, config: { damping: 11, stiffness: 280, mass: 0.7 } });
  const ringExpand = interpolate(frame, [22, 44], [0.7, 1.8], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const ringFade = interpolate(frame, [22, 44], [0.85, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const c1 = Math.round(interpolate(bar1, [0, 1], [0, 100])).toLocaleString('fa-IR');
  const c2 = Math.round(interpolate(bar2, [0, 1], [0, 550])).toLocaleString('fa-IR');
  const c3 = Math.round(interpolate(bar3, [0, 1], [0, 600])).toLocaleString('fa-IR');

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.bgDark,
        backgroundImage:
          'radial-gradient(circle at 50% 34%, rgba(245,183,59,0.16) 0%, rgba(12,14,20,1) 66%), radial-gradient(rgba(255,255,255,0.09) 1.5px, transparent 1.5px)',
        backgroundSize: '100% 100%, 28px 28px',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 64,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 28, marginBottom: 150 }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            padding: '6px 20px',
            borderRadius: 999,
            border: `1.5px solid ${COLORS.gold}66`,
            backgroundColor: 'rgba(245, 183, 59, 0.1)',
            fontFamily: FONT_FAMILY,
            fontSize: 22,
            fontWeight: 800,
            letterSpacing: 4,
            color: COLORS.gold,
          }}
        >
          <Target size={20} />
          <span>DECOY EFFECT</span>
        </div>

        <KineticHeadline text="اثر طعمه" accentWord="طعمه" accentColor={COLORS.gold} fontSize={108} delayFrames={2} />

        {/* Symmetrical Vox-style Icon Data Bars */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
            gap: 40,
            height: 450,
            marginTop: 18,
            direction: 'rtl',
          }}
        >
          {/* Monthly */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
            <Calendar size={28} color={COLORS.muted} />
            <div style={{ fontFamily: FONT_FAMILY, fontSize: 30, fontWeight: 800, color: COLORS.muted }}>{c1}</div>
            <div
              style={{
                width: 168,
                height: interpolate(bar1, [0, 1], [0, 120]),
                backgroundColor: 'rgba(255,255,255,0.12)',
                borderRadius: '18px 18px 8px 8px',
                border: '2px solid rgba(255,255,255,0.2)',
              }}
            />
            <div style={{ fontFamily: FONT_FAMILY, fontSize: 26, fontWeight: 700, color: COLORS.cream }}>ماهانه</div>
          </div>

          {/* 6-Month DECOY */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, position: 'relative' }}>
            <Target size={30} color={COLORS.coral} />
            <div style={{ fontFamily: FONT_FAMILY, fontSize: 30, fontWeight: 800, color: COLORS.coral }}>{c2}</div>
            <div
              style={{
                width: 168,
                height: interpolate(bar2, [0, 1], [0, 330]),
                background: 'linear-gradient(180deg, rgba(255,71,87,0.34) 0%, rgba(255,71,87,0.08) 100%)',
                borderRadius: '18px 18px 8px 8px',
                border: `2.5px solid ${COLORS.coral}`,
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {frame >= 22 && (
                <div
                  style={{
                    position: 'absolute',
                    width: 140,
                    height: 140,
                    borderRadius: '50%',
                    border: `3px solid ${COLORS.coral}`,
                    transform: `scale(${ringExpand})`,
                    opacity: ringFade,
                  }}
                />
              )}
              <div
                style={{
                  border: `4px solid ${COLORS.coral}`,
                  color: COLORS.coral,
                  backgroundColor: 'rgba(12,14,20,0.92)',
                  fontFamily: FONT_FAMILY,
                  fontSize: 36,
                  fontWeight: 900,
                  padding: '6px 18px',
                  borderRadius: 12,
                  transform: `rotate(-12deg) scale(${interpolate(stamp, [0, 1], [2.2, 1])})`,
                  opacity: interpolate(stamp, [0, 0.3, 1], [0, 1, 1]),
                  boxShadow: `0 0 28px ${COLORS.coralGlow}`,
                }}
              >
                طعمه!
              </div>
            </div>
            <div style={{ fontFamily: FONT_FAMILY, fontSize: 26, fontWeight: 800, color: COLORS.coral }}>۶ ماهه</div>
          </div>

          {/* Annual */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
            <Crown size={30} color={COLORS.gold} />
            <div style={{ fontFamily: FONT_FAMILY, fontSize: 32, fontWeight: 900, color: COLORS.gold }}>{c3}</div>
            <div
              style={{
                width: 168,
                height: interpolate(bar3, [0, 1], [0, 370]),
                background: `linear-gradient(180deg, ${COLORS.gold} 0%, #9E6A10 100%)`,
                borderRadius: '18px 18px 8px 8px',
                boxShadow: `0 0 42px ${COLORS.goldGlow}`,
              }}
            />
            <div style={{ fontFamily: FONT_FAMILY, fontSize: 26, fontWeight: 900, color: COLORS.gold }}>سالانه</div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** Pure Motion Scene 2 (Scene 9): Interactive Mobile Pricing UI with Scissors Slash + Ghost Outline Morph */
export const StrikeDecoyUIScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const phoneIn = spring({ frame: frame - 2, fps, config: { damping: 16, stiffness: 190 } });
  const slashProgress = interpolate(frame, [24, 46], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const collapse = spring({ frame: frame - 54, fps, config: { damping: 16, stiffness: 165 } });

  const rowGapShift = interpolate(collapse, [0, 1], [0, 62]);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.bgDark,
        backgroundImage:
          'radial-gradient(circle at 50% 42%, rgba(46,213,115,0.14) 0%, rgba(12,14,20,1) 66%), radial-gradient(rgba(255,255,255,0.07) 1.5px, transparent 1.5px)',
        backgroundSize: '100% 100%, 28px 28px',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 48,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 38, marginBottom: 150 }}>
        <KineticHeadline
          text="وسطی رو خط بزن!"
          accentWord="خط"
          accentColor={COLORS.coral}
          fontSize={68}
          delayFrames={2}
        />

        {/* Sleek Miniature Smartphone UI Frame */}
        <div
          style={{
            width: 680,
            backgroundColor: 'rgba(18, 22, 32, 0.94)',
            border: '2px solid rgba(255,255,255,0.16)',
            borderRadius: 44,
            padding: '34px 32px 40px',
            boxShadow: '0 30px 80px rgba(0,0,0,0.65)',
            transform: `scale(${interpolate(phoneIn, [0, 1], [0.88, 1])})`,
            opacity: phoneIn,
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
            direction: 'rtl',
            fontFamily: FONT_FAMILY,
          }}
        >
          {/* Dynamic Island Notch */}
          <div
            style={{
              width: 120,
              height: 16,
              borderRadius: 999,
              backgroundColor: 'rgba(255,255,255,0.14)',
              alignSelf: 'center',
              marginBottom: 10,
            }}
          />

          {/* Row 1: Monthly */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '22px 26px',
              borderRadius: 24,
              backgroundColor: collapse > 0.3 ? 'rgba(46, 213, 115, 0.14)' : 'rgba(255,255,255,0.06)',
              border: `2px solid ${collapse > 0.3 ? COLORS.emerald : 'rgba(255,255,255,0.14)'}`,
              transform: `translateY(${rowGapShift}px)`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <Calendar size={30} color={COLORS.emerald} />
              <span style={{ fontSize: 32, fontWeight: 800, color: COLORS.cream }}>اشتراک ۱ ماهه</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 36, fontWeight: 900, color: COLORS.emerald }}>۱۰۰ تومن</span>
              {collapse > 0.4 && <CheckCircle2 size={28} color={COLORS.emerald} />}
            </div>
          </div>

          {/* Row 2: 6-Month Decoy with Scissors Slash + Ghost Outline */}
          <div style={{ position: 'relative', height: 104 }}>
            {/* Faint dashed ghost outline left behind (motion-effects pro principle) */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: 24,
                border: '2px dashed rgba(255, 71, 87, 0.25)',
                opacity: collapse,
              }}
            />
            <div
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '22px 26px',
                borderRadius: 24,
                backgroundColor: 'rgba(255, 71, 87, 0.14)',
                border: `2px solid ${COLORS.coral}`,
                transform: `scale(${interpolate(collapse, [0, 1], [1, 0.82])})`,
                opacity: interpolate(collapse, [0, 1], [1, 0]),
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <Layers size={30} color={COLORS.coral} />
                <span style={{ fontSize: 32, fontWeight: 800, color: COLORS.cream }}>پلن ۶ ماهه</span>
              </div>
              <span style={{ fontSize: 36, fontWeight: 900, color: COLORS.coral }}>۵۵۰ تومن</span>

              {/* Animated Red Laser Slash + Scissors */}
              <svg
                width="616"
                height="104"
                viewBox="0 0 616 104"
                style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
              >
                <line
                  x1="24"
                  y1="52"
                  x2={24 + 568 * slashProgress}
                  y2="52"
                  stroke={COLORS.coral}
                  strokeWidth="8"
                  strokeLinecap="round"
                />
              </svg>
              {slashProgress > 0.02 && slashProgress < 0.99 && (
                <div
                  style={{
                    position: 'absolute',
                    left: 10 + 560 * slashProgress,
                    top: 32,
                    color: COLORS.cream,
                    filter: `drop-shadow(0 0 12px ${COLORS.coral})`,
                  }}
                >
                  <Scissors size={36} />
                </div>
              )}
            </div>
          </div>

          {/* Row 3: Annual */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '22px 26px',
              borderRadius: 24,
              backgroundColor: 'rgba(245, 183, 59, 0.12)',
              border: `2px solid ${collapse > 0.3 ? COLORS.gold : 'rgba(255,255,255,0.14)'}`,
              transform: `translateY(${-rowGapShift}px)`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <Crown size={30} color={COLORS.gold} />
              <span style={{ fontSize: 32, fontWeight: 800, color: COLORS.cream }}>اشتراک ۱ ساله</span>
            </div>
            <span style={{ fontSize: 36, fontWeight: 900, color: COLORS.gold }}>۶۰۰ تومن</span>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** Scene 11 CTA: Swooping Send Paper-Plane Icon + Ultra-Compact Share Pill */
export const SharePillCTA: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame: frame - 4, fps, config: { damping: 16, stiffness: 210 } });
  const planeFloat = Math.sin(frame * 0.22) * 5;

  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 16,
        direction: 'rtl',
        backgroundColor: 'rgba(12, 14, 20, 0.82)',
        backdropFilter: 'blur(12px)',
        border: `2px solid ${COLORS.gold}`,
        borderRadius: 999,
        padding: '14px 32px',
        boxShadow: `0 16px 40px rgba(0,0,0,0.55), 0 0 26px ${COLORS.goldGlow}`,
        transform: `translateY(${interpolate(enter, [0, 1], [-24, 0])}px) scale(${interpolate(enter, [0, 1], [0.88, 1])})`,
        opacity: enter,
        fontFamily: FONT_FAMILY,
      }}
    >
      <div
        style={{
          width: 48,
          height: 48,
          borderRadius: '50%',
          backgroundColor: COLORS.gold,
          color: '#0C0E14',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          transform: `translate(${planeFloat}px, ${-planeFloat * 0.5}px)`,
        }}
      >
        <Send size={24} strokeWidth={2.6} />
      </div>
      <span style={{ fontSize: 36, fontWeight: 900, color: COLORS.cream }}>بفرست برای دوستات</span>
    </div>
  );
};
