export type ToolInvokeResult = Record<string, unknown> & {
  tool: string;
  error?: string;
};

export type ToolDefinition = {
  name: string;
  domain: string;
  description: string;
  handler: (
    orgId: string,
    args: Record<string, unknown>,
  ) => Promise<ToolInvokeResult>;
};
