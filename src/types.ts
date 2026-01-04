// FFS Types

export interface FfsCondition {
  id?: string;
  description: string;
  priority: number;
  dimension: string;
  operator: string;
  argumentDataType: string;
  argument: string;
}

export interface FfsValue {
  id: string;
  value: string;
}

export interface FfsRule {
  value: FfsValue;
  conditions: FfsCondition[];
}

export interface FfsFlag {
  id: string;
  description?: string;
  dataType: string;
  status: string;
  defaultValue: string;
  rules: FfsRule[];
  creationTime?: string;
}

export interface FfsFlagSearchResult {
  id: string;
  description?: string;
  dataType: string;
  status: string;
}

export interface RcTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token: string;
  error?: string;
  error_description?: string;
}

export interface RcAccountInfo {
  id: string;
  mainNumber?: string;
  status?: string;
}

export interface RcExtensionInfo {
  id: string;
  extensionNumber: string;
  name: string;
  contact?: {
    email?: string;
  };
}

export interface UserInfo {
  accountId: string;
  extensionId: string;
  extensionNumber: string;
  name: string;
  email: string;
}

export interface FlagOption {
  valueId: string;
  value: string;
  parsedValue: unknown;
  mcpConditionName: string;
  accountCount: number;
}

export interface AccountStatus {
  exists: boolean;
  valueId: string | null;
  value: string | null;
  conditionName: string | null;
  priority: number | null;
}

