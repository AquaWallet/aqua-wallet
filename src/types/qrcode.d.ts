declare module 'qrcode' {
  interface QRData {
    modules: { data: Uint8Array; size: number };
  }
  function create(data: string, opts: { errorCorrectionLevel: string }): QRData;
}
