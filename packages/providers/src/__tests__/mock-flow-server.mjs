import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const server = new Server(
  { name: 'mock-flow-mcp', version: '1.0.0' },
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

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (req.params.name === 'flow_status') {
    if (process.env.MOCK_FLOW_STYLE === 'real-shape') {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              flow: { signedIn: true, credits_remaining: 510, hint: 'Ready' },
              output_root: 'C:\\tmp\\flow-mcp-out',
            }),
          },
        ],
      };
    }
    return {
      content: [{ type: 'text', text: JSON.stringify({ connected: true, creditsRemaining: 840 }) }],
    };
  }
  if (req.params.name === 'flow_generate') {
    const args = req.params.arguments || {};
    const scene = (args.scenes || [])[0] || {};
    if (typeof scene.prompt === 'string' && scene.prompt.includes('TRIGGER_OUT_OF_CREDITS')) {
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ error: 'Insufficient credits (0 credits left)' }) }],
      };
    }
    if (typeof scene.prompt === 'string' && scene.prompt.includes('TRIGGER_NOT_SIGNED_IN')) {
      return {
        isError: true,
        content: [{ type: 'text', text: JSON.stringify({ error: 'Not signed in to Google Flow' }) }],
      };
    }
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            jobIds: [`flow-job-${scene.max_credits}-text-${scene.on_screen_text}`],
            creditsSpent: 15,
          }),
        },
      ],
    };
  }
  throw new Error(`Unknown tool ${req.params.name}`);
});

const transport = new StdioServerTransport();
await server.connect(transport);
