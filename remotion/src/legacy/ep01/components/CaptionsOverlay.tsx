import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONT_FAMILY } from '../theme';

export interface CaptionSegment {
  id: number;
  start: number;
  end: number;
  text: string;
}

export const SEGMENTS: CaptionSegment[] = [
  { id: 1, start: 0, end: 4.95, text: 'تا حالا شده بری یه اشتراک یک‌ماهه بخری، ولی با اشتراک سالانه بیای بیرون؟' },
  { id: 2, start: 4.95, end: 8.2, text: 'فکر می‌کنی معامله خیلی خوبی کردی... ولی نه!' },
  { id: 3, start: 8.2, end: 14.6, text: 'وقتی فقط اشتراک ماهانه ۱۰۰ تومنی و سالانه ۶۰۰ تومنی باشه، خب ماهانه رو برمی‌داری.' },
  { id: 4, start: 14.6, end: 18.05, text: 'اما کافیه یه پلن شش‌ماهه بذارن ۵۵۰ تومن!' },
  { id: 5, start: 18.05, end: 23.35, text: 'یهو مغزت قفل می‌کنه: «فقط ۵۰ تومن بیشتر بدم، کل سال رو می‌گیرم!»' },
  { id: 6, start: 23.35, end: 25.6, text: 'به این می‌گن اثر طعمه.' },
  { id: 7, start: 25.6, end: 28.0, text: 'اون پلن وسطی اصلاً برای فروش نیست؛' },
  { id: 8, start: 28.0, end: 32.8, text: 'فقط یه طعمه‌ست تا گرون‌ترین پکیج برات یه فرصت طلایی به نظر بیاد!' },
  { id: 9, start: 32.8, end: 36.2, text: 'دفعه بعد که بین سه‌تا قیمت گیر افتادی،' },
  { id: 10, start: 36.2, end: 40.0, text: 'گزینه وسط رو توی ذهنت خط بزن و فقط دوتای اول و آخر رو مقایسه کن.' },
  { id: 11, start: 40.0, end: 43.21, text: 'اینو بفرست برای دوستات، تا دفعه بعد تو تله قیمت‌ها نیفتن!' },
];

export const CaptionsOverlay: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentSec = frame / fps;

  const active = SEGMENTS.find((s) => currentSec >= s.start && currentSec < s.end);
  if (!active) return null;

  const localFrame = Math.max(0, Math.round((currentSec - active.start) * fps));
  const segDuration = Math.max(0.5, active.end - active.start);
  const progress = Math.min(1, Math.max(0, (currentSec - active.start) / segDuration));

  const words = active.text.split(' ');
  const activeWordIdx = Math.min(words.length - 1, Math.floor(progress * words.length));

  // Show a crisp rolling window of max 6 words so captions stay ultra-clean and punchy
  const chunkSize = 6;
  const chunkIdx = Math.floor(activeWordIdx / chunkSize);
  const startIdx = chunkIdx * chunkSize;
  const visibleWords = words.slice(startIdx, startIdx + chunkSize);

  const enter = spring({
    frame: localFrame,
    fps,
    config: { damping: 18, stiffness: 280, mass: 0.55 },
  });

  return (
    <div
      style={{
        position: 'absolute',
        left: 64,
        right: 64,
        bottom: 245,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 50,
      }}
    >
      <div
        style={{
          backgroundColor: 'rgba(10, 12, 18, 0.72)',
          backdropFilter: 'blur(10px)',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          borderRadius: 20,
          padding: '14px 28px',
          maxWidth: 880,
          direction: 'rtl',
          textAlign: 'center',
          fontFamily: FONT_FAMILY,
          fontSize: 38,
          fontWeight: 800,
          lineHeight: 1.45,
          boxShadow: '0 10px 30px rgba(0, 0, 0, 0.45)',
          transform: `translateY(${interpolate(enter, [0, 1], [12, 0])}px)`,
          opacity: interpolate(enter, [0, 0.4, 1], [0, 0.95, 1]),
        }}
      >
        {visibleWords.map((word, idx) => {
          const globalIdx = startIdx + idx;
          const isCurrent = globalIdx === activeWordIdx;
          const isSpoken = globalIdx <= activeWordIdx;
          return (
            <span
              key={`${active.id}-${globalIdx}`}
              style={{
                display: 'inline-block',
                marginLeft: 9,
                color: isCurrent ? COLORS.gold : isSpoken ? COLORS.cream : 'rgba(250,246,238,0.52)',
                transform: isCurrent ? 'scale(1.07)' : 'scale(1)',
                textShadow: isCurrent ? `0 0 16px ${COLORS.goldGlow}` : 'none',
              }}
            >
              {word}
            </span>
          );
        })}
      </div>
    </div>
  );
};
