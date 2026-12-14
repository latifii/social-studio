import React from 'react';
import { getFontFamily } from '../shared/fonts';

export interface TornTapeBadgeProps {
  label: string;
  bgColor: string;
  textColor: string;
  displayFont: string;
  paddingX?: number;
  fontSize?: number;
}

function buildTornPaperPath(w = 800, h = 140): string {
  const hash = (n: number) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  const pts: Array<[number, number]> = [];
  const marginX = 14;
  const marginY = 12;

  const topSteps = 72;
  for (let i = 0; i <= topSteps; i++) {
    const t = i / topSteps;
    const x = marginX + t * (w - marginX * 2);
    const macro = Math.sin(t * Math.PI * 3.1) * 1.6;
    const micro = (hash(i * 1.7 + 3) - 0.5) * 6.5;
    const pinch = i < 3 || i > topSteps - 3 ? 3.5 : 0;
    pts.push([x, marginY + macro + micro + pinch]);
  }

  const sideSteps = 18;
  for (let i = 1; i < sideSteps; i++) {
    const t = i / sideSteps;
    const y = marginY + t * (h - marginY * 2);
    const micro = (hash(i * 3.3 + 91) - 0.5) * 11;
    pts.push([w - marginX + micro, y]);
  }

  for (let i = topSteps; i >= 0; i--) {
    const t = i / topSteps;
    const x = marginX + t * (w - marginX * 2);
    const macro = Math.cos(t * Math.PI * 2.6) * 1.6;
    const micro = (hash(i * 2.3 + 211) - 0.5) * 6.8;
    const pinch = i < 3 || i > topSteps - 3 ? -3.5 : 0;
    pts.push([x, h - marginY + macro + micro + pinch]);
  }

  for (let i = sideSteps - 1; i >= 1; i--) {
    const t = i / sideSteps;
    const y = marginY + t * (h - marginY * 2);
    const micro = (hash(i * 4.1 + 317) - 0.5) * 11;
    pts.push([marginX + micro, y]);
  }

  return 'M ' + pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' L ') + ' Z';
}

const TORN_PATH = buildTornPaperPath(800, 140);

export const TornTapeBadge: React.FC<TornTapeBadgeProps> = ({
  label,
  bgColor,
  textColor,
  displayFont,
  paddingX = 82,
  fontSize,
}) => {
  const computedFontSize = fontSize ?? (label.length > 16 ? 68 : label.length > 11 ? 74 : 82);

  return (
    <div
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: `20px ${paddingX}px 22px`,
        minWidth: 480,
        maxWidth: 920,
        filter:
          'drop-shadow(0 10px 16px rgba(10, 28, 66, 0.28)) drop-shadow(0 2px 5px rgba(10, 28, 66, 0.18))',
      }}
    >
      <svg
        viewBox="0 0 800 140"
        preserveAspectRatio="none"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          overflow: 'visible',
        }}
      >
        <defs>
          <filter id="torn-paper-grain" x="-4%" y="-4%" width="108%" height="108%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.9"
              numOctaves="4"
              seed="11"
              result="noise"
            />
            <feColorMatrix
              type="matrix"
              values="
                0 0 0 0 0.25
                0 0 0 0 0.25
                0 0 0 0 0.25
                0 0 0 0.16 0"
              in="noise"
              result="tintedNoise"
            />
            <feComposite in="tintedNoise" in2="SourceGraphic" operator="atop" result="textured" />
            <feBlend in="SourceGraphic" in2="textured" mode="screen" />
          </filter>
        </defs>

        <path d={TORN_PATH} fill="rgba(255, 250, 240, 0.5)" transform="translate(0, 2.5)" />
        <path d={TORN_PATH} fill={bgColor} filter="url(#torn-paper-grain)" />
      </svg>

      <span
        style={{
          position: 'relative',
          zIndex: 2,
          direction: 'rtl',
          fontFamily: getFontFamily(displayFont),
          fontWeight: 400,
          fontSize: computedFontSize,
          lineHeight: 1.08,
          color: textColor,
          textAlign: 'center',
          whiteSpace: 'nowrap',
          textShadow: '0 2px 6px rgba(4, 18, 46, 0.30)',
        }}
      >
        {label}
      </span>
    </div>
  );
};
