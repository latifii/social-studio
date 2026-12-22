import React from 'react';
import { AbsoluteFill, Easing, Img, interpolate, useCurrentFrame } from 'remotion';
import { StillMotion } from '@studio/schema';
import { resolveAssetUrl } from './assets';

export const KenBurns: React.FC<{
  src: string;
  motion?: StillMotion;
  durationFrames: number;
}> = ({ src, motion = 'kenburns-in', durationFrames }) => {
  const frame = useCurrentFrame();
  const safeFrames = Math.max(1, durationFrames);
  const progress = interpolate(frame, [0, safeFrames], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.inOut(Easing.sin),
  });

  let scale = 1;
  let translateX = 0;
  let translateY = 0;

  if (motion === 'kenburns-in') {
    scale = interpolate(progress, [0, 1], [1.02, 1.14]);
    translateY = interpolate(progress, [0, 1], [8, -10]);
  } else if (motion === 'kenburns-out') {
    scale = interpolate(progress, [0, 1], [1.15, 1.02]);
    translateY = interpolate(progress, [0, 1], [-10, 8]);
  } else if (motion === 'pan') {
    scale = 1.1;
    translateX = interpolate(progress, [0, 1], [-28, 28]);
    translateY = interpolate(progress, [0, 1], [-6, 6]);
  }

  return (
    <AbsoluteFill style={{ overflow: 'hidden', backgroundColor: '#0A0C12' }}>
      <Img
        src={resolveAssetUrl(src)}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `scale(${scale}) translate3d(${translateX}px, ${translateY}px, 0)`,
        }}
      />
    </AbsoluteFill>
  );
};
