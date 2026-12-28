import { chooseCaptionPosition } from '@studio/schema/quality';
import React, { useState } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import type { EpisodeCaptions } from '@studio/schema';
import { CaptionPicker } from './CaptionPicker';
import { Lock, Unlock, RotateCcw, Upload, Film, Check } from 'lucide-react';
import { ExplainerReel } from '@remotion-src/formats/ExplainerReel';
import { ListicleReel } from '@remotion-src/formats/ListicleReel';
import { studioApi, type EpisodeDetailResponse, type ShotVersion } from '../../api/client';

const action = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-600 px-3 py-2 text-xs font-bold hover:bg-slate-700 disabled:opacity-40';
const fa = (n: number) => n.toLocaleString('fa-IR', { maximumFractionDigits: 2 });

function Media({ file, small }: { file?: ShotVersion; small?: boolean }) {
  const size = small ? 'w-full h-full object-cover' : 'w-full max-h-80 object-contain bg-black rounded-lg';
  if (!file) return <Film className="m-auto h-6 w-6 text-slate-500" />;
  return file.mime.startsWith('image/')
    ? <img className={size} src={file.url} alt="" loading="lazy" />
    : <video className={size} src={file.url} muted controls={!small} playsInline preload="metadata" />;
}

export function Storyboard({ detail, refresh, regenerate }: {
  detail: EpisodeDetailResponse; refresh: () => void; regenerate: (key: string) => void;
}) {
  const { id, script, storyboard: shots, pipelineState } = detail.episode;
  const [index, select] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, string>>(() => Object.create(null));
  const [compare, setCompare] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, notify] = useState('');
  const player = React.useRef<PlayerRef>(null);
  const [draft, setDraft] = useState<EpisodeCaptions | null>(null);
  const settings = draft ?? detail.episode.captionSettings ?? {};
  const source = detail.previewVideoProps;
  const video = React.useMemo(() => {
    if (!source || !draft) return source;
    const captions = { ...detail.brand.profile.video.captions, ...draft, style: draft.style ?? detail.brand.profile.video.captions.style };
    return {
      ...source,
      brand: { ...source.brand, captions },
      scenes: source.scenes.map(s => ({ ...s, captionPosition: draft.scenePositions?.[s.id] ?? chooseCaptionPosition(s, captions, source.format === 'ListicleReel') })),
    };
  }, [source, draft, detail.brand.profile.video.captions]);
  const scenes = (script?.scenes ?? []).map(scene => ({
    scene, timing: video?.scenes.find(s => s.id === scene.id),
    shot: shots.find(s => s.shotKey === scene.shotKey),
    narration: script?.segments.filter(s => scene.segmentIds.includes(s.id)).map(s => s.text).join(' '),
  }));
  const items = [...scenes, ...shots.filter(s => !scenes.some(row => row.shot === s))
    .map(shot => ({ scene: undefined, timing: undefined, shot, narration: '' }))];
  const row = items[index] ?? items[0];
  if (!row || (!shots.length && pipelineState.stage !== 'storyboard')) return null;
  const { shot, timing, scene } = row;
  const motion = scene?.kind === 'kinetic-text' || scene?.kind === 'title-card';
  const key = shot?.shotKey ?? '';
  const current = shot?.versions.find(v => v.current);
  const previous = shot?.versions.filter(v => !v.current) ?? [];
  const other = previous.find(v => v.id === compare);
  const text = Object.hasOwn(drafts, key) ? drafts[key] : shot?.prompt ?? '';
  const dirty = text.trim() !== shot?.prompt.trim();
  const disabled = busy || pipelineState.active || detail.jobs.some(j => ['queued','running','needs_review'].includes(j.status));
  const ready = shots.every(s => s.versions.some(v => v.current));
  const start = Math.round((timing?.startMs ?? 0) * 0.03);
  const frames = Math.max(30, Math.ceil((video?.durationMs ?? 0) * 0.03));
  function previewCaptions(next: EpisodeCaptions) {
    setDraft(next);
    setCompare('');
    notify('');
    const word = video?.captions.find(w => scene?.segmentIds.includes(w.segmentId));
    if (word && player.current && !player.current.isPlaying()) {
      const end = Math.round((timing?.endMs ?? 0) * 0.03);
      player.current.seekTo(Math.max(start, Math.min(end - 1, frames - 1, Math.round((word.startMs + 260) * 0.03))));
    }
  }
  async function run(task: () => Promise<unknown>, success: string) {
    setBusy(true);
    notify('');
    try {
      await task();
      refresh();
      notify(success);
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }
  async function confirmRegeneration() {
    if (!shot) return;
    setBusy(true);
    notify('');
    try {
      const plan = await studioApi.budget(id);
      const cost = (shot.type === 'video' ? plan.videoRate : plan.imageRate) * (shot.variants ?? 1);
      if (plan.remaining !== null && cost > plan.remaining) {
        notify('اعتبار کافی نیست. برای این شات ' + fa(cost) + ' اعتبار لازم است.');
        return;
      }
      if (window.confirm('هزینهٔ تقریبی بازتولید این شات ' + fa(cost) + ' اعتبار Flow است. ادامه می‌دهید؟')) {
        regenerate(shot.shotKey);
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }
  return <section dir="rtl" className="min-w-0 overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 text-slate-100">
    <header className="flex flex-wrap items-center justify-between gap-3 p-4">
      <div>
        <h3 className="font-bold text-slate-100">استوری‌بورد</h3>
        <p className="mt-1 text-xs text-slate-400">{fa(scenes.length)} صحنه · {fa(shots.reduce((sum,s) => sum + s.credits, 0))} اعتبار ثبت‌شده</p>
      </div>
      <button type="button" className={action + ' bg-emerald-700 text-white'}
        disabled={disabled || !!draft || !ready || !detail.episode.audioApproved || !detail.episode.scriptApproved}
        onClick={() => run(() => studioApi.renderBoard(id), 'رندر با فایل‌های انتخابی شروع شد.')}>
        <Check size={16}/> تأیید و رندر با همین فایل‌ها
      </button>
    </header>
    <div className="flex gap-2 overflow-x-auto bg-slate-950 p-3" aria-label="صحنه‌های اپیزود">
      {items.map((item, i) => <button key={i} type="button" aria-pressed={item === row}
        onClick={() => { select(i); setCompare(''); notify(''); }}
        className={'relative flex h-32 w-24 shrink-0 overflow-hidden rounded-lg border-2 ' +
          (item === row ? 'border-indigo-400' : 'border-transparent opacity-75 hover:opacity-100')}>
        <Media small file={item.shot?.versions.find(v => v.current)} />
        {item.shot?.locked && <Lock className="absolute left-1 top-1 rounded bg-black/70 p-1" size={22} />}
        <span className="absolute inset-x-0 bottom-0 bg-black/75 py-1 text-xs text-white">
          {item.shot?.shotKey === 'cover' ? 'کاور' : 'صحنه ' + fa(i+1)}
        </span>
      </button>)}
    </div>
    <div className="grid gap-5 p-4 md:grid-cols-[minmax(190px,255px)_1fr]">
      <div className="min-w-0">
        {other ? <div className="grid grid-cols-2 gap-2 text-center text-xs">
          <div>فعلی<Media file={current}/></div><div>قبلی<Media file={other}/></div>
        </div> : video && timing && start < frames - 1 ? <div dir="ltr" className="mx-auto max-w-[255px] overflow-hidden rounded-xl bg-black">
          <Player ref={player} key={[scene?.id, current?.id, start, scene?.alternateLayout].join(':')}
            component={video.format === 'ListicleReel' ? ListicleReel : ExplainerReel}
            inputProps={video} durationInFrames={frames} compositionWidth={1080} compositionHeight={1920}
            fps={30} controls initialFrame={start} inFrame={start}
            outFrame={Math.min(frames - 1, Math.max(start + 1, Math.round(timing.endMs * 0.03) - 1))}
            style={{ width: '100%', aspectRatio: '9/16' }}/>
        </div> : <Media file={current}/>}
        {timing && <p className="mt-2 text-center text-xs text-slate-400">
          {fa(timing.startMs / 1000)} تا {fa(timing.endMs / 1000)} ثانیه · همراه نریشن
        </p>}
      </div>
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>{key === 'cover' ? 'کاور' : 'صحنه ' + fa(index+1)} · {shot ? shot.type === 'video' ? 'ویدیو' : 'تصویر' : 'موشن گرافیک'}</strong>
          {shot && <span className="text-xs text-slate-400">{fa(shot.credits)} اعتبار برای این شات</span>}
        </div>
        {row.narration && <p className="text-sm leading-7 text-slate-200">{row.narration}</p>}
        {timing && video && <CaptionPicker listicle={video.format === 'ListicleReel'} value={settings} scene={timing}
          brand={{ ...video.brand, captions: detail.brand.profile.video.captions }}
          disabled={disabled} onChange={previewCaptions} />}
        {draft && <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={action + ' bg-indigo-600 text-white'} disabled={disabled}
            onClick={() => run(async () => {
              await studioApi.saveCaptionSettings(id, draft);
              setDraft(null);
            }, 'تنظیمات زیرنویس ذخیره شد. برای خروجی جدید، با همین فایل‌ها رندر بگیرید.')}>
            ذخیرهٔ تنظیمات زیرنویس
          </button>
          <button type="button" className={action} disabled={busy} onClick={() => setDraft(null)}>انصراف</button>
        </div>}
        {motion && <div className="space-y-2">
          <button type="button" className={action + ' bg-indigo-600 text-white'} disabled={disabled}
            onClick={() => run(() => studioApi.regenerateMotion(id, scene.id),
              scene.alternateLayout ? 'طرح اولیه برگشت.' : 'طرح جدید ذخیره شد.')}>
            <RotateCcw size={14}/> بازتولید موشن گرافیک
          </button>
          <p className="text-xs leading-6 text-slate-400">
            {scene.alternateLayout ? 'با کلیک دوباره به طرح اولیه برمی‌گردید.' : 'طرح صحنه عوض می‌شود و متن و نریشن حفظ می‌شوند.'}
            {' '}بدون مصرف اعتبار Flow
          </p>
        </div>}
        {shot && <>
          <label className="block text-xs text-slate-400">پرامپت تولید رسانه
            <textarea dir="auto" rows={5} value={text} disabled={disabled || shot.locked}
              onChange={e => setDrafts({ ...drafts, [key]: e.target.value })}
              className="mt-2 block w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm leading-6 text-slate-100"/>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={action} disabled={disabled || shot.locked || !dirty || !text.trim()}
              onClick={() => run(() => studioApi.editShot(id,key,{ prompt: text.trim() }), 'پرامپت ذخیره شد. برای تغییر فایل، شات را بازتولید کنید.')}>ذخیره پرامپت</button>
            <button type="button" className={action + ' bg-indigo-600 text-white'} disabled={disabled || shot.locked || dirty}
              onClick={confirmRegeneration}>
              <RotateCcw size={14}/> بازتولید همین شات
            </button>
            <button type="button" className={action} disabled={disabled || (!current && !shot.locked) || dirty}
              onClick={() => run(() => studioApi.editShot(id,key,{ locked: !shot.locked }), shot.locked ? 'قفل باز شد.' : 'شات قفل شد.')}>
              {shot.locked ? <Unlock size={14}/> : <Lock size={14}/>} {shot.locked ? 'باز کردن قفل' : 'قفل شات'}
            </button>
            <label className={action + (disabled || shot.locked ? ' opacity-40' : ' cursor-pointer')}>
              <Upload size={14}/> جایگزینی فایل
              <input className="sr-only" type="file" disabled={disabled || shot.locked}
                accept={shot.type === 'video' ? '.mp4,.mov,.webm' : '.png,.jpg,.jpeg,.webp'}
                onChange={e => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void run(() => studioApi.uploadEpisodeAsset(id,{ step:'assets', shotKey:key, file }), 'فایل جایگزین شد.');
                }}/>
            </label>
          </div>
          {previous.length > 0 && <div className="flex flex-wrap items-center gap-2 border-t border-slate-700 pt-3">
            <select className="max-w-full rounded-lg bg-slate-800 p-2 text-xs" aria-label="مقایسه نسخه‌ها" value={compare} onChange={e => setCompare(e.target.value)}>
              <option value="">مقایسه با نسخه‌های قبلی ({fa(previous.length)})</option>
              {previous.map((v,i) => <option key={v.id} value={v.id}>نسخه {fa(previous.length-i)} · {new Date(v.createdAt).toLocaleString('fa-IR')} · {fa(v.credits)} اعتبار</option>)}
            </select>
            {other && <button type="button" disabled={disabled || shot.locked} className={action}
              onClick={() => run(async () => { await studioApi.editShot(id,key,{ versionId:other.id }); setCompare(''); }, 'نسخه بازیابی شد.')}>بازیابی این نسخه</button>}
          </div>}
        </>}
        {message && <p role="status" className="text-sm text-indigo-200">{message}</p>}
      </div>
    </div>
  </section>;
}
