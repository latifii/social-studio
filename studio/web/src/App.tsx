import React, { useEffect, useRef, useState } from 'react';
import {
  ChartNoAxesColumn, ChevronLeft, Clapperboard, Image as ImageIcon, Layers, Menu,
  Moon, Plus, Search, Settings2, Sun, Zap, X, Radio, Sparkles,
} from 'lucide-react';
import {
  AiProviderStatus, BrandListItem, FlowStatus, StudioSseEvent, studioApi, subscribeStudioEvents,
} from './api/client';
import { Dialog } from './components/Dialog';
import { FlowStatusBar } from './components/FlowStatusBar';
import { BrandsPage } from './pages/BrandsPage';
import { CostsReportPage } from './pages/CostsReportPage';
import { LibraryPage, NewEpisode } from './pages/LibraryPage';

const CoverStudioPage = React.lazy(() =>
  import('./pages/CoverStudioPage').then(m => ({ default: m.CoverStudioPage })));
const EpisodeWorkspacePage = React.lazy(() =>
  import('./pages/EpisodeWorkspacePage').then(m => ({ default: m.EpisodeWorkspacePage })));

const navigation = [
  { id: 'episodes', label: 'قسمت‌ها', icon: Clapperboard },
  { id: 'covers', label: 'استودیوی کاور', icon: ImageIcon },
  { id: 'brands', label: 'مدیریت برندها', icon: Layers },
  { id: 'costs', label: 'گزارش مصرف', icon: ChartNoAxesColumn },
];

export const App: React.FC = () => {
  const [route, setRoute] = useState(location.hash);
  const [path, id] = route.slice(1).split('/');
  const tab = navigation.find(n => n.id === path) ?? navigation[0];
  const home = tab.id === 'episodes' && !id;
  const [dark, setDark] = useState(() => localStorage.getItem('studio-theme') === 'dark');
  const [dialog, setDialog] = useState<'settings' | 'menu' | 'create' | null>(null);
  const [brands, setBrands] = useState<BrandListItem[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState('');
  const [brand, setBrand] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const [flowStatus, setFlowStatus] = useState<FlowStatus | null>(null);
  const [aiStatus, setAiStatus] = useState<AiProviderStatus | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<StudioSseEvent | null>(null);

  useEffect(() => {
    const navigate = () => {
      setRoute(location.hash);
      setDialog(null);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && home && !dialog) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [home, dialog]);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('studio-theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    let current = true;
    studioApi.listBrands().then(res => {
      if (current) { setBrands(res.brands); setLoadError(false); }
    }).catch(() => { if (current) setLoadError(true); });
    return () => { current = false; };
  }, [route, sseConnected]);

  useEffect(() => {
    void studioApi.getFlowStatus().then(setFlowStatus).catch(() => undefined);
    void studioApi.getAiStatus().then(setAiStatus).catch(() => undefined);
    return subscribeStudioEvents(ev => {
      setLastEvent(ev);
      if (ev.type === 'flow:updated' && ev.status) setFlowStatus(ev.status as FlowStatus);
      if (ev.type === 'ai:updated' && ev.status) setAiStatus(ev.status as AiProviderStatus);
    }, setSseConnected);
  }, []);

  function showLibrary(slug = '') {
    setQuery('');
    setBrand(slug);
    setDialog(null);
    location.hash = 'episodes';
    window.scrollTo(0, 0);
  }

  const sidebar = (
    <>
      <button className="wordmark" onClick={() => showLibrary()}><img src="/mark.svg" alt="" />ریل استودیو</button>
      <nav aria-label="منوی اصلی">
        {navigation.map(({ id, label, icon: Icon }) => (
          <a key={id} href={'#' + id} aria-current={tab.id === id ? 'page' : undefined}
            onClick={() => { setDialog(null); if (id === 'episodes') showLibrary(); }}>
            <Icon />{label}
          </a>
        ))}
      </nav>
      <div className="brand-links">
        <div>برندهای من
          <a className="icon-btn" href="#brands/new" aria-label="ساخت برند جدید" title="ساخت برند جدید"
            onClick={() => setDialog(null)}><Plus /></a>
        </div>
        {brands.map(b => (
          <button key={b.id} onClick={() => showLibrary(b.slug)} aria-pressed={home && brand === b.slug}>
            <span style={{ background: b.profile.cover.colors.background, color: b.profile.cover.colors.ink }}>
              {b.name.trim()[0]}
            </span>
            <strong>{b.name}</strong>
            <ChevronLeft size={15} />
          </button>
        ))}
      </div>
      <div className="rail-foot">
        <button onClick={() => setDialog('settings')}><Settings2 />تنظیمات استودیو</button>
        <div className="connection"><i className={sseConnected ? 'live' : ''} />
          {sseConnected ? 'اتصال زنده برقرار است' : 'در حال اتصال به سرور…'}
        </div>
      </div>
    </>
  );

  const close = () => setDialog(null);
  const [createBrand, setCreateBrand] = useState('');
  const create = (slug: string) => { setCreateBrand(slug); setDialog('create'); };
  const themeLabel = dark ? 'حالت روشن' : 'حالت تیره';
  return (
    <div className="studio">
      <aside className="rail">{sidebar}</aside>
      <div className="stage">
        <header className="topbar">
          <button className="icon-btn mobile-nav" aria-label="باز کردن منو" onClick={() => setDialog('menu')}><Menu /></button>
          {home ? (
            <div className="search-field">
              <Search size={19} />
              <input ref={search} type="text" aria-label="جستجو در قسمت‌ها" placeholder="جستجو در قسمت‌ها…"
                value={query} onChange={e => setQuery(e.target.value)} />
              {query ? <button className="icon-btn" aria-label="پاک کردن جستجو" onClick={() => setQuery('')}><X /></button>
                : <kbd dir="ltr">Ctrl K</kbd>}
            </div>
          ) : (
            <div className="crumbs">
              <a href="#episodes">قسمت‌ها</a><ChevronLeft size={16} />
              <h1>{tab.id === 'episodes' ? 'فضای ساخت' : tab.label}</h1>
            </div>
          )}
          <div className="tools">
            <button className="engine" onClick={() => setDialog('settings')} title="تنظیمات هوش مصنوعی">
              <Sparkles size={17} />{aiStatus ? aiStatus.mode === 'agy' ? 'AGY' : 'Gemini API' : 'هوش مصنوعی'}
            </button>
            <button className="flow" aria-label="وضعیت و تنظیمات Flow" onClick={() => setDialog('settings')}>
              {flowStatus?.mediaQueuePaused ? <Radio color="var(--danger)" /> : <Zap />}
              {flowStatus?.mediaQueuePaused ? 'صف متوقف' : flowStatus?.creditsRemaining != null
                ? flowStatus.creditsRemaining.toLocaleString('fa-IR') + ' کردیت' : 'Flow'}
            </button>
            <button className="icon-btn theme" title={themeLabel} aria-label={themeLabel} onClick={() => setDark(!dark)}>
              {dark ? <Sun /> : <Moon />}
            </button>
          </div>
        </header>
        <main className="workspace">
          {loadError && <p className="alert" role="alert">فهرست برندها دریافت نشد. اتصال به سرور را بررسی کنید. <button onClick={() => location.reload()}>تلاش مجدد</button></p>}
          {home && <LibraryPage brands={brands} query={query} brand={brand} setBrand={setBrand}
            onClear={() => showLibrary()} onCreate={() => create(brand)} lastEvent={lastEvent} />}
          <React.Suspense fallback={<p role="status">در حال بارگذاری…</p>}>
            {tab.id === 'episodes' && id && <EpisodeWorkspacePage key={id} episodeId={id}
              lastEvent={lastEvent} flowStatus={flowStatus} aiStatus={aiStatus} onCreate={create}
              onOpenCoverStudio={epId => { location.hash = 'covers/' + epId; }} />}
            {tab.id === 'brands' && <BrandsPage key={id} startNew={id === 'new'} onBrandsChange={setBrands} />}
            {tab.id === 'covers' && <CoverStudioPage key={id} initialEpisodeId={id} />}
            {tab.id === 'costs' && <CostsReportPage />}
          </React.Suspense>
        </main>
      </div>
      {dialog === 'menu' && <Dialog variant="drawer" title="منو" onClose={close}><div className="rail">{sidebar}</div></Dialog>}
      {dialog === 'settings' && <Dialog variant="settings" title="تنظیمات استودیو" onClose={close}>
        <FlowStatusBar flowStatus={flowStatus} aiStatus={aiStatus} sseConnected={sseConnected}
          onUpdated={setFlowStatus} onAiUpdated={setAiStatus} />
      </Dialog>}
      {dialog === 'create' && <NewEpisode brands={brands} brand={createBrand} onClose={close} />}
    </div>
  );
};
