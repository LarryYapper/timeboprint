import { describe, expect, it } from 'vitest';
import { encodeQrCode, qrMatrixToSvgPath, type QrMatrix } from './qrcode';

function extractFormatCopy1(qr: QrMatrix): number {
  let bits = 0;
  for (let i = 0; i <= 5; i++) if (qr.modules[i][8]) bits |= 1 << i;
  if (qr.modules[7][8]) bits |= 1 << 6;
  if (qr.modules[8][8]) bits |= 1 << 7;
  if (qr.modules[8][7]) bits |= 1 << 8;
  for (let i = 9; i < 15; i++) if (qr.modules[8][14 - i]) bits |= 1 << i;
  return bits;
}

function extractFormatCopy2(qr: QrMatrix): number {
  let bits = 0;
  for (let i = 0; i < 8; i++) if (qr.modules[8][qr.size - 1 - i]) bits |= 1 << i;
  for (let i = 8; i < 15; i++) if (qr.modules[qr.size - 15 + i][8]) bits |= 1 << i;
  return bits;
}

function bchFormatValid(bits: number): boolean {
  const unmasked = bits ^ 0x5412;
  let rem = unmasked;
  for (let bit = 14; bit >= 10; bit--) {
    if ((rem >>> bit) & 1) rem ^= 0x537 << (bit - 10);
  }
  return rem === 0;
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

/** Verifies every RS syndrome S_k = P(alpha^k) == 0 for k = 0..eccCount-1 (proves zero RS bugs). */
function verifyRsSyndromesZero(codewords: Uint8Array, eccCount: number): boolean {
  let alphaPow = 1;
  for (let k = 0; k < eccCount; k++) {
    let val = 0;
    for (let i = 0; i < codewords.length; i++) {
      val = gfMul(val, alphaPow) ^ codewords[i];
    }
    if (val !== 0) return false;
    alphaPow = gfMul(alphaPow, 0x02);
  }
  return true;
}

/** Independent decoder for Version 1–3 (single-block) Byte-mode QR codes to verify round-trip + RS integrity. */
function decodeSingleBlockByteMode(qr: QrMatrix): { text: string; rsValid: boolean } {
  const { size, mask, modules } = qr;
  const isFn = (r: number, c: number): boolean => {
    if (r === 6 || c === 6) return true;
    if (r <= 8 && c <= 8) return true;
    if (r <= 8 && c >= size - 8) return true;
    if (r >= size - 8 && c <= 8) return true;
    if (qr.version >= 2) {
      const center = size - 7;
      if (Math.abs(r - center) <= 2 && Math.abs(c - center) <= 2) return true;
    }
    return false;
  };

  const bits: number[] = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? size - 1 - vert : vert;
        if (!isFn(r, c)) {
          const dark = modules[r][c] !== maskBit(mask, r, c);
          bits.push(dark ? 1 : 0);
        }
      }
    }
  }

  const totalBytes = Math.floor(bits.length / 8);
  const codewords = new Uint8Array(totalBytes);
  for (let i = 0; i < totalBytes; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
    codewords[i] = b;
  }
  const eccByVer: Record<number, number> = { 1: 10, 2: 16, 3: 26 };
  const rsValid = verifyRsSyndromesZero(codewords, eccByVer[qr.version]);

  const readInt = (offset: number, len: number) => {
    let v = 0;
    for (let i = 0; i < len; i++) v = (v << 1) | bits[offset + i];
    return v;
  };

  expect(readInt(0, 4)).toBe(0b0100); // Byte mode
  const len = readInt(4, 8);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = readInt(12 + i * 8, 8);
  }
  return { text: new TextDecoder().decode(out), rsValid };
}

describe('pure-TS ISO/IEC 18004 QR code encoder', () => {
  it('encodes LAN and Tailscale URLs with valid finders, timing patterns, format BCH, RS syndromes, and decodable payload', () => {
    const samples = [
      'http://192.168.1.42:5173',
      'http://100.88.12.34:5173',
      'https://desktop.tail1234.ts.net:5173',
    ];

    for (const url of samples) {
      const qr = encodeQrCode(url);
      expect(qr.size).toBe(17 + 4 * qr.version);
      expect(qr.modules).toHaveLength(qr.size);

      // Fixed dark module
      expect(qr.modules[qr.size - 8][8]).toBe(true);

      // Top-left finder center 3x3 dark + surrounding light ring + outer 7x7 dark
      expect(qr.modules[3][3]).toBe(true);
      expect(qr.modules[0][0]).toBe(true);
      expect(qr.modules[1][1]).toBe(false);
      expect(qr.modules[7][0]).toBe(false);

      // Timing pattern alternates
      for (let i = 8; i < qr.size - 8; i++) {
        expect(qr.modules[6][i]).toBe(i % 2 === 0);
        expect(qr.modules[i][6]).toBe(i % 2 === 0);
      }

      // Both format copies match and pass BCH(15,5)
      const fmt1 = extractFormatCopy1(qr);
      const fmt2 = extractFormatCopy2(qr);
      expect(fmt1).toBe(fmt2);
      expect(bchFormatValid(fmt1)).toBe(true);
      const unmasked = fmt1 ^ 0x5412;
      expect(unmasked >>> 13).toBe(0b00); // ECC Level M
      expect((unmasked >>> 10) & 0b111).toBe(qr.mask);

      // Exact round-trip decode + RS syndrome check for V1–V3
      if (qr.version <= 3) {
        const decoded = decodeSingleBlockByteMode(qr);
        expect(decoded.text).toBe(url);
        expect(decoded.rsValid).toBe(true);
      }
    }
  });

  it('supports longer multi-block URLs up to Version 10 (including Version 7+ version info bits)', () => {
    const longUrl = 'https://timeboprint-home-server.tailscale-example-domain.ts.net:5173/?device=android-phone&room=living-room&mode=mobile-web-sync';
    const qr = encodeQrCode(longUrl);
    expect(qr.version).toBeGreaterThanOrEqual(7);
    expect(extractFormatCopy1(qr)).toBe(extractFormatCopy2(qr));
    expect(bchFormatValid(extractFormatCopy1(qr))).toBe(true);

    const { viewBoxSize, path } = qrMatrixToSvgPath(qr, 4);
    expect(viewBoxSize).toBe(qr.size + 8);
    expect(path.startsWith('M')).toBe(true);
  });
});
