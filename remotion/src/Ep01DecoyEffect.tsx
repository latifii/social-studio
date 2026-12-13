import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Img,
  OffthreadVideo,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {
  AlertTriangle,
  CheckCircle2,
  EyeOff,
  ShieldAlert,
  Tag,
} from 'lucide-react';
import { COLORS } from './theme';
import { CaptionsOverlay } from './components/CaptionsOverlay';
import { CalloutMarker, EditorialTag } from './components/KineticText';
import {
  DecoyDropOverlay,
  DecoyRevealScene,
  PriceDeltaOverlay,
  SharePillCTA,
  StrikeDecoyUIScene,
  TwoTierOverlay,
} from './components/DecoyMotionScenes';

const secToFrames = (sec: number, fps: number) => Math.round(sec * fps);

const KenBurnsImage: React.FC<{
  src: string;
  fromScale?: number;
  toScale?: number;
  fromX?: number;
  toX?: number;
  durationFrames: number;
}> = ({ src, fromScale = 1.0, toScale = 1.12, fromX = 0, toX = 0, durationFrames }) => {
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, durationFrames], [fromScale, toScale], {
    extrapolateRight: 'clamp',
  });
  const x = interpolate(frame, [0, durationFrames], [fromX, toX], {
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill style={{ overflow: 'hidden' }}>
      <Img
        src={staticFile(src)}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `scale(${scale}) translateX(${x}px)`,
        }}
      />
    </AbsoluteFill>
  );
};

const MutedVideoScene: React.FC<{ src: string }> = ({ src }) => (
  <AbsoluteFill>
    <OffthreadVideo
      src={staticFile(src)}
      muted
      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
    />
  </AbsoluteFill>
);

const SubtleVignette: React.FC = () => (
  <AbsoluteFill
    style={{
      background:
        'linear-gradient(180deg, rgba(10,12,18,0.52) 0%, rgba(10,12,18,0.0) 26%, rgba(10,12,18,0.04) 68%, rgba(10,12,18,0.68) 100%)',
      pointerEvents: 'none',
    }}
  />
);

export const Ep01DecoyEffect: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const f = (s: number) => secToFrames(s, fps);

  const s1Start = f(0.0);
  const s2Start = f(4.95);
  const s3Start = f(8.2);
  const s4Start = f(14.6);
  const s5Start = f(18.05);
  const s6Start = f(23.35);
  const s7Start = f(25.6);
  const s8Start = f(28.0);
  const s9Start = f(32.8);
  const s10Start = f(36.2);
  const s11Start = f(40.0);
  const endFrame = durationInFrames;

  const progressPct = (frame / durationInFrames) * 100;

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bgDark }}>
      {/* Master Voiceover — gemini-3.8-flash-tts / Bodi / 1.12x */}
      <Audio src={staticFile('audio/narration-final-v2-43s.m4a')} />

      {/* Background Music — subtle editorial bed under voiceover */}
      <Audio src={staticFile('music/Minimalist Reel Bed.mp3')} volume={0.14} />

      {/* Frame-Exact Motion Graphics Sound Effects (SFX) */}
      <Sequence from={s1Start + 5} durationInFrames={15}><Audio src={staticFile('sfx/pop.wav')} volume={0.35} /></Sequence>
      <Sequence from={s2Start + 4} durationInFrames={15}><Audio src={staticFile('sfx/pop.wav')} volume={0.32} /></Sequence>
      <Sequence from={s3Start + 4} durationInFrames={15}><Audio src={staticFile('sfx/pop.wav')} volume={0.30} /></Sequence>
      <Sequence from={s3Start + 88} durationInFrames={18}><Audio src={staticFile('sfx/click.wav')} volume={0.55} /></Sequence>
      <Sequence from={s4Start + 4} durationInFrames={20}><Audio src={staticFile('sfx/whoosh.wav')} volume={0.45} /></Sequence>
      <Sequence from={s5Start + 32} durationInFrames={15}><Audio src={staticFile('sfx/pop.wav')} volume={0.38} /></Sequence>
      <Sequence from={s6Start + 20} durationInFrames={20}><Audio src={staticFile('sfx/thud.wav')} volume={0.62} /></Sequence>
      <Sequence from={s7Start + 14} durationInFrames={15}><Audio src={staticFile('sfx/pop.wav')} volume={0.32} /></Sequence>
      <Sequence from={s9Start + 24} durationInFrames={18}><Audio src={staticFile('sfx/snip.wav')} volume={0.52} /></Sequence>
      <Sequence from={s10Start + 4} durationInFrames={24}><Audio src={staticFile('sfx/chime.wav')} volume={0.38} /></Sequence>
      <Sequence from={s11Start + 4} durationInFrames={24}><Audio src={staticFile('sfx/chime.wav')} volume={0.42} /></Sequence>

      {/* Scene 1 (0.00–4.95s): Video 1 — Living Room Hook + Concise 2-word Icon Tag */}
      <Sequence from={s1Start} durationInFrames={s2Start - s1Start}>
        <MutedVideoScene src="assets/video-01.mp4" />
        <SubtleVignette />
        <div style={{ position: 'absolute', top: 185, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
          <EditorialTag
            icon={<Tag size={22} strokeWidth={2.5} />}
            label="تله اشتراک؟"
            accentColor={COLORS.gold}
            showUnderline
            delayFrames={5}
          />
        </div>
      </Sequence>

      {/* Scene 2 (4.95–8.20s): Video 2 — Tight Face Close-up + Minimal Top Tag */}
      <Sequence from={s2Start} durationInFrames={s3Start - s2Start}>
        <MutedVideoScene src="assets/video-02.mp4" />
        <SubtleVignette />
        <div style={{ position: 'absolute', top: 195, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
          <EditorialTag
            icon={<ShieldAlert size={22} strokeWidth={2.5} />}
            label="توهم انتخاب"
            accentColor={COLORS.coral}
            delayFrames={4}
          />
        </div>
      </Sequence>

      {/* Scene 3 (8.20–14.60s): Image 1 — Top-Down Desk + Icon Pricing Tokens & Cursor Click */}
      <Sequence from={s3Start} durationInFrames={s4Start - s3Start}>
        <KenBurnsImage
          src="assets/image-01.jpeg"
          fromScale={1.0}
          toScale={1.14}
          durationFrames={s4Start - s3Start}
        />
        <SubtleVignette />
        <TwoTierOverlay />
      </Sequence>

      {/* Scene 4 (14.60–18.05s): Video 3 — Angled Desk Drop-In + Swinging Fishing-Hook Tag */}
      <Sequence from={s4Start} durationInFrames={s5Start - s4Start}>
        <MutedVideoScene src="assets/video-03.mp4" />
        <SubtleVignette />
        <DecoyDropOverlay />
      </Sequence>

      {/* Scene 5 (18.05–23.35s): Video 4 — Side Profile Study Desk + Circular 550->600 Arc */}
      <Sequence from={s5Start} durationInFrames={s6Start - s5Start}>
        <MutedVideoScene src="assets/video-04.mp4" />
        <SubtleVignette />
        <PriceDeltaOverlay />
      </Sequence>

      {/* Scene 6 (23.35–25.60s): Pure Remotion MG 1 — Vox-Editorial Decoy Data Viz */}
      <Sequence from={s6Start} durationInFrames={s7Start - s6Start}>
        <DecoyRevealScene />
      </Sequence>

      {/* Scene 7 (25.60–28.00s): Image 2 — Low-Angle Dark Studio + Vox Callout Marker */}
      <Sequence from={s7Start} durationInFrames={s8Start - s7Start}>
        <KenBurnsImage
          src="assets/image-02.jpeg"
          fromScale={1.02}
          toScale={1.13}
          durationFrames={s8Start - s7Start}
        />
        <SubtleVignette />
        <CalloutMarker
          icon={<EyeOff size={22} strokeWidth={2.5} />}
          label="فقط طعمه"
          accentColor={COLORS.coral}
          x={220}
          y={520}
          delayFrames={3}
        />
      </Sequence>

      {/* Scene 8 (28.00–32.80s): Image 3 — Wide Isometric Home Office + Concise 2-word Badge */}
      <Sequence from={s8Start} durationInFrames={s9Start - s8Start}>
        <KenBurnsImage
          src="assets/image-03.jpeg"
          fromScale={1.06}
          toScale={1.16}
          fromX={-20}
          toX={20}
          durationFrames={s9Start - s8Start}
        />
        <SubtleVignette />
        <div style={{ position: 'absolute', top: 195, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
          <EditorialTag
            icon={<AlertTriangle size={22} strokeWidth={2.5} />}
            label="فرصت یا تله؟"
            accentColor={COLORS.gold}
            delayFrames={5}
          />
        </div>
      </Sequence>

      {/* Scene 9 (32.80–36.20s): Pure Remotion MG 2 — Mobile UI Scissors Slash & Ghost Morph */}
      <Sequence from={s9Start} durationInFrames={s10Start - s9Start}>
        <StrikeDecoyUIScene />
      </Sequence>

      {/* Scene 10 (36.20–40.00s): Image 4 — Bright Cozy Cafe + Ultra-Compact Check Badge */}
      <Sequence from={s10Start} durationInFrames={s11Start - s10Start}>
        <KenBurnsImage
          src="assets/image-04.jpeg"
          fromScale={1.0}
          toScale={1.1}
          durationFrames={s11Start - s10Start}
        />
        <SubtleVignette />
        <div style={{ position: 'absolute', top: 195, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
          <EditorialTag
            icon={<CheckCircle2 size={22} strokeWidth={2.5} />}
            label="فقط اول و آخر"
            accentColor={COLORS.emerald}
            delayFrames={4}
          />
        </div>
      </Sequence>

      {/* Scene 11 (40.00–43.25s): Video 5 — Outdoor Golden-Hour Sidewalk + Swooping Share Pill */}
      <Sequence from={s11Start} durationInFrames={endFrame - s11Start}>
        <MutedVideoScene src="assets/video-05.mp4" />
        <SubtleVignette />
        <div style={{ position: 'absolute', top: 195, left: 0, right: 0, display: 'flex', justifyContent: 'center' }}>
          <SharePillCTA />
        </div>
      </Sequence>

      {/* Sleek Rolling Persian Captions (Instagram Safe Zone) */}
      <CaptionsOverlay />

      {/* Ultra-Thin Golden Retention Progress Bar */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 6,
          backgroundColor: 'rgba(255,255,255,0.10)',
          zIndex: 100,
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${progressPct}%`,
            background: `linear-gradient(90deg, ${COLORS.gold}, #FFE08A)`,
            boxShadow: `0 0 12px ${COLORS.goldGlow}`,
          }}
        />
      </div>
    </AbsoluteFill>
  );
};
