import fs from 'node:fs';
import path from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const mediaDir = process.argv[2];
const stateFile = process.argv[3];

function readState() {
  if (!stateFile || !fs.existsSync(stateFile)) {
    return { creditsRemaining: 900, failPromptSubstring: null, calls: [] };
  }
  return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
}

function writeState(state) {
  if (!stateFile) return;
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2), 'utf8');
}

const server = new Server(
  { name: 'mock-phase4-flow-mcp', version: '1.0.0' },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    { name: 'flow_status', description: 'status', inputSchema: { type: 'object', properties: {} } },
    { name: 'flow_generate', description: 'gen', inputSchema: { type: 'object', properties: {} } },
    { name: 'flow_wait', description: 'wait', inputSchema: { type: 'object', properties: {} } },
    { name: 'flow_download', description: 'download', inputSchema: { type: 'object', properties: {} } },
  ],
}));

let seq = 0;
const jobsById = new Map();

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const state = readState();

  if (req.params.name === 'flow_status') {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            flow: {
              signedIn: true,
              inProject: true,
              credits_remaining: state.creditsRemaining ?? 900,
              hint: 'Mock Flow connected',
            },
            output_root: mediaDir,
          }),
        },
      ],
    };
  }

  if (req.params.name === 'flow_generate') {
    const args = req.params.arguments || {};
    const scene = (args.scenes || [])[0] || {};
    const prompt = String(scene.prompt || '');
    state.calls = state.calls || [];
    state.calls.push({ type: scene.type || 'video', prompt, max_credits: scene.max_credits });
    writeState(state);

    if (state.failPromptSubstring && prompt.includes(state.failPromptSubstring)) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              error: 'Insufficient credits (0 credits left) — switch Google account in Chrome',
            }),
          },
        ],
      };
    }

    seq += 1;
    const jobId = `mock-flow-${seq}`;
    const ext = scene.type === 'image' ? 'png' : 'mp4';
    const srcFile = path.join(mediaDir, scene.type === 'image' ? 'sample.png' : 'sample.mp4');
    const outFile = path.join(mediaDir, `out-${seq}.${ext}`);
    fs.copyFileSync(srcFile, outFile);

    const credits = scene.type === 'image' ? 0 : 15;
    jobsById.set(jobId, {
      id: jobId,
      status: 'done',
      credits,
      files: [outFile],
    });

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            output_dir: mediaDir,
            jobs: [{ id: jobId, status: 'queued', credits, files: [] }],
          }),
        },
      ],
    };
  }

  if (req.params.name === 'flow_wait') {
    const args = req.params.arguments || {};
    const ids = args.job_ids || [];
    const jobs = ids.map((id) => jobsById.get(id)).filter(Boolean);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            finished: true,
            jobs,
          }),
        },
      ],
    };
  }

  if (req.params.name === 'flow_download') {
    const args = req.params.arguments || {};
    const first = (args.assets || [])[0];
    const job = jobsById.get(first);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            dir: mediaDir,
            files: job ? job.files : [],
          }),
        },
      ],
    };
  }

  throw new Error(`Unknown tool ${req.params.name}`);
});

const transport = new StdioServerTransport();
await server.connect(transport);
