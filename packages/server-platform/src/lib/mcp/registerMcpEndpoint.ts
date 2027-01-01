import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { PersonalAccessTokenScope, TenantRole } from '@ksojecki/platform-shared';
import type { z } from 'zod';
import type { AuthStoreSession } from '../plugins/database/types';

const ROLE_RANK: Record<TenantRole, number> = {
  viewer: 1,
  editor: 2,
  owner: 3,
};

const TENANT_ACCESS_DENIED_MESSAGE = 'You do not have access to this space.';

export class McpToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpToolError';
  }
}

export interface McpToolContent {
  type: 'text';
  text: string;
}

export interface McpToolCallResult {
  [key: string]: unknown;
  content: McpToolContent[];
  isError?: boolean;
}

export interface McpToolHandlerContext<TInput = Record<string, unknown>> {
  input: TInput;
  session: AuthStoreSession;
  tenantId: string | undefined;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  scope: PersonalAccessTokenScope;
  tenantRole?: TenantRole;
  inputSchema: z.ZodRawShape;
  handler: (context: McpToolHandlerContext<Record<string, unknown>>) => Promise<unknown> | unknown;
}

export interface TypedMcpToolDefinition<TShape extends z.ZodRawShape> {
  name: string;
  description: string;
  scope: PersonalAccessTokenScope;
  tenantRole?: TenantRole;
  inputSchema: TShape;
  handler: (
    context: McpToolHandlerContext<z.infer<z.ZodObject<TShape>>>,
  ) => Promise<unknown> | unknown;
}

export function defineMcpTool<TShape extends z.ZodRawShape>(
  tool: TypedMcpToolDefinition<TShape>,
): McpToolDefinition {
  return {
    name: tool.name,
    description: tool.description,
    scope: tool.scope,
    tenantRole: tool.tenantRole,
    inputSchema: tool.inputSchema,
    handler: (context) =>
      tool.handler(context as McpToolHandlerContext<z.infer<z.ZodObject<TShape>>>),
  };
}

export interface RegisterMcpEndpointOptions {
  path: string;
  name: string;
  version?: string;
  tools: readonly McpToolDefinition[];
}

function errorResult(message: string): McpToolCallResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

function formatToolResult(value: unknown): McpToolCallResult {
  if (
    typeof value === 'object' &&
    value !== null &&
    'content' in value &&
    Array.isArray((value as { content?: unknown }).content)
  ) {
    return value as McpToolCallResult;
  }
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return { content: [{ type: 'text', text }] };
}

async function authorizeTenantMembership(
  fastify: FastifyInstance,
  request: FastifyRequest,
  requiredRole: TenantRole,
  rawTenantId: unknown,
): Promise<{ ok: true; tenantId: string } | { ok: false; result: McpToolCallResult }> {
  const tenantId = typeof rawTenantId === 'string' ? rawTenantId.trim() : '';
  if (tenantId.length === 0) {
    return { ok: false, result: errorResult(TENANT_ACCESS_DENIED_MESSAGE) };
  }
  const membership = await fastify.tenantStore.getMembership(
    tenantId,
    request.authenticatedSession!.userId,
  );
  if (!membership) {
    return { ok: false, result: errorResult(TENANT_ACCESS_DENIED_MESSAGE) };
  }
  if (ROLE_RANK[membership.role] < ROLE_RANK[requiredRole]) {
    return {
      ok: false,
      result: errorResult(`Insufficient permission: requires "${requiredRole}" role.`),
    };
  }
  return { ok: true, tenantId };
}

async function authorizeToolCall(
  fastify: FastifyInstance,
  request: FastifyRequest,
  tool: McpToolDefinition,
  input: Record<string, unknown>,
): Promise<{ ok: true; tenantId: string | undefined } | { ok: false; result: McpToolCallResult }> {
  const scopes = request.authenticatedTokenScopes ?? [];
  if (!scopes.includes(tool.scope)) {
    return {
      ok: false,
      result: errorResult(`Insufficient token scope: requires "${tool.scope}".`),
    };
  }
  if (!tool.tenantRole) {
    return { ok: true, tenantId: undefined };
  }
  return authorizeTenantMembership(fastify, request, tool.tenantRole, input.tenantId);
}

function createRequestMcpServer(
  fastify: FastifyInstance,
  request: FastifyRequest,
  options: RegisterMcpEndpointOptions,
): McpServer {
  const mcpServer = new McpServer({
    name: options.name,
    version: options.version ?? '1.0.0',
  });

  for (const tool of options.tools) {
    mcpServer.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: tool.inputSchema,
      },
      async (args) => {
        const input = (args ?? {}) as Record<string, unknown>;
        const auth = await authorizeToolCall(fastify, request, tool, input);
        if (!auth.ok) {
          return auth.result;
        }
        try {
          const output = await tool.handler({
            input,
            session: request.authenticatedSession!,
            tenantId: auth.tenantId,
          });
          return formatToolResult(output);
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Tool execution failed.';
          return errorResult(message);
        }
      },
    );
  }

  return mcpServer;
}

function handleMethodNotAllowed(_request: FastifyRequest, reply: FastifyReply) {
  return reply.header('Allow', 'POST').status(405).send({ message: 'Method not allowed.' });
}

/** Registers a stateless Streamable HTTP MCP endpoint with bearer auth and per-tool scope/role checks. */
export function registerMcpEndpoint(
  fastify: FastifyInstance,
  options: RegisterMcpEndpointOptions,
): void {
  fastify.get(options.path, handleMethodNotAllowed);
  fastify.delete(options.path, handleMethodNotAllowed);

  fastify.post(
    options.path,
    {
      config: {
        bearerOnly: true,
        bearerChallenge: true,
      },
      preHandler: fastify.requireAuthenticatedSession,
    },
    async (request, reply) => {
      const mcpServer = createRequestMcpServer(fastify, request, options);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      reply.hijack();
      try {
        await mcpServer.connect(transport);
        await transport.handleRequest(request.raw, reply.raw, request.body);
      } finally {
        await transport.close();
        await mcpServer.close();
      }
    },
  );
}
