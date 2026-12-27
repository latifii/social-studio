import React, { useEffect, useState } from 'react';
import { studioApi, type BrandMemory } from '../api/client';

const field = 'mt-2 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-400';

export function MemoryPanel({ slug }: { slug: string }) {
  const [data, setData] = useState<BrandMemory>();
  const [message, notify] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    studioApi.memory(slug).then(value => { if (live) setData(value); })
      .catch(error => { if (live) notify(String(error)); });
    return () => { live = false; };
  }, [slug]);
  if (!data) return <p className="text-sm text-slate-300">{message || 'در حال خواندن حافظه برند…'}</p>;

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setSaving(true);
    notify('');
    try {
      await studioApi.saveMemory(slug, {
        preferences: String(f.get('preferences')), visualStyle: String(f.get('visualStyle')),
        imageRate: Number(f.get('imageRate')), videoRate: Number(f.get('videoRate')),
      });
      notify('تنظیمات این برند ذخیره شد.');
    } catch (error) { notify(String(error)); }
    finally { setSaving(false); }
  }
  return <form onSubmit={save} className="mb-6 space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-5 text-sm text-slate-200">
    <h3 className="text-lg font-bold text-slate-100">حافظه و اعتبار برند</h3>
    <p className="text-xs leading-6 text-slate-400">این تنظیمات در تولید و بازنویسی‌های بعدی همین برند، از جمله اپیزودهای قبلی، استفاده می‌شوند.</p>
    <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
      <label>ترجیحات روایت و بازخوردها
        <textarea name="preferences" defaultValue={data.settings.preferences} rows={4} maxLength={2000}
          className={field} placeholder="مثلاً با یک سؤال کوتاه شروع کن و مثال روزمره بزن."/>
      </label>
      <label>سبک بصری ثابت
        <textarea name="visualStyle" dir="auto" defaultValue={data.settings.visualStyle} rows={4} maxLength={1200}
          className={field} placeholder="نور، رنگ‌ها، ظاهر شخصیت‌ها و فضای صحنه"/>
      </label>
      {(['videoRate','imageRate'] as const).map(key => <label key={key}>
        {key === 'videoRate' ? 'اعتبار هر ویدیو' : 'اعتبار هر تصویر یا کاور'}
        <input type="number" dir="ltr" name={key} min={0} max={1000000} step={1} required
          defaultValue={data.settings[key]} className={field}/>
      </label>)}
    </fieldset>
    <p className="text-xs leading-6 text-slate-400">نرخ‌های اولیه نمونه‌اند. نرخ را مطابق مدل Flow خود تنظیم کنید. اگر اپیزود سقف داشته باشد، این نرخ حداکثر اعتبار درخواستی هر خروجی هم هست.</p>
    <details className="border-y border-slate-700 py-3">
      <summary className="cursor-pointer">موضوع و هوک اپیزودهای اخیر ({data.recent.length.toLocaleString('fa-IR')} از ۱۵)</summary>
      {!data.recent.length && <p className="pt-3 text-slate-400">با ذخیرهٔ ایده یا سناریو، سابقهٔ برند اینجا نمایش داده می‌شود.</p>}
      <ol className="divide-y divide-slate-800">{data.recent.map((item, index) =>
        <li key={index} className="space-y-1 py-3"><strong>{item.title}</strong>
          {item.topic !== item.title && <p>{item.topic}</p>}
          {item.hook && <p className="text-indigo-200">{item.hook}</p>}
        </li>)}</ol>
    </details>
    <button className="rounded-lg bg-indigo-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={saving}>
      ذخیرهٔ حافظه و نرخ‌ها
    </button>
    <span role="status" className="mx-3 text-xs">{message}</span>
  </form>;
}
