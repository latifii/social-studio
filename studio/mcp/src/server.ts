import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { StudioHttpClient } from './http-client.js';

const TOOL_DEFINITIONS = [
  {
    name: 'list_brands',
    description: 'List all configured Instagram brands (slug, name, handle) in the studio.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_brand_context',
    description:
      'Get the active BrandProfile, golden example episode slugs, and previous episode titles/hooks to avoid topic repetition.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'ASCII brand slug (e.g. bugezehn)' },
      },
      required: ['slug'],
    },
  },
  {
    name: 'list_characters',
    description:
      'List recurring characters for a brand (and optionally episode-specific characters when episodeId is provided).',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'ASCII brand slug' },
        episodeId: { type: 'string', description: 'Optional episode UUID to include episode-only characters' },
      },
      required: ['slug'],
    },
  },
  {
    name: 'create_episode',
    description: 'Create a new episode under a brand.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Brand slug' },
        title: { type: 'string', description: 'Persian episode title' },
        episodeSlug: { type: 'string', description: 'Optional ASCII episode slug' },
      },
      required: ['slug', 'title'],
    },
  },
  {
    name: 'get_episode',
    description:
      'Get step-by-step episode status, script, approval flag, caption, shots, and current artifacts.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Episode UUID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'save_script',
    description:
      'Validate and save a Script object for an episode. Automatically resets script_approved=false and marks downstream steps stale.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Episode UUID' },
        script: { type: 'object', description: 'Structured Script JSON matching @studio/schema' },
      },
      required: ['id', 'script'],
    },
  },
  {
    name: 'request_media',
    description:
      'Submit Shot[] list and queue media_gen jobs through MediaProvider Gate. Requires human script_approved=true. Returns resolved prompts and effective max_credits.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Episode UUID' },
        shots: { type: 'array', description: 'Array of Shot objects matching @studio/schema' },
      },
      required: ['id', 'shots'],
    },
  },
  {
    name: 'register_media',
    description:
      '(Path B) Deliver a finished image/video file downloaded by flow-mcp for a queued media_gen job so the server imports it into Storage and records cost_ledger.',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'media_gen Job UUID' },
        filePath: { type: 'string', description: 'Absolute path to downloaded asset file' },
        externalJobId: { type: 'string', description: 'Optional Flow job ID' },
        creditsSpent: { type: 'number', description: 'Optional Flow credits spent for ledger' },
      },
      required: ['jobId', 'filePath'],
    },
  },
  {
    name: 'get_job_status',
    description: 'Get live status and progress percentage of a studio job.',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string', description: 'Job UUID' },
      },
      required: ['jobId'],
    },
  },
  {
    name: 'sync_flow_status',
    description: 'Sync Flow browser connection and remaining credits readout into the Studio UI bar.',
    inputSchema: {
      type: 'object',
      properties: {
        connected: { type: 'boolean' },
        creditsRemaining: { type: ['number', 'null'] },
        message: { type: 'string' },
      },
      required: ['connected'],
    },
  },
] as const;

export function createStudioMcpServer(httpClient: StudioHttpClient): Server {
  const server = new Server(
    { name: 'create-social-studio-mcp', version: '1.0.0' },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [...TOOL_DEFINITIONS],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const name = req.params.name;
    const args = (req.params.arguments ?? {}) as Record<string, unknown>;

    try {
      let result: unknown;

      if (name === 'list_brands') {
        result = await httpClient.request('GET', '/api/brands');
      } else if (name === 'get_brand_context') {
        const { slug } = z.object({ slug: z.string().min(1) }).parse(args);
        result = await httpClient.request('GET', `/api/brands/${encodeURIComponent(slug)}`);
      } else if (name === 'list_characters') {
        const { slug, episodeId } = z
          .object({ slug: z.string().min(1), episodeId: z.string().optional() })
          .parse(args);
        const query = episodeId ? `?episodeId=${encodeURIComponent(episodeId)}` : '';
        result = await httpClient.request(
          'GET',
          `/api/brands/${encodeURIComponent(slug)}/characters${query}`
        );
      } else if (name === 'create_episode') {
        const parsed = z
          .object({
            slug: z.string().min(1),
            title: z.string().min(1),
            episodeSlug: z.string().optional(),
          })
          .parse(args);
        result = await httpClient.request('POST', '/api/episodes', {
          brandSlug: parsed.slug,
          title: parsed.title,
          slug: parsed.episodeSlug,
        });
      } else if (name === 'get_episode') {
        const { id } = z.object({ id: z.string().min(1) }).parse(args);
        result = await httpClient.request('GET', `/api/episodes/${encodeURIComponent(id)}`);
      } else if (name === 'save_script') {
        const parsed = z.object({ id: z.string().min(1), script: z.unknown() }).parse(args);
        result = await httpClient.request(
          'PUT',
          `/api/episodes/${encodeURIComponent(parsed.id)}/script`,
          parsed.script
        );
      } else if (name === 'request_media') {
        const parsed = z.object({ id: z.string().min(1), shots: z.unknown() }).parse(args);
        result = await httpClient.request(
          'POST',
          `/api/episodes/${encodeURIComponent(parsed.id)}/media/request`,
          { shots: parsed.shots }
        );
      } else if (name === 'register_media') {
        const parsed = z
          .object({
            jobId: z.string().min(1),
            filePath: z.string().min(1),
            externalJobId: z.string().optional(),
            creditsSpent: z.number().nonnegative().optional(),
          })
          .parse(args);
        result = await httpClient.request(
          'POST',
          `/api/jobs/${encodeURIComponent(parsed.jobId)}/register-media`,
          {
            filePath: parsed.filePath,
            externalJobId: parsed.externalJobId,
            creditsSpent: parsed.creditsSpent,
          }
        );
      } else if (name === 'get_job_status') {
        const { jobId } = z.object({ jobId: z.string().min(1) }).parse(args);
        result = await httpClient.request('GET', `/api/jobs/${encodeURIComponent(jobId)}`);
      } else if (name === 'sync_flow_status') {
        const parsed = z
          .object({
            connected: z.boolean(),
            creditsRemaining: z.number().nullable().optional(),
            message: z.string().optional(),
          })
          .parse(args);
        result = await httpClient.request('POST', '/api/flow/status-sync', parsed);
      } else {
        return {
          isError: true,
          content: [{ type: 'text', text: `Unknown tool: ${name}` }],
        };
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        isError: true,
        content: [{ type: 'text', text: msg }],
      };
    }
  });

  return server;
}
