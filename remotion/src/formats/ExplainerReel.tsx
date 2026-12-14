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
import { resolveAssetUrl } from '../shared/assets';
import { CaptionsEngine } from '../shared/CaptionsEngine';
import { getFontFamily, loadLocalFonts } from '../shared/fonts';
import { KenBurns } from '../shared/KenBurns';
import { ProgressBar } from '../shared/ProgressBar';
import { SafeZoneGuides } from '../shared/SafeZoneGuides';

void loadLocalFonts();

function dbToLinear(db: number): number {
  return Math.min(1, Math.max(0, Math.pow(10, db / 20)));
}

const KineticTextScene: React.FC<{
  text: string;
  bg: string;
  ink: string;
  accent: string;
  displayFont: string;
}> = ({ text, bg, ink, accent, displayFont }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 16, stiffness: 220 } });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: bg,
        justifyContent: 'center',
        alignItems: 'center',
        padding: '0 84px',
        direction: 'rtl',
      }}
    >
      <div
        style={{
          padding: '44px 48px',
          borderRadius: 28,
          border: `3px solid ${accent}`,
          backgroundColor: `${accent}18`,
          textAlign: 'center',
          fontFamily: getFontFamily(displayFont),
          fontSize: 78,
          fontWeight: 900,
          lineHeight: 1.25,
          color: ink,
          transform: `scale(${interpolate(enter, [0, 1], [0.88, 1])})`,
          opacity: interpolate(enter, [0, 0.5, 1], [0, 0.9, 1]),
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
};

const TitleCardScene: React.FC<{
  text: string;
  bg: string;
  ink: string;
  accent: string;
  handle: string;
  displayFont: string;
  bodyFont: string;
}> = ({ text, bg, ink, accent, handle, displayFont, bodyFont }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 18, stiffness: 200 } });

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at 50% 35%, ${accent}33 0%, ${bg} 72%)`,
        justifyContent: 'center',
        alignItems: 'center',
        padding: '0 80px',
        direction: 'rtl',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 24,
          transform: `translateY(${interpolate(enter, [0, 1], [24, 0])}px)`,
          opacity: enter,
        }}
      >
        <div
          style={{
            width: 96,
            height: 6,
            borderRadius: 999,
            backgroundColor: accent,
          }}
        />
        <div
          style={{
            fontFamily: getFontFamily(displayFont),
            fontSize: 82,
            fontWeight: 900,
            color: ink,
            textAlign: 'center',
            lineHeight: 1.2,
          }}
        >
          {text}
        </div>
        <div
          style={{
            fontFamily: getFontFamily(bodyFont),
            fontSize: 28,
            fontWeight: 700,
            color: accent,
          }}
        >
          {handle}
        </div>
      </div>
    </AbsoluteFill>
  );
};

const SceneRenderer: React.FC<{
  scene: VideoScene;
  durationFrames: number;
  props: VideoProps;
}> = ({ scene, durationFrames, props }) => {
  const bg = props.brand.colors.background ?? '#0C0E14';
  const ink = props.brand.colors.ink ?? '#FAF6EE';
  const accent = props.brand.colors.accentPrimary ?? '#F5B73B';

  if (scene.kind === 'clip' && scene.assetKey) {
    return (
      <AbsoluteFill>
        <OffthreadVideo
          src={resolveAssetUrl(scene.assetKey)}
          muted
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      </AbsoluteFill>
    );
  }

  if (scene.kind === 'still' && scene.assetKey) {
    return (
      <KenBurns
        src={scene.assetKey}
        motion={scene.motion ?? 'kenburns-in'}
        durationFrames={durationFrames}
      />
    );
  }

  if (scene.kind === 'title-card') {
    return (
      <TitleCardScene
        text={scene.text ?? ''}
        bg={bg}
        ink={ink}
        accent={accent}
        handle={props.brand.handle}
        displayFont={props.brand.displayFont}
        bodyFont={props.brand.bodyFont}
      />
    );
  }

  return (
    <KineticTextScene
      text={scene.text ?? ''}
      bg={bg}
      ink={ink}
      accent={accent}
      displayFont={props.brand.displayFont}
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
      <Audio src={resolveAssetUrl(props.audio.narrationKey)} />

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
      {props.scenes.map((scene) => {
        const from = Math.max(0, Math.round((scene.startMs / 1000) * fps));
        const end = Math.max(from + 1, Math.round((scene.endMs / 1000) * fps));
        const durationInFrames = Math.max(1, end - from);

        return (
          <Sequence key={scene.id} from={from} durationInFrames={durationInFrames}>
            <SceneRenderer scene={scene} durationFrames={durationInFrames} props={props} />
            {/* Subtle top/bottom legibility vignette for captions */}
            <AbsoluteFill
              style={{
                background:
                  'linear-gradient(180deg, rgba(10,12,18,0.36) 0%, transparent 22%, transparent 66%, rgba(10,12,18,0.58) 100%)',
                pointerEvents: 'none',
              }}
            />
          </Sequence>
        );
      })}

      {/* Word-level RTL Persian Captions */}
      <CaptionsEngine
        captions={props.captions}
        styleType={props.brand.captions.style}
        position={props.brand.captions.position}
        fontName={props.brand.captions.font}
        accentColor={accentPrimary}
        secondaryAccent={accentSecondary}
      />

      {/* Top Progress Bar */}
      <ProgressBar color={accentPrimary} />

      {/* Optional Safe Zone Guides */}
      {props.showSafeZoneGuides && <SafeZoneGuides mode="reels" />}
    </AbsoluteFill>
  );
};
