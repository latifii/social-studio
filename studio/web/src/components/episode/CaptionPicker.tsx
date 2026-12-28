import React from 'react';
import { chooseCaptionPosition } from '@studio/schema/quality';
import { Check, Subtitles } from 'lucide-react';
import type { EpisodeCaptions, VideoProps, VideoScene } from '@studio/schema';

type Style = NonNullable<EpisodeCaptions['style']>;
type Position = NonNullable<VideoScene['captionPosition']>;
export const captionOptions = [
  ['word-highlight', 'تأکید واژه‌ای', 'همراه با گفتار'],
  ['pill', 'قاب رنگی', 'روی تصویر شلوغ'],
  ['outline', 'دورخط', 'سفید با حاشیهٔ مشکی'],
  ['paper', 'کاغذی', 'متن تیره روی کرم'],
  ['yellow', 'طلایی', 'زرد با سایهٔ تیره'],
  ['marker', 'ماژیکی', 'تأکید سبز روی واژه'],
  ['cinema', 'سینمایی', 'نوار مشکی سراسری'],
  ['minimal', 'ساده', 'بدون کادر و حرکت کلمه'],
] as const;
const labels = { 'upper-third': 'بالا', center: 'وسط', 'lower-third': 'پایین' };

export function CaptionPicker({ value, scene, brand, listicle, disabled, onChange }: {
  listicle: boolean;
  value: EpisodeCaptions;
  scene: VideoScene;
  brand: VideoProps['brand'];
  disabled: boolean;
  onChange: (value: EpisodeCaptions) => void;
}) {
  const selected = value.style ?? brand.captions.style;
  const accent = brand.colors.accentPrimary ?? '#F5B73B';
  const base = { ...brand.captions, ...value };
  const position = value.scenePositions?.[scene.id];
  const footage = scene.kind === 'still' || scene.kind === 'clip';
  const automatic = chooseCaptionPosition(scene, base, listicle);
  const scan = scene.faceScan;

  function setStyle(style?: Style) {
    onChange({ ...value, style });
  }
  function setPosition(next: Position | '') {
    const scenePositions = { ...value.scenePositions };
    if (next) scenePositions[scene.id] = next;
    else delete scenePositions[scene.id];
    onChange({ ...value, scenePositions });
  }

  return <fieldset disabled={disabled} className="min-w-0 space-y-3 border-t border-slate-700 pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="flex items-center gap-2 text-sm font-bold">
        <Subtitles size={18} className="text-indigo-400" /> سبک زیرنویس این قسمت
      </h4>
      {value.style && <button type="button" className="text-xs text-indigo-300 hover:underline"
        onClick={() => setStyle()}>بازگشت به سبک برند</button>}
    </div>
    <div className="grid gap-2 grid-cols-2 xl:grid-cols-4">
      {captionOptions.map(([style, name, description]) => {
        const active = selected === style;
        const plain = ['minimal','outline','yellow','marker'].includes(style);
        const paper = style === 'paper';
        const pill = style === 'pill';
        return <button key={style} type="button" aria-pressed={active} onClick={() => setStyle(style)}
          className={'flex min-w-0 flex-col rounded-xl border p-2 text-right disabled:opacity-60 ' +
            (active ? 'border-indigo-400 bg-indigo-500/10' : 'border-slate-700 hover:border-slate-400')}>
          <span aria-hidden className="flex h-16 items-center justify-center rounded-lg"
            style={{ background: 'linear-gradient(125deg,#473b37,#ad9279 52%,#5e493d)' }}>
            <span className="whitespace-nowrap px-2 py-1 text-[13px] font-extrabold"
              style={{ width: style === 'cinema' ? '100%' : undefined, textAlign: 'center',
                background: paper ? '#fff8e7' : plain ? 'transparent' : 'rgba(10,12,18,0.82)',
                color: paper ? '#17171a' : style === 'yellow' ? '#ffda36' : '#faf6ee',
                WebkitTextStroke: style === 'outline' ? '1.6px black' : undefined,
                paintOrder: 'stroke fill', textShadow: plain ? '0 1px 3px black, 0 0 4px black' : 'none',
                borderRadius: pill ? 30 : 6, border: pill ? '1px solid ' + accent : undefined }}>
              یک <span style={{ background: style === 'marker' ? '#a4ffbb' : undefined,
                color: style === 'marker' ? '#101016' : pill || style === 'word-highlight' ? brand.colors.accentSecondary ?? '#F5B73B' : 'inherit' }}>نگاه</span> تازه
            </span>
          </span>
          <span className="mt-2 flex items-center justify-between gap-1 text-xs font-bold">
            {name}{active && <Check size={15} className="text-indigo-400"/>}
          </span>
          <span className="mt-1 block text-[11px] leading-5 text-slate-400">{description}</span>
          {brand.captions.style === style &&
            <span className="text-[11px] font-semibold text-indigo-300">پیش‌فرض برند</span>}
        </button>;
      })}
    </div>
    <CaptionAdjustments value={base} onChange={patch => onChange({ ...value, ...patch })} />
    <div className="flex flex-wrap items-center justify-between gap-2">
      <label className="flex items-center gap-2 text-xs font-semibold">جای زیرنویس همین صحنه
        <select value={position ?? ''} onChange={e => setPosition(e.target.value as Position | '')}
          className="rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-slate-100">
          <option value="">{footage ? 'خودکار' : 'پیش‌فرض'} ({labels[!footage && automatic === 'center' ? 'lower-third' : automatic]})</option>
          <option value="upper-third">بالا</option>
          {footage && <option value="center">وسط</option>}
          <option value="lower-third">پایین</option>
        </select>
      </label>
      {footage && <p role="status" className="text-xs leading-6 text-slate-400">
        {position ? 'جایگاه دستی این صحنه در رندر حفظ می‌شود.' :
          !scan ? 'پس از آماده شدن تصویر، جایگاه بررسی می‌شود.' :
          scan.status === 'pending' ? 'در حال بررسی چهره‌ها…' :
          scan.status === 'failed' ? 'تشخیص چهره انجام نشد. جایگاه را دستی بررسی کنید.' :
          !scan.bands.length ? 'چهره‌ای تشخیص داده نشد. جای اصلی استفاده می‌شود.' :
          'جایگاه پیشنهادی با توجه به چهره‌ها: ' + labels[automatic]}
      </p>}
    </div>
  </fieldset>;
}

type Controls = VideoProps['brand']['captions'];
export function CaptionAdjustments({ value, onChange }: {
  value: Controls;
  onChange: (patch: Partial<Controls>) => void;
}) {
  const size = value.fontSize ?? 40;
  const offset = value.lowerOffset ?? 0;
  const field = 'mt-2 block w-full rounded-lg border border-slate-600 bg-slate-950 p-2 text-slate-100';
  return <div className="grid gap-4 text-xs font-medium sm:grid-cols-2">
    <label>حرکت متن
      <select className={field} value={value.motion ?? 'none'}
        onChange={e => onChange({ motion: e.target.value as Controls['motion'] })}>
        <option value="none">ثابت</option>
        <option value="fade">ظاهر شدن تدریجی</option>
        <option value="bounce">پرش و بزرگ شدن واژه</option>
      </select>
    </label>
    <label>جای اصلی زیرنویس
      <select className={field} value={value.position}
        onChange={e => onChange({ position: e.target.value as Position })}>
        <option value="upper-third">بالا</option>
        <option value="center">وسط تصویر</option>
        <option value="lower-third">پایین</option>
      </select>
    </label>
    <label>اندازهٔ متن · {size.toLocaleString('fa-IR')} پیکسل
      <input type="range" dir="ltr" min={28} max={72} value={size}
        className="mt-3 block w-full accent-indigo-500"
        onChange={e => onChange({ fontSize: Number(e.target.value) })}/>
    </label>
    <label>فاصله از لبهٔ پایین · {(696-offset).toLocaleString('fa-IR')} پیکسل
      <input type="range" dir="ltr" min={216} max={856} step={8} value={696-offset}
        className="mt-3 block w-full accent-indigo-500"
        onChange={e => onChange({ lowerOffset: 696-Number(e.target.value) })}/>
      <span className="block mt-1 text-slate-400">فقط برای جایگاه پایین</span>
      {offset > 24 && <span className="block mt-1 text-amber-600">ممکن است دکمه‌ها یا توضیحات ریلز روی متن بیفتند.</span>}
    </label>
    <button className="text-right text-indigo-300" type="button" onClick={() =>
      onChange({fontSize: 40, lowerOffset: 0, motion: 'none', position: 'lower-third'})}>بازنشانی اندازه، حرکت و جایگاه</button>
  </div>;
}
