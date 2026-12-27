import React, { useEffect, useState } from 'react';
import { studioApi, type FlowBudget } from '../../api/client';

const fa = (value: number) => value.toLocaleString('fa-IR');

export function BudgetPanel({ id, revision }: { id: string; revision?: string }) {
  const [budget, setBudget] = useState<FlowBudget>();
  const [draft, setDraft] = useState<string>();
  const [notice, notify] = useState('');
  const [saving, setSaving] = useState(false);
  const [retry, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    studioApi.budget(id).then(result => {
      if (live) setBudget(result);
    }).catch(error => {
      if (live) { setBudget(undefined); notify(String(error)); }
    });
    return () => { live = false; };
  }, [id, revision, retry]);
  if (!budget) return <div className="text-sm text-slate-300">{notice || 'در حال برآورد اعتبار Flow…'}
    {notice && <button type="button" className="mr-3 underline" onClick={() => { notify(''); refresh(n => n+1); }}>تلاش دوباره</button>}
  </div>;
  const { spent, reserved, remaining, estimate, limit, planned } = budget;
  const videos = planned.filter(s => s.type === 'video').length;
  const exceeds = remaining !== null && estimate > remaining;
  const value = draft ?? String(limit ?? '');
  const valid = value === '' || (Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 1_000_000);
  async function save() {
    setSaving(true);
    try {
      const result = await studioApi.saveLimit(id, value === '' ? null : Number(value));
      setBudget(old => old && { ...old, ...result });
      setDraft(undefined);
      notify('سقف ذخیره شد.');
      refresh(n => n+1);
    } catch (error) { notify(String(error)); }
    finally { setSaving(false); }
  }
  return <section className="space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-5 text-sm text-slate-200">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="font-bold text-slate-100">اعتبار Flow این اپیزود</h3>
      <span>برآورد ساخت رسانه‌ها <b className="mr-2 text-lg text-indigo-200">{fa(estimate)} اعتبار</b></span>
    </div>
    <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-300">
      <span>ثبت‌شده {fa(spent)}</span><span>رزرو {fa(reserved)}</span>
      <span>سقف {limit === null ? 'نامحدود' : fa(limit)}</span>
      {remaining !== null && <span>آزاد {fa(remaining)}</span>}
    </div>
    {!!limit && <div className="flex h-2 overflow-hidden rounded-full bg-slate-700">
      <div className="bg-indigo-400" style={{width: spent/limit*100+'%'}}/>
      <div className="bg-amber-400" style={{width: reserved/limit*100+'%'}}/>
    </div>}
    <details className="text-xs leading-6 text-slate-400">
      <summary className="cursor-pointer">{fa(videos)} ویدیو · {fa(planned.length-videos)} تصویر و کاور · {fa(budget.cached.length)} فایل قابل استفادهٔ مجدد</summary>
      <p>نرخ تنظیم‌شده برای ویدیو {fa(budget.videoRate)} و برای تصویر {fa(budget.imageRate)} اعتبار است. نرخ‌های اولیه نمونه‌اند و در صفحهٔ برند قابل تغییرند.</p>
      {planned.map(item => <div key={item.shotKey} className="flex justify-between border-t border-slate-800">
        <bdi>{item.shotKey}</bdi><span>{fa(item.credits)} اعتبار</span>
      </div>)}
    </details>
    {budget.approximate && <p className="text-xs text-slate-400">پس از زمان‌بندی نریشن، برآورد با فایل‌های قابل استفاده دوباره محاسبه می‌شود.</p>}
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2">سقف کل اپیزود
        <input type="number" dir="ltr" min={0} step={1} max={1000000} placeholder="نامحدود" value={value}
          onChange={e => { setDraft(e.target.value); notify('برای اعمال تغییر، سقف را ذخیره کنید.'); }}
          className="w-28 rounded-lg border border-slate-600 bg-slate-950 p-2 text-slate-100"/>
      </label>
      <button type="button" disabled={saving || !valid || draft === undefined} onClick={save}
        className="rounded-lg bg-indigo-600 px-4 py-2 font-bold text-white disabled:opacity-40">ذخیره سقف</button>
      <span role="status" className="text-xs">{notice}</span>
    </div>
    {exceeds && <p role="alert" className="text-amber-300">برآورد {fa(estimate-remaining)} اعتبار بیشتر از مانده است. اگر هزینهٔ نهایی از سقف عبور کند، ساخت رسانه شروع نمی‌شود.</p>}
  </section>;
}
