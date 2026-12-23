import { AbsoluteFill } from 'remotion';
import { TextAudit } from '../shared/TextAudit';
import React from 'react';
import { DynamicCoverInputProps } from '@studio/schema';
import { loadLocalFonts } from '../shared/fonts';
import { BoldPosterCover } from './templates/BoldPosterCover';
import { DarkEditorialCover } from './templates/DarkEditorialCover';
import { MagazineFrameCover } from './templates/MagazineFrameCover';
import { PaperTornCover } from './templates/PaperTornCover';

void loadLocalFonts();

export const DynamicCover: React.FC<DynamicCoverInputProps> = (props) => (
  <AbsoluteFill><Template {...props} /><TextAudit cover /></AbsoluteFill>
);

const Template: React.FC<DynamicCoverInputProps> = (props) => {
  switch (props.cover.template) {
    case 'paper-torn':
      return <PaperTornCover {...props} />;
    case 'dark-editorial':
      return <DarkEditorialCover {...props} />;
    case 'magazine-frame':
      return <MagazineFrameCover {...props} />;
    case 'bold-poster':
      return <BoldPosterCover {...props} />;
    default:
      throw new Error(`Unsupported cover template: "${String(props.cover.template)}"`);
  }
};
