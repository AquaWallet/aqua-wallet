/**
 * SideSwap HTTP Client
 *
 * Handles HTTP requests for SideSwap PSET-based atomic swap execution.
 * Used after WebSocket start_swap_web to construct and sign the transaction.
 *
 * Flow:
 * 1. WebSocket: start_swap_web -> returns upload_url, order_id
 * 2. HTTP: swap_start -> returns PSET to sign
 * 3. GDK: sign PSET
 * 4. HTTP: swap_sign -> submits signed PSET
 * 5. WebSocket: swap_done notification
 */

import { getSideSwapEndpoints } from './SideSwapConfig';
import type {
  SwapStartParams,
  SwapStartResponse,
  SwapSignParams,
  SideSwapHttpRequest,
  SideSwapHttpResponse,
} from './SideSwapTypes';

const HTTP_TIMEOUT_MS = 30000;

// SideSwap reports the reason in the response body, so it must be read before we can throw.
function parseJsonBody<T>(rawBody: string): T | null {
  try {
    const parsed: unknown = JSON.parse(rawBody);
    return typeof parsed === 'object' && parsed !== null ? (parsed as T) : null;
  } catch {
    return null;
  }
}

export class SideSwapHttp {
  private isTestnet: boolean;

  constructor(isTestnet: boolean = false) {
    this.isTestnet = isTestnet;
  }

  private getBaseUrl(): string {
    return getSideSwapEndpoints(this.isTestnet).httpUrl;
  }

  private async post<TParams, TResult>(
    url: string,
    method: string,
    params: TParams,
  ): Promise<TResult> {
    const request: SideSwapHttpRequest<TParams> = {
      id: 1,
      method,
      params,
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(request),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const json = parseJsonBody<SideSwapHttpResponse<TResult>>(await response.text());

      if (!response.ok) {
        // `statusText` is empty over HTTP/2, so the bare status is the only reliable fallback.
        throw new Error(json?.error?.message ?? `HTTP ${response.status}`);
      }

      if (!json) {
        throw new Error(`Invalid response from ${method} (HTTP ${response.status})`);
      }

      if (json.error) {
        throw new Error(json.error.message);
      }

      if (!json.result) {
        throw new Error(`No result in response from ${method}`);
      }

      return json.result;
    } catch (error) {
      clearTimeout(timeoutId);

      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`Request timeout: ${method}`);
      }

      throw error;
    }
  }

  /**
   * Start a swap by submitting UTXOs and addresses
   *
   * This is called after WebSocket start_swap_web returns the upload_url.
   * Returns a PSET that must be signed by the wallet.
   *
   * @param uploadUrl - The upload URL from start_swap_web response
   * @param params - Swap parameters including UTXOs with blinding factors
   * @returns PSET to sign and submit_id for swap_sign
   */
  async swapStart(uploadUrl: string, params: SwapStartParams): Promise<SwapStartResponse> {
    return this.post<SwapStartParams, SwapStartResponse>(uploadUrl, 'swap_start', params);
  }

  /**
   * Submit the signed PSET to complete the swap
   *
   * After signing the PSET returned from swap_start, submit it here.
   * The swap_done notification will be received via WebSocket.
   *
   * @param uploadUrl - The upload URL from start_swap_web response
   * @param params - Order ID, signed PSET, and submit_id
   */
  async swapSign(uploadUrl: string, params: SwapSignParams): Promise<void> {
    await this.post<SwapSignParams, Record<string, never>>(uploadUrl, 'swap_sign', params);
  }
}

let sideSwapHttp: SideSwapHttp | null = null;

export function getSideSwapHttp(isTestnet: boolean = false): SideSwapHttp {
  if (!sideSwapHttp) {
    sideSwapHttp = new SideSwapHttp(isTestnet);
  }
  return sideSwapHttp;
}

export function resetSideSwapHttp(): void {
  sideSwapHttp = null;
}
