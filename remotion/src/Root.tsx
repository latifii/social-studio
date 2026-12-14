import React from 'react';
import { Composition, Still } from 'remotion';
import type { DynamicCoverInputProps, VideoProps } from '@studio/schema';
import { DynamicCover } from './cover-system/DynamicCover';
import { ExplainerReel } from './formats/ExplainerReel';
import { ListicleReel } from './formats/ListicleReel';
import { Ep01DecoyEffect } from './legacy/ep01/Ep01DecoyEffect';

export const FPS = 30;
export const LEGACY_EP01_DURATION_IN_FRAMES = Math.ceil(43.25 * FPS);

const DEFAULT_COVER_PROPS: DynamicCoverInputProps = {
  cover: {
    template: 'paper-torn',
    headline: 'عنوان نمونه\nبرای پیش‌نمایش',
    highlightWords: ['نمونه'],
    badgeText: 'خطای شناختی',
    rawImageKey: 'assets/cover-art-ep01.jpg',
  },
  brandCover: {
    template: 'paper-torn',
    displayFont: 'Lalezar',
    bodyFont: 'Vazirmatn',
    brandFooter: 'استودیو',
    colors: {
      background: '#FAE7CE',
      ink: '#17171A',
      badgeBg: '#093B8D',
      badgeText: '#FAF5EC',
      accentPrimary: '#BE3723',
      accentSecondary: '#D6941E',
    },
    layout: {
      headlineTop: 108,
      headlineToBadgeGap: 18,
    },
  },
  showGuides: false,
};

const DEFAULT_VIDEO_PROPS: VideoProps = {
  format: 'ExplainerReel',
  fps: 30,
  width: 1080,
  height: 1920,
  durationMs: 3000,
  brand: {
    colors: {
      background: '#0C0E14',
      ink: '#FAF6EE',
      accentPrimary: '#F5B73B',
      accentSecondary: '#16B3A8',
    },
    displayFont: 'Lalezar',
    bodyFont: 'Vazirmatn',
    captions: {
      style: 'word-highlight',
      position: 'lower-third',
      font: 'Vazirmatn',
    },
    motionPreset: 'tactile-soft',
    transitions: 'soft-cut',
    handle: '@studio',
  },
  audio: {
    narrationKey: 'audio/narration-final-v2-43s.m4a',
    duckDb: -6,
  },
  captions: [],
  scenes: [
    {
      id: 'sc01',
      kind: 'title-card',
      startMs: 0,
      endMs: 3000,
      text: 'پیش‌نمایش فرمت ExplainerReel',
    },
  ],
  showSafeZoneGuides: false,
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="ExplainerReel"
        component={ExplainerReel}
        durationInFrames={90}
        fps={FPS}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_VIDEO_PROPS}
        calculateMetadata={({ props }) => ({
          durationInFrames: Math.max(1, Math.ceil((props.durationMs / 1000) * props.fps)),
          fps: props.fps,
          width: props.width,
          height: props.height,
        })}
      />

      <Composition
        id="ListicleReel"
        component={ListicleReel}
        durationInFrames={90}
        fps={FPS}
        width={1080}
        height={1920}
        defaultProps={{ ...DEFAULT_VIDEO_PROPS, format: 'ListicleReel' }}
        calculateMetadata={({ props }) => ({
          durationInFrames: Math.max(1, Math.ceil((props.durationMs / 1000) * props.fps)),
          fps: props.fps,
          width: props.width,
          height: props.height,
        })}
      />

      <Still
        id="DynamicCover"
        component={DynamicCover}
        width={1080}
        height={1920}
        defaultProps={DEFAULT_COVER_PROPS}
      />

      {/* Archived Legacy Episode 01 */}
      <Composition
        id="Legacy-Ep01"
        component={Ep01DecoyEffect}
        durationInFrames={LEGACY_EP01_DURATION_IN_FRAMES}
        fps={FPS}
        width={1080}
        height={1920}
      />
    </>
  );
};
