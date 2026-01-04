// FFS MCP Server Configuration
// All sensitive configs are loaded from environment variables

function getRequiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const FFS_CONFIG = {
  get baseUrl(): string {
    return getRequiredEnv('FFS_BASE_URL');
  },
  get rcApiUrl(): string {
    return getRequiredEnv('FFS_RC_API_URL');
  },
  get clientCredentials(): string {
    return getRequiredEnv('FFS_RC_CLIENT_CREDENTIALS');
  },
  mcpAutoPrefix: 'MCP Auto',
};

export const FFS_ENDPOINTS = {
  flags: '/feature-flags/management/v1/flags',
};

// Validate config on first use
export function validateConfig(): void {
  try {
    // Access all required fields to trigger validation
    FFS_CONFIG.baseUrl;
    FFS_CONFIG.rcApiUrl;
    FFS_CONFIG.clientCredentials;
  } catch (error) {
    console.error('Configuration error:', (error as Error).message);
    console.error('\nRequired environment variables:');
    console.error('  FFS_BASE_URL           - FFS API base URL');
    console.error('  FFS_RC_API_URL         - RingCentral API URL');
    console.error('  FFS_RC_CLIENT_CREDENTIALS - Base64 encoded client credentials');
    process.exit(1);
  }
}

