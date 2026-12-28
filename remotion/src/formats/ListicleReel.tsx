import React from 'react';
import {
  AbsoluteFill,
  Audio,
  OffthreadVideo,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { VideoProps, VideoScene } from '@studio/schema';
import { isVideoAssetKey, resolveAssetUrl } from '../shared/assets';
import { CaptionsEngine } from '../shared/CaptionsEngine';
import { getFontFamily, loadLocalFonts } from '../shared/fonts';
import { KenBurns } from '../shared/KenBurns';
import {
  RichMotionScene,
  SceneCalloutOverlay,
  SceneTransitionWrapper,
  pickContrastText,
} from '../shared/MotionScenes';
import { ProgressBar } from '../shared/ProgressBar';
import { TextAudit } from '../shared/TextAudit';
import { SafeZoneGuides } from '../shared/SafeZoneGuides';

void loadLocalFonts();

function dbToLinear(db: number): number {
  return Math.min(1, Math.max(0, Math.pow(10, db / 20)));
}

function toPersianDigits(num: number): string {
  const digits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(num).replace(/\d/g, (d) => digits[Number(d)] ?? d);
}

const ListicleStepBadge: React.FC<{
  index: number;
  totalItems: number;
  accent: string;
  ink: string;
  bg: string;
  displayFont: string;
  bodyFont: string;
  handle: string;
}> = ({ index, totalItems, accent, ink, bg, displayFont, bodyFont, handle }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame, fps, config: { damping: 14, stiffness: 260 } });

  if (index === 0) {
    return (
      <div
        style={{
          position: 'absolute',
          top: 290,
          left: 56,
          right: 56,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          direction: 'rtl',
          zIndex: 50,
          pointerEvents: 'none',
          transform: `translateY(${interpolate(pop, [0, 1], [-18, 0])}px)`,
          opacity: pop,
        }}
      >
        <div
          style={{
            backgroundColor: accent,
            color: pickContrastText(accent),
            fontFamily: getFontFamily(displayFont),
            fontSize: 38,
            fontWeight: 900,
            padding: '8px 26px',
            borderRadius: 999,
            boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
          }}
        >
          {toPersianDigits(totalItems)} نکتهٔ کلیدی
        </div>
        <div
          style={{
            color: pickContrastText('#0A0C12', ink),
            backgroundColor: 'rgba(10, 12, 18, 0.72)',
            padding: '8px 20px',
            borderRadius: 999,
            fontFamily: getFontFamily(bodyFont),
            fontSize: 24,
            fontWeight: 700,
          }}
        >
          {handle}
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'absolute',
        top: 290,
        right: 56,
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        direction: 'rtl',
        zIndex: 50,
        pointerEvents: 'none',
        transform: `scale(${interpolate(pop, [0, 1], [0.75, 1])})`,
        opacity: pop,
      }}
    >
      <div
        style={{
          width: 78,
          height: 78,
          borderRadius: 22,
          backgroundColor: accent,
          color: pickContrastText(accent),
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: getFontFamily(displayFont),
          fontSize: 48,
          fontWeight: 900,
          boxShadow: '0 10px 26px rgba(0,0,0,0.45)',
        }}
      >
        {toPersianDigits(index)}
      </div>
      <div
        style={{
          backgroundColor: 'rgba(10, 12, 18, 0.76)',
          color: pickContrastText('#0A0C12', ink),
          border: `1px solid ${accent}66`,
          padding: '8px 18px',
          borderRadius: 14,
          fontFamily: getFontFamily(bodyFont),
          fontSize: 26,
          fontWeight: 800,
        }}
      >
        {toPersianDigits(index)} از {toPersianDigits(totalItems)}
      </div>
    </div>
  );
};

const ListicleSceneBody: React.FC<{
  scene: VideoScene;
  durationFrames: number;
  props: VideoProps;
}> = ({ scene, durationFrames, props }) => {
  const bg = props.brand.colors.background ?? '#111319';
  const ink = props.brand.colors.ink ?? '#FFFFFF';
  const accent = props.brand.colors.accentPrimary ?? '#FFB800';
  const accentSecondary = props.brand.colors.accentSecondary ?? '#FF5A36';

  if (scene.kind === 'clip' && scene.assetKey) {
    return (
      <AbsoluteFill>
        {isVideoAssetKey(scene.assetKey) ? (
          <OffthreadVideo
            src={resolveAssetUrl(scene.assetKey)}
            playbackRate={scene.playbackRate}
            muted
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        ) : (
          <KenBurns
            src={scene.assetKey}
            motion={scene.motion ?? 'kenburns-in'}
            durationFrames={durationFrames}
          />
        )}
        {scene.overlayBadge && (
          <SceneCalloutOverlay
            text={scene.overlayBadge}
            accent={accent}
            ink={ink}
            bodyFont={props.brand.bodyFont}
            durationFrames={durationFrames}
          />
        )}
      </AbsoluteFill>
    );
  }

  if (scene.kind === 'still' && scene.assetKey) {
    return (
      <AbsoluteFill>
        <KenBurns
          src={scene.assetKey}
          motion={scene.motion ?? 'kenburns-in'}
          durationFrames={durationFrames}
        />
        {scene.overlayBadge && (
          <SceneCalloutOverlay
            text={scene.overlayBadge}
            accent={accent}
            ink={ink}
            bodyFont={props.brand.bodyFont}
            durationFrames={durationFrames}
          />
        )}
      </AbsoluteFill>
    );
  }

  return (
    <RichMotionScene
      scene={scene}
      durationFrames={durationFrames}
      theme={{
        bg,
        ink,
        accent,
        accentSecondary,
        handle: props.brand.handle,
        displayFont: props.brand.displayFont,
        bodyFont: props.brand.bodyFont,
        motionPreset: props.brand.motionPreset,
        upperCaptions: (scene.captionPosition ?? props.brand.captions.position) === 'upper-third',
        alternateLayout: scene.alternateLayout,
      }}
    />
  );
};

/**
 * Parametric ListicleReel video format:
 * - Scene 0 acts as the hook beat with item-count header
 * - Scenes 1..N display animated Persian numbered badges (۱, ۲, ۳...)
 */
export const ListicleReel: React.FC<VideoProps> = (props) => {
  const { fps } = useVideoConfig();
  const bg = props.brand.colors.background ?? '#111319';
  const ink = props.brand.colors.ink ?? '#FFFFFF';
  const accentPrimary = props.brand.colors.accentPrimary ?? '#FFB800';
  const accentSecondary = props.brand.colors.accentSecondary ?? '#FF5A36';
  const totalItems = Math.max(1, props.scenes.length - 1);

  return (
    <AbsoluteFill style={{ backgroundColor: bg }}>
      <Audio src={resolveAssetUrl(props.audio.narrationKey)} />

      {props.audio.musicKey && (
        <Audio
          src={resolveAssetUrl(props.audio.musicKey)}
          volume={dbToLinear(props.audio.duckDb - 10)}
        />
      )}

      {props.audio.sfx?.map((fx, idx) => {
        const from = Math.max(0, Math.round((fx.atMs / 1000) * fps));
        return (
          <Sequence key={`${fx.key}-${idx}`} from={from} durationInFrames={Math.round(fps * 1.5)}>
            <Audio
              src={resolveAssetUrl(fx.key)}
              volume={fx.gainDb !== undefined ? dbToLinear(fx.gainDb) : 0.45}
            />
          </Sequence>
        );
      })}

      {props.scenes.map((scene, idx) => {
        const from = Math.max(0, Math.round((scene.startMs / 1000) * fps));
        const end = Math.max(from + 1, Math.round((scene.endMs / 1000) * fps));
        const durationInFrames = Math.max(1, end - from);

        return (
          <Sequence key={scene.id} from={from} durationInFrames={durationInFrames}>
            <SceneTransitionWrapper
              sceneIndex={idx}
              durationFrames={durationInFrames}
              transitionStyle={props.brand.transitions}
            >
              <ListicleSceneBody scene={scene} durationFrames={durationInFrames} props={props} />
            </SceneTransitionWrapper>
            <AbsoluteFill
              style={{
                background:
                  'linear-gradient(180deg, rgba(10,12,18,0.44) 0%, transparent 25%, transparent 65%, rgba(10,12,18,0.6) 100%)',
                pointerEvents: 'none',
              }}
            />
            <ListicleStepBadge
              index={idx}
              totalItems={totalItems}
              accent={accentPrimary}
              ink={ink}
              bg={bg}
              displayFont={props.brand.displayFont}
              bodyFont={props.brand.bodyFont}
              handle={props.brand.handle}
            />
          </Sequence>
        );
      })}

      <CaptionsEngine
        captions={props.captions}
        scenes={props.scenes}
        hasStepBadge
        fontSize={props.brand.captions.fontSize}
        motion={props.brand.captions.motion}
        lowerOffset={props.brand.captions.lowerOffset}
        styleType={props.brand.captions.style}
        position={props.brand.captions.position}
        fontName={props.brand.captions.font}
        accentColor={accentPrimary}
        secondaryAccent={accentSecondary}
      />

      <ProgressBar color={accentPrimary} />

      <TextAudit />
      {props.showSafeZoneGuides && <SafeZoneGuides mode="reels" />}
    </AbsoluteFill>
  );
};
