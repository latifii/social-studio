import React from 'react';
import {
  AbsoluteFill,
  Audio,
  OffthreadVideo,
  Sequence,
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
} from '../shared/MotionScenes';
import { ProgressBar } from '../shared/ProgressBar';
import { TextAudit } from '../shared/TextAudit';
import { SafeZoneGuides } from '../shared/SafeZoneGuides';

void loadLocalFonts();

function dbToLinear(db: number): number {
  return Math.min(1, Math.max(0, Math.pow(10, db / 20)));
}

const PendingAssetPlaceholder: React.FC<{
  sceneId: string;
  bg: string;
  accent: string;
  bodyFont: string;
}> = ({ sceneId, bg, accent, bodyFont }) => (
  <AbsoluteFill
    style={{
      background: `radial-gradient(circle at 50% 45%, ${accent}22 0%, ${bg} 72%)`,
      justifyContent: 'center',
      alignItems: 'center',
      direction: 'rtl',
    }}
  >
    <div
      style={{
        padding: '26px 38px',
        borderRadius: 22,
        border: `2px dashed ${accent}88`,
        color: '#E2E8F0',
        fontFamily: getFontFamily(bodyFont),
        fontSize: 34,
        fontWeight: 700,
      }}
    >
      در انتظار تولید مدیا ({sceneId})
    </div>
  </AbsoluteFill>
);

const SceneRenderer: React.FC<{
  scene: VideoScene;
  durationFrames: number;
  props: VideoProps;
}> = ({ scene, durationFrames, props }) => {
  const bg = props.brand.colors.background ?? '#0C0E14';
  const ink = props.brand.colors.ink ?? '#FAF6EE';
  const accent = props.brand.colors.accentPrimary ?? '#F5B73B';
  const accentSecondary = props.brand.colors.accentSecondary ?? '#E85D4A';

  if (scene.kind === 'clip') {
    if (!scene.assetKey) {
      return (
        <PendingAssetPlaceholder
          sceneId={scene.id}
          bg={bg}
          accent={accent}
          bodyFont={props.brand.bodyFont}
        />
      );
    }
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

  if (scene.kind === 'still') {
    if (!scene.assetKey) {
      return (
        <PendingAssetPlaceholder
          sceneId={scene.id}
          bg={bg}
          accent={accent}
          bodyFont={props.brand.bodyFont}
        />
      );
    }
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

export const ExplainerReel: React.FC<VideoProps> = (props) => {
  const { fps } = useVideoConfig();
  const bg = props.brand.colors.background ?? '#0C0E14';
  const accentPrimary = props.brand.colors.accentPrimary ?? '#F5B73B';
  const accentSecondary = props.brand.colors.accentSecondary ?? '#F5B73B';

  return (
    <AbsoluteFill style={{ backgroundColor: bg }}>
      {/* Narration */}
      {props.audio.narrationKey && <Audio src={resolveAssetUrl(props.audio.narrationKey)} />}

      {/* Optional background music */}
      {props.audio.musicKey && (
        <Audio
          src={resolveAssetUrl(props.audio.musicKey)}
          volume={dbToLinear(props.audio.duckDb - 10)}
        />
      )}

      {/* Optional SFX */}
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

      {/* Visual Scenes */}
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
              <SceneRenderer scene={scene} durationFrames={durationInFrames} props={props} />
            </SceneTransitionWrapper>
            {/* Subtle top/bottom legibility vignette for captions */}
            <AbsoluteFill
              style={{
                background:
                  'linear-gradient(180deg, rgba(10,12,18,0.34) 0%, transparent 22%, transparent 66%, rgba(10,12,18,0.56) 100%)',
                pointerEvents: 'none',
              }}
            />
          </Sequence>
        );
      })}

      {/* Word-level RTL Persian Captions */}
      <CaptionsEngine
        captions={props.captions}
        scenes={props.scenes}
        fontSize={props.brand.captions.fontSize}
        motion={props.brand.captions.motion}
        lowerOffset={props.brand.captions.lowerOffset}
        styleType={props.brand.captions.style}
        position={props.brand.captions.position}
        fontName={props.brand.captions.font}
        accentColor={accentPrimary}
        secondaryAccent={accentSecondary}
      />

      {/* Top Progress Bar */}
      <ProgressBar color={accentPrimary} />

      {/* Optional Safe Zone Guides */}
      <TextAudit />
      {props.showSafeZoneGuides && <SafeZoneGuides mode="reels" />}
    </AbsoluteFill>
  );
};
