import { getAnkaraBaseUrl, getAnkaraRequestHeaders } from '../../config/urls';
import { HttpClient, type HttpClientOptions } from '../http/HttpClient';

export abstract class AnkaraHttpClient extends HttpClient {
  constructor(logTag: string, options: Omit<HttpClientOptions, 'headers'> = {}) {
    // The resolver, not its value: clients are memoised for the app's lifetime, and the
    // experimental staging toggle changes the base URL at runtime.
    super(getAnkaraBaseUrl, logTag, { ...options, headers: () => getAnkaraRequestHeaders() });
  }
}
