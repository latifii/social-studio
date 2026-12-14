import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StudioHttpClient } from './http-client.js';
import { createStudioMcpServer } from './server.js';

async function main() {
  const client = new StudioHttpClient();
  const server = createStudioMcpServer(client);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('Studio MCP fatal error:', err);
  process.exit(1);
});
