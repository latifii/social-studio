import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { WizardStep3Voice } from './WizardStep3Voice';

type Props = React.ComponentProps<typeof WizardStep3Voice>;
let Voice: typeof WizardStep3Voice;
beforeAll(async () => {
  vi.stubGlobal('window', {});
  Voice = (await import('./WizardStep3Voice')).WizardStep3Voice;
});
afterAll(() => vi.unstubAllGlobals());

function render(status: string) {
  const props = {
    script: { segments: [{ id: 's1', text: 'تست' }] }, audioConfig: { source: 'tts' },
    brandDefaultTempo: 1, brandDefaultVoice: 'Kore', scriptApproved: true,
    busyTts: status === 'running', voiceJob: {
      status, createdAt: new Date(Date.now() - 65000).toISOString(),
      error: "Unexpected token '<', DOCTYPE",
    },
  } as Props;
  return renderToStaticMarkup(React.createElement(Voice, props));
}

it('locks the generate button and offers cancellation for a slow job', () => {
  const html = render('running');
  expect(html).toMatch(/<button[^>]+disabled[^>]*>[^]*?در حال ساخت صدا/);
  expect(html).toContain('لغو درخواست');
  expect(html).toContain('ساخت طولانی شده');
});

it('explains a previously stored HTML error and offers a retry', () => {
  const html = render('failed');
  expect(html).toContain('صفحهٔ وب');
  expect(html).not.toContain('DOCTYPE');
  expect(html).toContain('تلاش دوباره');
});
