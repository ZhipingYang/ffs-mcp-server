#!/usr/bin/env node

// FFS MCP Server - Main entry point

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { validateConfig } from './config.js';
import {
  getUserInfo,
  searchFlags,
  getFlag,
  getFlagOptions,
  checkAccountStatus,
  updateAccountValue,
} from './ffs-service.js';

// Validate configuration before starting
validateConfig();

// Create MCP server
const server = new McpServer({
  name: 'ffs-mcp-server',
  version: '1.0.0',
});

// Tool 1: ffs_get_user_info
server.tool(
  'ffs_get_user_info',
  'Get AccountId and ExtensionId from RingCentral credentials. Use ExtensionId for individual user, AccountId for entire company.',
  {
    username: z.string().describe('RingCentral user email, e.g., user@example.com'),
    password: z.string().describe('RingCentral password'),
  },
  async ({ username, password }) => {
    try {
      const userInfo = await getUserInfo(username, password);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              ...userInfo,
              message: `Successfully retrieved user info. Use ExtensionId (${userInfo.extensionId}) for this user only, or AccountId (${userInfo.accountId}) for the entire company.`,
            }, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: false,
              message: error instanceof Error ? error.message : 'Unknown error',
            }, null, 2),
          },
        ],
        isError: true,
      };
    }
  }
);

// Tool 2: ffs_search_flag
server.tool(
  'ffs_search_flag',
  'Search for FFS flags by keyword. Returns matching flags with their IDs and types.',
  {
    keyword: z.string().describe('Search keyword or complete Flag ID'),
  },
  async ({ keyword }) => {
    try {
      const flags = await searchFlags(keyword);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              found: flags.length > 0,
              count: flags.length,
              flags: flags.map((f) => ({
                id: f.id,
                description: f.description || 'No description',
                dataType: f.dataType,
                status: f.status,
              })),
              message: flags.length === 0
                ? 'No flags found. Please check the keyword.'
                : flags.length === 1
                  ? `Found exact match: ${flags[0].id}`
                  : `Found ${flags.length} flags. Please specify the exact Flag ID.`,
            }, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: false,
              message: error instanceof Error ? error.message : 'Unknown error',
            }, null, 2),
          },
        ],
        isError: true,
      };
    }
  }
);

// Tool 3: ffs_get_flag_options
server.tool(
  'ffs_get_flag_options',
  'Get all available options (values) for a Flag. Shows Value IDs needed for updates.',
  {
    flagId: z.string().describe('Complete FFS Flag ID'),
  },
  async ({ flagId }) => {
    try {
      const options = await getFlagOptions(flagId);
      const flag = await getFlag(flagId);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              flagId,
              dataType: flag.dataType,
              defaultValue: flag.defaultValue,
              options: options.map((o) => ({
                valueId: o.valueId,
                value: o.parsedValue,
                mcpConditionName: o.mcpConditionName,
                currentAccountCount: o.accountCount,
              })),
              message: `Found ${options.length} options. Use valueId to update account's flag value.`,
            }, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: false,
              message: error instanceof Error ? error.message : 'Unknown error',
            }, null, 2),
          },
        ],
        isError: true,
      };
    }
  }
);

// Tool 4: ffs_check_account
server.tool(
  'ffs_check_account',
  'Check the current status of an AccountId or ExtensionId in a Flag.',
  {
    flagId: z.string().describe('Complete FFS Flag ID'),
    id: z.string().describe('AccountId or ExtensionId to check'),
  },
  async ({ flagId, id }) => {
    try {
      const status = await checkAccountStatus(flagId, id);
      const options = await getFlagOptions(flagId);

      if (status.exists) {
        let parsedValue: unknown = status.value;
        try {
          parsedValue = JSON.parse(status.value || '');
        } catch {
          // Keep as string
        }

        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                success: true,
                flagId,
                id,
                exists: true,
                currentValue: parsedValue,
                valueId: status.valueId,
                conditionName: status.conditionName,
                priority: status.priority,
                availableOptions: options.map((o) => ({
                  valueId: o.valueId,
                  value: o.parsedValue,
                })),
                message: `ID ${id} is configured with value: ${JSON.stringify(parsedValue)}`,
              }, null, 2),
            },
          ],
        };
      } else {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                success: true,
                flagId,
                id,
                exists: false,
                message: `ID ${id} is not configured in any condition. Will use default value.`,
                availableOptions: options.map((o) => ({
                  valueId: o.valueId,
                  value: o.parsedValue,
                })),
              }, null, 2),
            },
          ],
        };
      }
    } catch (error) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: false,
              message: error instanceof Error ? error.message : 'Unknown error',
            }, null, 2),
          },
        ],
        isError: true,
      };
    }
  }
);

// Tool 5: ffs_update_account
server.tool(
  'ffs_update_account',
  'Update an AccountId or ExtensionId to use a specific Flag value. Uses MCP Auto Condition for management.',
  {
    flagId: z.string().describe('Complete FFS Flag ID'),
    id: z.string().describe('AccountId or ExtensionId to update'),
    targetValueId: z.string().describe('Target Value ID from ffs_get_flag_options'),
  },
  async ({ flagId, id, targetValueId }) => {
    try {
      const result = await updateAccountValue(flagId, id, targetValueId);

      let currentParsed: unknown = result.currentValue;
      let previousParsed: unknown = result.previousValue;
      try {
        currentParsed = JSON.parse(result.currentValue);
        if (result.previousValue) {
          previousParsed = JSON.parse(result.previousValue);
        }
      } catch {
        // Keep as string
      }

      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: true,
              flagId,
              id,
              previousValue: previousParsed,
              currentValue: currentParsed,
              targetValueId,
              message: result.previousValue
                ? `Successfully updated ID ${id} from ${JSON.stringify(previousParsed)} to ${JSON.stringify(currentParsed)}`
                : `Successfully set ID ${id} to ${JSON.stringify(currentParsed)}`,
            }, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              success: false,
              message: error instanceof Error ? error.message : 'Unknown error',
            }, null, 2),
          },
        ],
        isError: true,
      };
    }
  }
);

// Start server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('FFS MCP Server started');
}

main().catch(console.error);
