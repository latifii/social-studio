import React, { useEffect, useState } from 'react';
import { BarChart3, Clapperboard, Image as ImageIcon, Layers } from 'lucide-react';
import {
  AiProviderStatus,
  FlowStatus,
  StudioSseEvent,
  studioApi,
  subscribeStudioEvents,
} from './api/client';
import { FlowStatusBar } from './components/FlowStatusBar';
import { BrandsPage } from './pages/BrandsPage';
import { CostsReportPage } from './pages/CostsReportPage';
import { CoverStudioPage } from './pages/CoverStudioPage';
import { EpisodeWorkspacePage } from './pages/EpisodeWorkspacePage';

type TabId = 'brands' | 'episodes' | 'covers' | 'costs';

export const App: React.FC = () => {
  const [tab, setTab] = useState<TabId>('episodes');
  const [coverEpisodeId, setCoverEpisodeId] = useState<string | null>(null);
  const [flowStatus, setFlowStatus] = useState<FlowStatus | null>(null);
  const [aiStatus, setAiStatus] = useState<AiProviderStatus | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<StudioSseEvent | null>(null);

  useEffect(() => {
    void studioApi.getFlowStatus().then(setFlowStatus).catch(() => undefined);
    void studioApi.getAiStatus().then(setAiStatus).catch(() => undefined);

    const unsub = subscribeStudioEvents((ev) => {
      setLastEvent(ev);
      if (ev.type === 'flow:updated' && ev.status) {
        setFlowStatus(ev.status as FlowStatus);
      }
      if (ev.type === 'ai:updated' && ev.status) {
        setAiStatus(ev.status as AiProviderStatus);
      }
    }, setSseConnected);

    return unsub;
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100" dir="rtl">
      <FlowStatusBar
        flowStatus={flowStatus}
        aiStatus={aiStatus}
        sseConnected={sseConnected}
        onUpdated={setFlowStatus}
        onAiUpdated={setAiStatus}
      />

      <header className="border-b border-slate-800 bg-slate-950/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5">
          <div>
            <h1 className="text-xl font-black text-white">
              استودیوی مولتی‌برند تولید ریلز
            </h1>
            <p className="text-xs text-slate-400">
              مدیریت برندها، تایید سناریو، کاور زنده و رندر آفلاین Remotion
            </p>
          </div>

          <nav className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('brands')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                tab === 'brands'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Layers className="h-4 w-4" />
              برندها
            </button>
            <button
              type="button"
              onClick={() => setTab('episodes')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                tab === 'episodes'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Clapperboard className="h-4 w-4" />
              فضای کار قسمت
            </button>
            <button
              type="button"
              onClick={() => setTab('covers')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                tab === 'covers'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <ImageIcon className="h-4 w-4" />
              استودیوی کاور
            </button>
            <button
              type="button"
              onClick={() => setTab('costs')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                tab === 'costs'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <BarChart3 className="h-4 w-4" />
              گزارش مصرف
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        {tab === 'brands' && <BrandsPage />}
        {tab === 'episodes' && (
          <EpisodeWorkspacePage
            lastEvent={lastEvent}
            flowStatus={flowStatus}
            aiStatus={aiStatus}
            onOpenCoverStudio={(epId) => {
              setCoverEpisodeId(epId);
              setTab('covers');
            }}
          />
        )}
        {tab === 'covers' && <CoverStudioPage initialEpisodeId={coverEpisodeId} />}
        {tab === 'costs' && <CostsReportPage />}
      </main>
    </div>
  );
};
