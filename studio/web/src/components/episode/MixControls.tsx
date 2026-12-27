import React from 'react';
import { Minus, Plus } from 'lucide-react';
import type { VisualMix } from '@studio/schema';

const tracks = [
  { field: 'videoCount', label: 'ویدیو', color: '#7650ed' },
  { field: 'imageCount', label: 'عکس', color: '#16ab99' },
  { field: 'motionCount', label: 'موشن‌گرافیک', color: '#efac42' },
] as const;

export function mixTotal(mix: VisualMix) {
  return tracks.reduce((sum, track) => sum + mix[track.field], 0);
}

export function MixControls({ mix, onChange }: { mix: VisualMix; onChange: (mix: VisualMix) => void }) {
  const total = mixTotal(mix);
  return <>
    <div className="track-counts">
      {tracks.map(({ field, label, color }) => {
        const count = mix[field];
        const change = (n: number) => onChange({ ...mix, preset: 'custom', [field]: Math.max(0, Math.min(20, Math.trunc(n))) });
        return <div key={field}>
          <label htmlFor={field}><i style={{ background: color }} />{label}</label>
          <div dir="ltr">
            <button aria-label={'کاهش تعداد ' + label} disabled={!count} onClick={() => change(count - 1)}><Minus /></button>
            <input id={field} type="number" min={0} max={20} value={count}
              onChange={e => change(Number(e.target.value) || 0)} />
            <button aria-label={'افزایش تعداد ' + label} disabled={count >= 20} onClick={() => change(count + 1)}><Plus /></button>
          </div>
        </div>;
      })}
    </div>
    {total ? <div className="mix-strip" aria-hidden="true">
      {tracks.map(({ field, color }) => mix[field] > 0 &&
        <span key={field} style={{ flex: mix[field], background: color }} />)}
    </div> : <p className="alert" role="alert">حداقل یک صحنه انتخاب کنید.</p>}
  </>;
}
