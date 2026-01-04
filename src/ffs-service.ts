// FFS Service - Core business logic

import { httpRequest } from './http-client.js';
import { FFS_CONFIG, FFS_ENDPOINTS } from './config.js';
import type {
  FfsFlag,
  FfsFlagSearchResult,
  UserInfo,
  RcTokenResponse,
  RcAccountInfo,
  RcExtensionInfo,
  FlagOption,
  AccountStatus,
} from './types.js';

// Get user info from RingCentral credentials
export async function getUserInfo(username: string, password: string): Promise<UserInfo> {
  // Step 1: Get OAuth token
  const tokenRes = await httpRequest<RcTokenResponse>(
    `${FFS_CONFIG.rcApiUrl}/restapi/oauth/token`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Basic ${FFS_CONFIG.clientCredentials}`,
      },
      body: { grant_type: 'password', username, password },
      isForm: true,
    }
  );

  if (tokenRes.data.error) {
    throw new Error(`Authentication failed: ${tokenRes.data.error_description}`);
  }

  const token = tokenRes.data.access_token;

  // Step 2: Get Account info
  const accountRes = await httpRequest<RcAccountInfo>(
    `${FFS_CONFIG.rcApiUrl}/restapi/v1.0/account/~`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  // Step 3: Get Extension info
  const extensionRes = await httpRequest<RcExtensionInfo>(
    `${FFS_CONFIG.rcApiUrl}/restapi/v1.0/account/~/extension/~`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  return {
    accountId: accountRes.data.id,
    extensionId: extensionRes.data.id,
    extensionNumber: extensionRes.data.extensionNumber,
    name: extensionRes.data.name,
    email: extensionRes.data.contact?.email || username,
  };
}

// Search for flags by keyword
export async function searchFlags(keyword: string): Promise<FfsFlagSearchResult[]> {
  const res = await httpRequest<{ flags: FfsFlagSearchResult[] }>(
    `${FFS_CONFIG.baseUrl}${FFS_ENDPOINTS.flags}/?flagId=${encodeURIComponent(keyword)}`,
    { method: 'GET' }
  );

  return res.data.flags || [];
}

// Get flag details by ID
export async function getFlag(flagId: string): Promise<FfsFlag> {
  const res = await httpRequest<FfsFlag>(
    `${FFS_CONFIG.baseUrl}${FFS_ENDPOINTS.flags}/${flagId}/`,
    { method: 'GET' }
  );

  if (res.status !== 200) {
    throw new Error(`Flag not found: ${flagId}`);
  }

  return res.data;
}

// Get all options for a flag
export async function getFlagOptions(flagId: string): Promise<FlagOption[]> {
  const flag = await getFlag(flagId);
  const options: FlagOption[] = [];

  for (const rule of flag.rules) {
    const mcpCondition = rule.conditions.find((c) =>
      c.description?.startsWith(FFS_CONFIG.mcpAutoPrefix)
    );
    const accountCount = mcpCondition?.argument
      ? mcpCondition.argument.split(',').filter(Boolean).length
      : 0;

    let parsedValue: unknown = rule.value.value;
    try {
      parsedValue = JSON.parse(rule.value.value);
    } catch {
      // Keep as string if not valid JSON
    }

    options.push({
      valueId: rule.value.id,
      value: rule.value.value,
      parsedValue,
      mcpConditionName: `${FFS_CONFIG.mcpAutoPrefix} [${rule.value.id}]`,
      accountCount,
    });
  }

  return options;
}

// Check account status in a flag
export async function checkAccountStatus(
  flagId: string,
  id: string
): Promise<AccountStatus> {
  const flag = await getFlag(flagId);

  for (const rule of flag.rules) {
    for (const cond of rule.conditions) {
      if (cond.dimension === 'AccountId' && cond.argument?.split(',').includes(id)) {
        return {
          exists: true,
          valueId: rule.value.id,
          value: rule.value.value,
          conditionName: cond.description,
          priority: cond.priority,
        };
      }
    }
  }

  return {
    exists: false,
    valueId: null,
    value: null,
    conditionName: null,
    priority: null,
  };
}

// Update account's flag value
export async function updateAccountValue(
  flagId: string,
  id: string,
  targetValueId: string
): Promise<{ success: boolean; previousValue: string | null; currentValue: string }> {
  // Step 1: Get current flag configuration
  const flag = await getFlag(flagId);
  const newFlag = JSON.parse(JSON.stringify(flag)) as FfsFlag;
  delete (newFlag as { creationTime?: string }).creationTime;

  // Step 2: Find target rule
  const targetRule = newFlag.rules.find((r) => r.value.id === targetValueId);
  if (!targetRule) {
    throw new Error(`Value ID not found: ${targetValueId}`);
  }

  // Step 3: Get previous value
  let previousValue: string | null = null;
  for (const rule of newFlag.rules) {
    for (const cond of rule.conditions) {
      if (cond.dimension === 'AccountId' && cond.argument?.split(',').includes(id)) {
        previousValue = rule.value.value;
      }
    }
  }

  // Step 4: Remove ID from all conditions
  for (const rule of newFlag.rules) {
    for (const cond of rule.conditions) {
      if (cond.dimension === 'AccountId' && cond.argument) {
        const accounts = cond.argument.split(',');
        if (accounts.includes(id)) {
          cond.argument = accounts.filter((a) => a !== id).join(',');
        }
      }
    }
  }

  // Step 5: Add to target MCP Auto condition
  const mcpConditionName = `${FFS_CONFIG.mcpAutoPrefix} [${targetValueId}]`;
  let mcpCondition = targetRule.conditions.find((c) =>
    c.description?.startsWith(FFS_CONFIG.mcpAutoPrefix)
  );

  if (mcpCondition) {
    const accounts = mcpCondition.argument ? mcpCondition.argument.split(',') : [];
    if (!accounts.includes(id)) {
      accounts.push(id);
      mcpCondition.argument = accounts.join(',');
    }
    mcpCondition.description = mcpConditionName;
  } else {
    mcpCondition = {
      description: mcpConditionName,
      priority: 1,
      dimension: 'AccountId',
      operator: 'IsOneOf',
      argumentDataType: 'ListString',
      argument: id,
    };
    targetRule.conditions.push(mcpCondition);
  }

  // Step 6: Reassign priorities
  interface ConditionWithValueId {
    cond: { priority?: number; operator: string; description?: string };
    valueId: string;
  }
  const allConditions: ConditionWithValueId[] = [];
  for (const rule of newFlag.rules) {
    for (const cond of rule.conditions) {
      if (cond.priority !== undefined && cond.operator !== 'DefaultValue') {
        allConditions.push({ cond, valueId: rule.value.id });
      }
    }
  }

  const mcpConditions = allConditions.filter((c) =>
    c.cond.description?.startsWith(FFS_CONFIG.mcpAutoPrefix)
  );
  const otherConditions = allConditions.filter(
    (c) => !c.cond.description?.startsWith(FFS_CONFIG.mcpAutoPrefix)
  );

  let priority = 1;
  for (const { cond, valueId } of mcpConditions) {
    cond.priority = priority++;
    cond.description = `${FFS_CONFIG.mcpAutoPrefix} [${valueId}]`;
  }
  for (const { cond } of otherConditions) {
    cond.priority = priority++;
  }

  // Step 7: Send PUT request
  const putRes = await httpRequest<FfsFlag>(
    `${FFS_CONFIG.baseUrl}${FFS_ENDPOINTS.flags}/${flagId}/`,
    {
      method: 'PUT',
      body: newFlag,
    }
  );

  if (putRes.status !== 200) {
    throw new Error(`Failed to update flag: ${JSON.stringify(putRes.data)}`);
  }

  return {
    success: true,
    previousValue,
    currentValue: targetRule.value.value,
  };
}

