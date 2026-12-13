// qrcode-generator 2.0.4 by Kazuhiko Arase (MIT), vendored unchanged as qrcode.mjs. Minimal typing for our use.
interface QR {
  addData(data: string): void;
  make(): void;
  createSvgTag(opts?: { cellSize?: number; margin?: number; scalable?: boolean }): string;
}
declare function qrcode(typeNumber: number, errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H'): QR;
export default qrcode;
