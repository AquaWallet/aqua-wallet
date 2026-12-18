export interface MoneybadgerDecodeRequest {
  qrData: string;
  isTestnet?: boolean;
}

export interface MoneybadgerDecodeResponse {
  lightningAddress: string;
}
