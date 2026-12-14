import React, { useEffect, useState } from 'react';
import { BarChart3, Coins, RefreshCw } from 'lucide-react';
import { BrandListItem, CostReportResponse, studioApi } from '../api/client';

export const CostsReportPage: React.FC = () => {
  const [brands, setBrands] = useState<BrandListItem[]>([]);
  const [brandSlug, setBrandSlug] = useState('');
  const [days, setDays] = useState('30');
  const [report, setReport] = useState<CostReportResponse | null>(null);
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const [bRes, rRes] = await Promise.all([
        studioApi.listBrands(),
        studioApi.getCostReport({
          brandSlug: brandSlug || undefined,
          days: days ? Number(days) : undefined,
        }),
      ]);
      setBrands(bRes.brands);
      setReport(rRes);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [brandSlug, days]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-white">
            <BarChart3 className="h-5 w-5 text-indigo-400" />
            گزارش شفاف مصرف (بدون محدودیت اجباری)
          </h2>
          <p className="text-xs text-slate-400">
            آمار مصرف Flow و کاراکترهای TTS به تفکیک برند و اکانت (صرفاً جهت گزارش‌گیری)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={brandSlug}
            onChange={(e) => setBrandSlug(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
          >
            <option value="">همه برندها</option>
            {brands.map((b) => (
              <option key={b.id} value={b.slug}>
                {b.name} ({b.handle})
              </option>
            ))}
          </select>
          <select
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
          >
            <option value="7">۷ روز اخیر</option>
            <option value="30">۳۰ روز اخیر</option>
            <option value="">کل تاریخچه</option>
          </select>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            بروزرسانی
          </button>
        </div>
      </div>

      {report && (
        <>
          {/* Totals */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-xs text-slate-400">کل کردیت ثبت‌شده Flow</div>
              <div className="mt-1 text-2xl font-black text-amber-300">
                {report.totals.flowCredits.toLocaleString('fa-IR')}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-xs text-slate-400">کاراکترهای تولید صدا (TTS)</div>
              <div className="mt-1 text-2xl font-black text-indigo-300">
                {report.totals.ttsChars.toLocaleString('fa-IR')}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
              <div className="text-xs text-slate-400">تعداد کل رکوردهای مصرف</div>
              <div className="mt-1 text-2xl font-black text-emerald-300">
                {report.totals.entries.toLocaleString('fa-IR')}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* By Brand */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <h3 className="mb-3 text-sm font-bold text-white">تفکیک مصرف به ازای هر برند</h3>
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2">برند</th>
                    <th className="py-2">کردیت Flow</th>
                    <th className="py-2">کاراکتر TTS</th>
                    <th className="py-2">تعداد تراکنش</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byBrand.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        هنوز مصرفی ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    report.byBrand.map((b) => (
                      <tr key={b.brandSlug} className="border-t border-slate-800/60">
                        <td className="py-2 font-semibold text-white">{b.brandName}</td>
                        <td className="py-2 text-amber-300">{b.flowCredits.toLocaleString('fa-IR')}</td>
                        <td className="py-2 text-indigo-300">{b.ttsChars.toLocaleString('fa-IR')}</td>
                        <td className="py-2 text-slate-400">{b.entries.toLocaleString('fa-IR')}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* By Flow Account */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <h3 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-white">
                <Coins className="h-4 w-4 text-amber-400" />
                تفکیک مصرف اکانت‌های Flow Pro
              </h3>
              <table className="w-full text-right text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2">اکانت</th>
                    <th className="py-2">سرویس</th>
                    <th className="py-2">کردیت ثبت‌شده</th>
                    <th className="py-2">تعداد شات</th>
                  </tr>
                </thead>
                <tbody>
                  {report.byAccount.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-slate-500">
                        هنوز مصرف Flow ثبت نشده است.
                      </td>
                    </tr>
                  ) : (
                    report.byAccount.map((a) => (
                      <tr key={`${a.provider}-${a.accountLabel}`} className="border-t border-slate-800/60">
                        <td className="py-2 font-mono text-white" dir="ltr">
                          {a.accountLabel}
                        </td>
                        <td className="py-2 text-slate-400">{a.provider}</td>
                        <td className="py-2 font-bold text-amber-300">
                          {a.flowCredits.toLocaleString('fa-IR')}
                        </td>
                        <td className="py-2 text-slate-400">{a.entries.toLocaleString('fa-IR')}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
