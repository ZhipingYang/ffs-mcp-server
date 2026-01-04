// HTTP Client utilities for FFS MCP Server

import http from 'http';
import https from 'https';
import querystring from 'querystring';

interface HttpResponse<T = unknown> {
  status: number;
  data: T;
}

interface RequestOptions {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  headers?: Record<string, string>;
  body?: unknown;
  isForm?: boolean;
}

export async function httpRequest<T = unknown>(
  url: string,
  options: RequestOptions
): Promise<HttpResponse<T>> {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(url);
    const isHttps = urlObj.protocol === 'https:';
    const lib = isHttps ? https : http;

    let postData = '';
    if (options.body) {
      postData = options.isForm
        ? querystring.stringify(options.body as Record<string, string>)
        : JSON.stringify(options.body);
    }

    const requestOptions: http.RequestOptions = {
      hostname: urlObj.hostname,
      port: urlObj.port || (isHttps ? 443 : 80),
      path: urlObj.pathname + urlObj.search,
      method: options.method,
      headers: {
        'Content-Type': options.isForm
          ? 'application/x-www-form-urlencoded'
          : 'application/json',
        ...(postData ? { 'Content-Length': Buffer.byteLength(postData) } : {}),
        ...options.headers,
      },
    };

    const req = lib.request(requestOptions, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => {
        try {
          resolve({
            status: res.statusCode || 0,
            data: JSON.parse(body) as T,
          });
        } catch {
          resolve({
            status: res.statusCode || 0,
            data: body as unknown as T,
          });
        }
      });
    });

    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

