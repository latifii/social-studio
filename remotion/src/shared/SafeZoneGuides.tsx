import { COVER_LIMITS, REEL_LIMITS } from '@studio/schema/quality';
import React from 'react';
import { AbsoluteFill } from 'remotion';

export const SafeZoneGuides: React.FC<{ mode?: 'reels' | 'cover' }> = ({ mode = 'reels' }) => {
  if (mode === 'cover') {
    return (
      <AbsoluteFill style={{ pointerEvents: 'none', zIndex: 90 }}>
        {/* 3:4 Profile Grid crop lines (y: 240..1680 on 1080x1920) */}
        <div
          style={{
            position: 'absolute',
            top: COVER_LIMITS.top,
            left: 0,
            right: 0,
            bottom: 1920 - COVER_LIMITS.bottom,
            borderTop: '3px dashed rgba(190, 55, 35, 0.85)',
            borderBottom: '3px dashed rgba(190, 55, 35, 0.85)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            top: 248,
            left: 16,
            backgroundColor: 'rgba(190, 55, 35, 0.9)',
            color: '#fff',
            padding: '4px 10px',
            borderRadius: 6,
            fontSize: 18,
            fontWeight: 700,
          }}
        >
          3:4 Profile Grid Safe Area (1080×1440)
        </div>
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill style={{ pointerEvents: 'none', zIndex: 90 }}>
      <div style={{ position: 'absolute', top: REEL_LIMITS.top, bottom: 1920 - REEL_LIMITS.bottom,
        left: REEL_LIMITS.inset, right: REEL_LIMITS.inset, borderInline: '2px dashed rgba(239,68,68,0.75)' }} />
      {/* Top 14% Reels UI header safe zone */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: REEL_LIMITS.top,
          backgroundColor: 'rgba(239, 68, 68, 0.14)',
          borderBottom: '2px dashed rgba(239, 68, 68, 0.75)',
        }}
      />
      {/* Bottom 35% Reels UI caption/action safe zone */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: 1920 - REEL_LIMITS.bottom,
          backgroundColor: 'rgba(239, 68, 68, 0.14)',
          borderTop: '2px dashed rgba(239, 68, 68, 0.75)',
        }}
      />
    </AbsoluteFill>
  );
};
