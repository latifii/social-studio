import React from 'react';
import { Composition, Still } from 'remotion';
import { Ep01DecoyEffect } from './Ep01DecoyEffect';
import { BugezehnCover, BugezehnCoverProps } from './cover-system/BugezehnCover';
import { EPISODE_COVERS } from './cover-system/episodes';
import { COVER_LAYOUT } from './cover-system/tokens';

export const FPS = 30;
export const DURATION_SECONDS = 43.25;
export const DURATION_IN_FRAMES = Math.ceil(DURATION_SECONDS * FPS);

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="Ep01DecoyEffect"
        component={Ep01DecoyEffect}
        durationInFrames={DURATION_IN_FRAMES}
        fps={FPS}
        width={1080}
        height={1920}
      />

      {/* Reusable @bugezehn Cover System — renders any episode via props or registry */}
      <Still
        id="Cover-Ep01"
        component={BugezehnCover as React.FC<BugezehnCoverProps>}
        width={COVER_LAYOUT.width}
        height={COVER_LAYOUT.height}
        defaultProps={EPISODE_COVERS.ep01}
      />

      <Still
        id="Cover-Ep01-Guides"
        component={BugezehnCover as React.FC<BugezehnCoverProps>}
        width={COVER_LAYOUT.width}
        height={COVER_LAYOUT.height}
        defaultProps={{ ...EPISODE_COVERS.ep01, showGuides: true }}
      />
    </>
  );
};
