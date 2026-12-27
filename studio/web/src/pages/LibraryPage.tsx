import React, { useEffect, useState } from 'react';
import { ArrowDownWideNarrow, ChevronDown, Clapperboard, Ellipsis, Film, Image, LayoutGrid,
  List, PencilLine, Play, Plus, SearchX, SlidersHorizontal, Trash2 } from 'lucide-react';
import { BrandListItem, LibraryEpisode, studioApi, StudioSseEvent } from '../api/client';
import { Dialog } from '../components/Dialog';

const fa = (n: number) => n.toLocaleString('fa-IR');
const date = new Intl.DateTimeFormat('fa-IR', { day: 'numeric', month: 'long', year: 'numeric' });
const statusLabels = {
  draft: 'پیش‌نویس', editing: 'در حال ساخت', ready: 'ویدیو آماده', published: 'منتشر شده',
  review: 'در انتظار بازبینی', error: 'نیاز به بررسی',
};

function status(ep: LibraryEpisode) {
  if (ep.publishedAt) return 'published';
  if (ep.stage === 'failed' || ep.stage === 'paused_for_flow') return 'error';
  if (ep.stage === 'storyboard') return 'review';
  if (ep.active) return 'editing';
  if (ep.videoUrl) return 'ready';
  return ep.hasScript ? 'editing' : 'draft';
}

function duration(ms: number) {
  const s = Math.round(ms / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

export function NewEpisode({ brands, brand, onClose }: {
  brands: BrandListItem[]; brand: string; onClose: () => void;
}) {
  const [slug, setSlug] = useState(brand || brands[0]?.slug || '');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !slug || busy) return;
    setBusy(true);
    try {
      const res = await studioApi.createEpisode({ brandSlug: slug, title: title.trim() });
      location.hash = 'episodes/' + res.episode.id;
      onClose();
    } catch (err) {
      setError(String(err));
      setBusy(false);
    }
  }
  return <Dialog title="ساخت قسمت جدید" onClose={() => { if (!busy) onClose(); }}>
    {brands.length ? <form onSubmit={submit} className="episode-form">
      <label>برند<select value={slug} onChange={e => setSlug(e.target.value)}>
        {brands.map(b => <option key={b.id} value={b.slug}>{b.name} ({b.handle})</option>)}
      </select></label>
      <label>عنوان قسمت<input data-focus required value={title} onChange={e => setTitle(e.target.value)}
        placeholder="مثلاً چرا اولین برداشت مهم است؟" /></label>
      {error && <p className="alert" role="alert">{error}</p>}
      <button className="primary" disabled={busy || !title.trim() || !slug}>
        <Plus />{busy ? 'در حال ساخت…' : 'ساخت قسمت'}
      </button>
    </form> : <div className="episode-form">
      <p>برای ساخت اولین قسمت، یک برند تعریف کنید.</p>
      <a className="primary" href="#brands/new" onClick={onClose}>ساخت برند جدید</a>
    </div>}
  </Dialog>;
}

function Poster({ ep }: { ep: LibraryEpisode }) {
  const [missing, setMissing] = useState(false);
  return ep.coverUrl && !missing
    ? <img src={ep.coverUrl} loading="lazy" alt="" onError={() => setMissing(true)} />
    : <span className="no-cover"><Film size={42} />بدون کاور</span>;
}

export function LibraryPage({ brands, brand, setBrand, query, onCreate, onClear, lastEvent }: {
  brands: BrandListItem[]; brand: string; setBrand: (slug: string) => void; query: string;
  onCreate: () => void; onClear: () => void; lastEvent: StudioSseEvent | null;
}) {
  const [episodes, setEpisodes] = useState<LibraryEpisode[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState('');
  const [order, setOrder] = useState('new');
  const [list, setList] = useState(() => localStorage.getItem('studio-view') === 'list');
  const [actions, setActions] = useState<LibraryEpisode | null>(null);
  const [preview, setPreview] = useState<LibraryEpisode | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<LibraryEpisode | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let current = true;
    studioApi.library().then(res => {
      if (current) { setEpisodes(res.episodes); setFailed(false); }
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [revision]);

  useEffect(() => {
    if (lastEvent?.type !== 'episode:updated' && lastEvent?.type !== 'job:updated') return;
    const timer = setTimeout(() => setRevision(n => n + 1), 600);
    return () => clearTimeout(timer);
  }, [lastEvent]);

  const setView = (value: boolean) => {
    setList(value);
    localStorage.setItem('studio-view', value ? 'list' : 'grid');
  };
  const names = new Map(brands.map(b => [b.slug, b.name]));
  const normalize = (s: string) => s.toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\s\u200c]/g, '');
  const visible = (episodes ?? []).filter(ep =>
    (!brand || brand === ep.brandSlug) && (!filter || status(ep) === filter) &&
    normalize([ep.title, ep.brandSlug, names.get(ep.brandSlug), fa(ep.episodeNumber)].join(' ')).includes(normalize(query))
  ).sort((a, b) => order === 'title' ? a.title.localeCompare(b.title, 'fa')
    : (order === 'new' ? -1 : 1) * a.updatedAt.localeCompare(b.updatedAt));
  const play = (ep: LibraryEpisode) => { setActions(null); setPreview(ep); };
  const openDelete = (ep: LibraryEpisode) => {
    setActions(null);
    setDeleteError('');
    setConfirmDelete(ep);
  };
  async function handleConfirmDelete() {
    if (!confirmDelete || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await studioApi.deleteEpisode(confirmDelete.id);
      setEpisodes(prev => prev ? prev.filter(e => e.id !== confirmDelete.id) : prev);
      setConfirmDelete(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(false);
    }
  }
  return <>
    <section className="hero">
      <h1>استودیوی ساخت ریلز</h1>
      <p>از نوشتن سناریو تا طراحی کاور و ساخت ویدیو</p>
      <button className="primary" onClick={onCreate}><Plus />ساخت قسمت جدید</button>
    </section>
    <div className="library-bar">
      <h2>قسمت‌های من <span>{fa(visible.length)}</span></h2>
      <div className="filters">
        <label className="select-box">
          <select aria-label="فیلتر برند" value={brand} onChange={e => setBrand(e.target.value)}>
            <option value="">همه برندها</option>
            {brands.map(b => <option key={b.id} value={b.slug}>{b.name}</option>)}
          </select><ChevronDown />
        </label>
        <label className="select-box">
          <SlidersHorizontal /><select aria-label="فیلتر وضعیت" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">وضعیت</option>
            {Object.entries(statusLabels).map(([v, s]) => <option key={v} value={v}>{s}</option>)}
          </select><ChevronDown />
        </label>
        <label className="select-box">
          <ArrowDownWideNarrow /><select aria-label="مرتب‌سازی" value={order} onChange={e => setOrder(e.target.value)}>
            <option value="new">جدیدترین</option><option value="old">قدیمی‌ترین</option><option value="title">عنوان</option>
          </select><ChevronDown />
        </label>
      </div>
      <div className="view-switch">
        <button aria-pressed={!list} aria-label="نمای شبکه‌ای" onClick={() => setView(false)}><LayoutGrid /></button>
        <button aria-pressed={list} aria-label="نمای فهرستی" onClick={() => setView(true)}><List /></button>
      </div>
    </div>
    {failed && <div className="alert" role="alert">دریافت قسمت‌ها ممکن نشد. <button onClick={() => setRevision(n => n + 1)}>تلاش مجدد</button></div>}
    {!episodes && !failed && <p role="status">در حال دریافت قسمت‌ها…</p>}
    {episodes && !failed && !visible.length && <div className="empty">
      {episodes.length ? <><SearchX /><p>قسمتی با این مشخصات پیدا نشد.</p>
        <button onClick={() => { setFilter(''); onClear(); }}>پاک کردن جستجو و فیلترها</button></>
        : <><Clapperboard /><p>هنوز قسمتی نساخته‌اید.</p><button onClick={onCreate}>ساخت اولین قسمت</button></>}
    </div>}
    <section className={'library' + (list ? ' as-list' : '')} aria-label="قسمت‌ها">
      {visible.map(ep => (
        <article className="episode" key={ep.id}>
          <div className="poster"><Poster key={ep.coverUrl} ep={ep} /></div>
          <div className={'ep-status ' + status(ep)}>{statusLabels[status(ep)]}</div>
          {ep.videoUrl && <button className="play-ep" aria-label={'پخش ' + ep.title} onClick={() => play(ep)}>
            <Play size={13} fill="currentColor" />{ep.durationMs ? <span>{duration(ep.durationMs)}</span> : null}
          </button>}
          <div className="ep-info">
            <h3><a href={'#episodes/' + ep.id} title={ep.title}>{ep.title}</a></h3>
            <div className="ep-meta"><span>{names.get(ep.brandSlug)}</span>
              <time dateTime={ep.updatedAt}>{date.format(new Date(ep.updatedAt))}</time>
            </div>
          </div>
          <button className="icon-btn more" aria-label={'گزینه‌های ' + ep.title} onClick={() => setActions(ep)}><Ellipsis /></button>
        </article>
      ))}
    </section>
    {actions && <Dialog title={actions.title} onClose={() => setActions(null)}>
      <div className="episode-actions">
        <a href={'#episodes/' + actions.id}><PencilLine />ویرایش قسمت {fa(actions.episodeNumber)}</a>
        <a href={'#covers/' + actions.id}><Image />طراحی کاور</a>
        {actions.videoUrl && <button onClick={() => play(actions)}><Play />پخش ویدیو</button>}
        <button className="danger" onClick={() => openDelete(actions)}><Trash2 />حذف قسمت</button>
      </div>
    </Dialog>}
    {confirmDelete && <Dialog title="حذف قسمت" onClose={() => { if (!deleting) setConfirmDelete(null); }}>
      <div className="confirm-delete">
        <p>آیا از حذف قسمت <strong>«{confirmDelete.title}»</strong> مطمئن هستید؟</p>
        <p className="confirm-note">سناریو، فایل‌های صوتی، ویدیو، کاور و تمام فایل‌های این قسمت برای همیشه حذف می‌شوند.</p>
        {deleteError && <p className="alert" role="alert">{deleteError}</p>}
        <div className="confirm-actions">
          <button type="button" className="ghost-btn" disabled={deleting} onClick={() => setConfirmDelete(null)}>انصراف</button>
          <button type="button" className="danger-btn" disabled={deleting} onClick={() => void handleConfirmDelete()}>
            <Trash2 />{deleting ? 'در حال حذف…' : 'حذف قسمت'}
          </button>
        </div>
      </div>
    </Dialog>}
    {preview?.videoUrl && <Dialog variant="cinema" title={preview.title} onClose={() => setPreview(null)}>
      <video dir="ltr" src={preview.videoUrl} controls autoPlay playsInline />
    </Dialog>}
  </>;
}
