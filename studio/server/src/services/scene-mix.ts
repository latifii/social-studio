import { validateScriptAgainstVisualMix, type Script, type VisualMix } from '@studio/schema';

// Keep existing segment boundaries wherever possible. Split only when a new
// scene would otherwise have no narration, preferring longer passages.
export function planNarration(script: Script, mix: VisualMix) {
  const count = mix.videoCount + mix.imageCount + mix.motionCount;
  const segments = [...script.segments];
  const ids = new Set(segments.map(s => s.id));
  let serial = 1;
  while (segments.length < count) {
    const words = segments.map(s => [...s.text.matchAll(/\S+/g)]);
    const longest = words.reduce((best, row, i) => row.length > words[best].length ? i : best, 0);
    const row = words[longest];
    if (row.length < 2) throw new Error('تعداد سکانس‌ها از تعداد کلمات نریشن بیشتر است.');
    const original = segments[longest];
    const cut = row[Math.ceil(row.length / 2)].index!;
    while (ids.has('split-' + serial)) serial++;
    const id = 'split-' + serial++;
    ids.add(id);
    segments.splice(longest, 1,
      { ...original, text: original.text.slice(0, cut).trimEnd() },
      { ...original, id, text: original.text.slice(cut) });
  }
  const groups = Array.from({ length: count }, (_, i) =>
    segments.slice(Math.round(i * segments.length / count), Math.round((i + 1) * segments.length / count)));
  return { segments, groups };
}

export function applyScenePlan(script: Script, mix: VisualMix, plan: ReturnType<typeof planNarration>, proposal: Script) {
  if (!validateScriptAgainstVisualMix(proposal, mix).valid ||
      new Set(proposal.scenes.map(s => s.id)).size !== plan.groups.length) {
    throw new Error('ترکیب سکانس‌های پیشنهادی معتبر نیست. دوباره تلاش کنید.');
  }
  return {
    ...script,
    segments: plan.segments,
    scenes: proposal.scenes.map((scene, i) => ({
      ...scene, segmentIds: plan.groups[i].map(segment => segment.id),
    })),
  };
}
