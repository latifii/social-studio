import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { startStudioServer } from '../../../server/src/index.js';
import { StudioHttpClient } from '../http-client.js';
import { createStudioMcpServer } from '../server.js';

function parseMcpText(res: { content?: Array<{ type?: string; text?: string }> }) {
  const txt = res.content?.find((c) => c.type === 'text')?.text ?? '{}';
  return JSON.parse(txt);
}

describe('@studio/mcp', () => {
  it('connects via HTTP proxy, omits approve tool, and executes full episode + media bridge flow', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-mcp-test-'));
    const repoRoot = path.resolve(import.meta.dirname, '../../../..');
    const started = await startStudioServer({
      port: 0,
      paths: {
        repoRoot,
        dataDir: tmpDir,
        dbPath: path.join(tmpDir, 'studio.db'),
      },
    });

    const seed = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'brands-seed', 'bugezehn.json'), 'utf8')
    );
    await started.runtime.ctx.brandsRepo.seedOrUpdateBrand(seed);

    const mcpServer = createStudioMcpServer(new StudioHttpClient(tmpDir));
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const mcpClient = new Client({ name: 'test-agent', version: '1.0.0' }, { capabilities: {} });

    await mcpServer.connect(serverTransport);
    await mcpClient.connect(clientTransport);

    try {
      // 1. Verify tools & ensure no approve tool exists
      const toolsRes = await mcpClient.listTools();
      const toolNames = toolsRes.tools.map((t) => t.name);
      expect(toolNames).toContain('list_brands');
      expect(toolNames).toContain('save_script');
      expect(toolNames).toContain('request_media');
      expect(toolNames).toContain('register_media');
      expect(toolNames.some((t) => t.includes('approve'))).toBe(false);

      // 2. list_brands & get_brand_context
      const brands = parseMcpText(
        (await mcpClient.callTool({ name: 'list_brands', arguments: {} })) as never
      ) as { brands: Array<{ slug: string }> };
      expect(brands.brands.map((b) => b.slug)).toContain('bugezehn');

      const ctx = parseMcpText(
        (await mcpClient.callTool({
          name: 'get_brand_context',
          arguments: { slug: 'bugezehn' },
        })) as never
      ) as { brand: { slug: string } };
      expect(ctx.brand.slug).toBe('bugezehn');

      // 3. create_episode + save_script
      const created = parseMcpText(
        (await mcpClient.callTool({
          name: 'create_episode',
          arguments: { slug: 'bugezehn', title: 'تست ام‌سی‌پی', episodeSlug: '02-mcp-test' },
        })) as never
      ) as { episode: { id: string } };
      const epId = created.episode.id;

      await mcpClient.callTool({
        name: 'save_script',
        arguments: {
          id: epId,
          script: {
            title: 'تست ام‌سی‌پی',
            hook: 'چرا؟',
            segments: [{ id: 's01', text: 'چرا مغز فریب می‌خورد؟' }],
            scenes: [{ id: 'sc01', segmentIds: ['s01'], kind: 'clip', shotKey: 'shot-01' }],
            cta: 'بفرست',
            caption: 'کپشن',
            hashtags: ['#باگ_ذهن'],
          },
        },
      });

      // 4. request_media blocked before human approval
      const blocked = await mcpClient.callTool({
        name: 'request_media',
        arguments: {
          id: epId,
          shots: [{ shotKey: 'shot-01', type: 'video', prompt: 'Clay diorama', durationSec: 5 }],
        },
      });
      expect(blocked.isError).toBe(true);

      // 5. Human approves via Web/HTTP API
      const appRes = await fetch(`${started.baseUrl}/api/episodes/${epId}/approve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${started.session.token}` },
      });
      expect(appRes.status).toBe(200);

      // 6. request_media succeeds -> register_media -> get_job_status
      const reqMedia = parseMcpText(
        (await mcpClient.callTool({
          name: 'request_media',
          arguments: {
            id: epId,
            shots: [{ shotKey: 'shot-01', type: 'video', prompt: 'Clay diorama', durationSec: 5 }],
          },
        })) as never
      ) as { createdJobs: Array<{ job: { id: string } }> };
      const jobId = reqMedia.createdJobs[0].job.id;

      const inboxDir = path.join(tmpDir, 'inbox');
      fs.mkdirSync(inboxDir, { recursive: true });
      const clipPath = path.join(inboxDir, 'shot-01.mp4');
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i',
        'color=s=64x64:d=0.2', '-c:v', 'libx264', clipPath]);

      const reg = parseMcpText(
        (await mcpClient.callTool({
          name: 'register_media',
          arguments: { jobId, filePath: clipPath, creditsSpent: 15 },
        })) as never
      ) as { job: { status: string } };
      expect(reg.job.status).toBe('done');

      const status = parseMcpText(
        (await mcpClient.callTool({
          name: 'get_job_status',
          arguments: { jobId },
        })) as never
      ) as { job: { status: string } };
      expect(status.job.status).toBe('done');
    } finally {
      await mcpClient.close();
      await mcpServer.close();
      await started.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
