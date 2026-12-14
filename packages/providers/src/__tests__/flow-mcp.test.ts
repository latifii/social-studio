import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { ShotSchema } from '@studio/schema';
import { FlowAuthOrCreditError, FlowMcpClientMediaProvider } from '../flow-mcp.js';

describe('FlowMcpClientMediaProvider (Path A direct MCP spike)', () => {
  it('calls flow_status and flow_generate with exact max_credits and on_screen_text=false', async () => {
    const serverScript = path.resolve(import.meta.dirname, 'mock-flow-server.mjs');
    const provider = new FlowMcpClientMediaProvider({
      command: process.execPath,
      args: [serverScript],
    });

    try {
      const status = await provider.getStatus();
      expect(status.connected).toBe(true);
      expect(status.creditsRemaining).toBe(840);

      const shot = ShotSchema.parse({
        shotKey: 'shot-01',
        type: 'video',
        prompt: 'Clay character holding glowing cube',
        durationSec: 5,
      });

      const unlimited = await provider.generateShot({
        project: 'bugezehn-ep02',
        shot,
        resolvedPrompt: 'Clay character holding glowing cube, stop-motion',
        maxCredits: 1_000_000,
      });
      expect(unlimited.externalJobId).toBe('flow-job-1000000-text-false');

      const capped = await provider.generateShot({
        project: 'bugezehn-ep02',
        shot,
        resolvedPrompt: 'Clay character holding glowing cube, stop-motion',
        maxCredits: 45,
      });
      expect(capped.externalJobId).toBe('flow-job-45-text-false');

      // Typed FlowAuthOrCreditError on out-of-credits & auth errors
      await expect(
        provider.generateShot({
          project: 'bugezehn-ep02',
          shot,
          resolvedPrompt: 'TRIGGER_OUT_OF_CREDITS',
          maxCredits: 1_000_000,
        })
      ).rejects.toMatchObject({ name: 'FlowAuthOrCreditError', code: 'out_of_credits' });

      await expect(
        provider.generateShot({
          project: 'bugezehn-ep02',
          shot,
          resolvedPrompt: 'TRIGGER_NOT_SIGNED_IN',
          maxCredits: 1_000_000,
        })
      ).rejects.toBeInstanceOf(FlowAuthOrCreditError);
    } finally {
      await provider.close();
    }
  }, 15000);

  it('parses real flow-mcp status shape', async () => {
    const serverScript = path.resolve(import.meta.dirname, 'mock-flow-server.mjs');
    const provider = new FlowMcpClientMediaProvider({
      command: process.execPath,
      args: [serverScript],
      env: { ...process.env, MOCK_FLOW_STYLE: 'real-shape' },
    });
    try {
      const status = await provider.getStatus();
      expect(status.connected).toBe(true);
      expect(status.creditsRemaining).toBe(510);
      expect(status.outputRoot).toBe('C:\\tmp\\flow-mcp-out');
    } finally {
      await provider.close();
    }
  }, 15000);
});
