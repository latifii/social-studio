import React from 'react';
import { AbsoluteFill, Img, interpolate, useCurrentFrame } from 'remotion';
import { StillMotion } from '@studio/schema';
import { resolveAssetUrl } from './assets';

export const KenBurns: React.FC<{
  src: string;
  motion?: StillMotion;
  durationFrames: number;
}> = ({ src, motion = 'kenburns-in', durationFrames }) => {
  const frame = useCurrentFrame();
  const safeFrames = Math.max(1, durationFrames);

  let scale = 1;
  let translateX = 0;

  if (motion === 'kenburns-in') {
    scale = interpolate(frame, [0, safeFrames], [1.0, 1.12], { extrapolateRight: 'clamp' });
  } else if (motion === 'kenburns-out') {
    scale = interpolate(frame, [0, safeFrames], [1.14, 1.0], { extrapolateRight: 'clamp' });
  } else if (motion === 'pan') {
    scale = 1.08;
    translateX = interpolate(frame, [0, safeFrames], [-22, 22], { extrapolateRight: 'clamp' });
  }

  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Img
        src={resolveAssetUrl(src)}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `scale(${scale}) translateX(${translateX}px)`,
        }}
      />
    </AbsoluteFill>
  );
};
