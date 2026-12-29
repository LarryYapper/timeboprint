/**
 * Zero-dependency ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level M, Versions 1–10).
 * Generates exact scannable boolean matrices without any external libraries or network requests.
 */

interface VersionSpec {
  version: number;
  totalDataCodewords: number;
  eccPerBlock: number;
  numBlocks: number;
  /** Number of shorter blocks (the rest have +1 data codeword). */
  shortBlocks: number;
  alignmentCenters: readonly number[];
}

// ISO/IEC 18004 Table 9 — Error Correction Level M (15% recovery), Versions 1–10
const VERSION_SPECS_M: readonly VersionSpec[] = [
  { version: 1, totalDataCodewords: 16, eccPerBlock: 10, numBlocks: 1, shortBlocks: 1, alignmentCenters: [] },
  { version: 2, totalDataCodewords: 28, eccPerBlock: 16, numBlocks: 1, shortBlocks: 1, alignmentCenters: [6, 18] },
  { version: 3, totalDataCodewords: 44, eccPerBlock: 26, numBlocks: 1, shortBlocks: 1, alignmentCenters: [6, 22] },
  { version: 4, totalDataCodewords: 64, eccPerBlock: 18, numBlocks: 2, shortBlocks: 2, alignmentCenters: [6, 26] },
  { version: 5, totalDataCodewords: 86, eccPerBlock: 24, numBlocks: 2, shortBlocks: 2, alignmentCenters: [6, 30] },
  { version: 6, totalDataCodewords: 108, eccPerBlock: 16, numBlocks: 4, shortBlocks: 4, alignmentCenters: [6, 34] },
  { version: 7, totalDataCodewords: 124, eccPerBlock: 18, numBlocks: 4, shortBlocks: 4, alignmentCenters: [6, 22, 38] },
  { version: 8, totalDataCodewords: 154, eccPerBlock: 22, numBlocks: 4, shortBlocks: 2, alignmentCenters: [6, 24, 42] },
  { version: 9, totalDataCodewords: 182, eccPerBlock: 22, numBlocks: 5, shortBlocks: 3, alignmentCenters: [6, 26, 46] },
  { version: 10, totalDataCodewords: 216, eccPerBlock: 26, numBlocks: 5, shortBlocks: 4, alignmentCenters: [6, 28, 50] },
];

// ECC Level M format indicator bits = 0b00
const ECC_M_FORMAT_BITS = 0b00;

export interface QrMatrix {
  version: number;
  size: number;
  mask: number;
  /** modules[row][col] === true means dark module */
  modules: boolean[][];
}

// GF(256) arithmetic with primitive polynomial 0x11d (x^8 + x^4 + x^3 + x^2 + 1)
function gfMul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return result;
}

function rsComputeRemainder(data: Uint8Array, divisor: Uint8Array): Uint8Array {
  const result = new Uint8Array(divisor.length);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ result[0];
    result.copyWithin(0, 1);
    result[result.length - 1] = 0;
    for (let j = 0; j < divisor.length; j++) {
      result[j] ^= gfMul(divisor[j], factor);
    }
  }
  return result;
}

function chooseVersion(byteLen: number): VersionSpec {
  for (const spec of VERSION_SPECS_M) {
    const countBits = spec.version <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + byteLen * 8;
    if (neededBits <= spec.totalDataCodewords * 8) {
      return spec;
    }
  }
  throw new Error(`QR payload too long (${byteLen} bytes, max 213 bytes).`);
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Byte mode indicator (0100) + character count
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }

  const capacityBits = spec.totalDataCodewords * 8;
  // Terminator (up to 4 zero bits)
  const terminatorLen = Math.min(4, capacityBits - bits.length);
  for (let i = 0; i < terminatorLen; i++) bits.push(0);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(spec.totalDataCodewords);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    out[byteIdx++] = b;
  }

  // Alternating pad bytes 0xEC, 0x11
  let padToggle = true;
  while (byteIdx < spec.totalDataCodewords) {
    out[byteIdx++] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }
  return out;
}

function interleaveBlocks(dataCodewords: Uint8Array, spec: VersionSpec): Uint8Array {
  const shortLen = Math.floor(spec.totalDataCodewords / spec.numBlocks);
  const divisor = rsGeneratorPoly(spec.eccPerBlock);

  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < spec.numBlocks; i++) {
    const len = i < spec.shortBlocks ? shortLen : shortLen + 1;
    const block = dataCodewords.subarray(offset, offset + len);
    offset += len;
    dataBlocks.push(block);
    eccBlocks.push(rsComputeRemainder(block, divisor));
  }

  const totalLen = spec.totalDataCodewords + spec.numBlocks * spec.eccPerBlock;
  const interleaved = new Uint8Array(totalLen);
  let pos = 0;

  const maxDataLen = shortLen + (spec.shortBlocks < spec.numBlocks ? 1 : 0);
  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < dataBlocks.length; b++) {
      if (i < dataBlocks[b].length) {
        interleaved[pos++] = dataBlocks[b][i];
      }
    }
  }
  for (let i = 0; i < spec.eccPerBlock; i++) {
    for (let b = 0; b < eccBlocks.length; b++) {
      interleaved[pos++] = eccBlocks[b][i];
    }
  }

  return interleaved;
}

function computeFormatBits(mask: number): number {
  const data = (ECC_M_FORMAT_BITS << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version;
  for (let i = 0; i < 12; i++) {
    rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  }
  return (version << 12) | rem;
}

function applyMaskPredicate(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0: return (row + col) % 2 === 0;
    case 1: return row % 2 === 0;
    case 2: return col % 3 === 0;
    case 3: return (row + col) % 3 === 0;
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default: return false;
  }
}

function drawFunctionPatterns(
  size: number,
  spec: VersionSpec,
  modules: boolean[][],
  isFunction: boolean[][],
): void {
  const setFn = (row: number, col: number, dark: boolean) => {
    modules[row][col] = dark;
    isFunction[row][col] = true;
  };

  // Timing patterns
  for (let i = 0; i < size; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  // 3 Finder patterns + 1-module separators
  const drawFinder = (centerRow: number, centerCol: number) => {
    for (let dr = -4; dr <= 4; dr++) {
      for (let dc = -4; dc <= 4; dc++) {
        const r = centerRow + dr;
        const c = centerCol + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dr), Math.abs(dc));
        setFn(r, c, dist !== 2 && dist !== 4);
      }
    }
  };
  drawFinder(3, 3);
  drawFinder(3, size - 4);
  drawFinder(size - 4, 3);

  // Alignment patterns
  const centers = spec.alignmentCenters;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const isTopLeft = i === 0 && j === 0;
      const isTopRight = i === 0 && j === centers.length - 1;
      const isBottomLeft = i === centers.length - 1 && j === 0;
      if (isTopLeft || isTopRight || isBottomLeft) continue;
      const cr = centers[i];
      const cc = centers[j];
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFn(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve format info modules (values filled later per mask)
  drawFormatBits(size, 0, modules, isFunction);

  // Version info for versions >= 7
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(b, a, dark);
      setFn(a, b, dark);
    }
  }
}

function drawFormatBits(
  size: number,
  mask: number,
  modules: boolean[][],
  isFunction: boolean[][],
): void {
  const bits = computeFormatBits(mask);
  const setFn = (row: number, col: number, dark: boolean) => {
    modules[row][col] = dark;
    isFunction[row][col] = true;
  };

  // Copy 1 (top-left)
  for (let i = 0; i <= 5; i++) setFn(i, 8, ((bits >>> i) & 1) === 1);
  setFn(7, 8, ((bits >>> 6) & 1) === 1);
  setFn(8, 8, ((bits >>> 7) & 1) === 1);
  setFn(8, 7, ((bits >>> 8) & 1) === 1);
  for (let i = 9; i < 15; i++) setFn(8, 14 - i, ((bits >>> i) & 1) === 1);

  // Copy 2 (top-right + bottom-left)
  for (let i = 0; i < 8; i++) setFn(8, size - 1 - i, ((bits >>> i) & 1) === 1);
  for (let i = 8; i < 15; i++) setFn(size - 15 + i, 8, ((bits >>> i) & 1) === 1);
  // Fixed dark module
  setFn(size - 8, 8, true);
}

function drawCodewords(
  size: number,
  codewords: Uint8Array,
  modules: boolean[][],
  isFunction: boolean[][],
): void {
  let bitIndex = 0;
  const totalBits = codewords.length * 8;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const col = right - j;
        const upward = ((right + 1) & 2) === 0;
        const row = upward ? size - 1 - vert : vert;
        if (!isFunction[row][col]) {
          let dark = false;
          if (bitIndex < totalBits) {
            dark = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) === 1;
          }
          modules[row][col] = dark;
          bitIndex++;
        }
      }
    }
  }
}

function computePenaltyScore(modules: boolean[][]): number {
  const size = modules.length;
  let penalty = 0;

  // Rule 1: 5+ consecutive same-color modules in rows & columns
  for (let r = 0; r < size; r++) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 3: Finder-like 1:1:3:1:1 patterns with 4 light modules on either side
  const isFinderLike = (seq: boolean[], start: number): boolean => {
    const a =
      seq[start] && !seq[start + 1] && seq[start + 2] && seq[start + 3] && seq[start + 4]
      && !seq[start + 5] && seq[start + 6] && !seq[start + 7] && !seq[start + 8] && !seq[start + 9] && !seq[start + 10];
    const b =
      !seq[start] && !seq[start + 1] && !seq[start + 2] && !seq[start + 3] && seq[start + 4]
      && !seq[start + 5] && seq[start + 6] && seq[start + 7] && seq[start + 8] && !seq[start + 9] && seq[start + 10];
    return a || b;
  };
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      if (isFinderLike(modules[r], c)) penalty += 40;
    }
  }
  const colBuf = new Array<boolean>(size);
  for (let c = 0; c < size; c++) {
    for (let r = 0; r < size; r++) colBuf[r] = modules[r][c];
    for (let r = 0; r <= size - 11; r++) {
      if (isFinderLike(colBuf, r)) penalty += 40;
    }
  }

  // Rule 4: Dark/light balance deviation from 50%
  let darkCount = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) darkCount++;
    }
  }
  const total = size * size;
  const k = Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1;
  penalty += Math.max(0, k) * 10;

  return penalty;
}

/**
 * Encodes a UTF-8 string into an ISO/IEC 18004 QR Code matrix (ECC Level M).
 */
export function encodeQrCode(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const spec = chooseVersion(bytes.length);
  const size = 17 + 4 * spec.version;

  const dataCodewords = encodeDataCodewords(bytes, spec);
  const allCodewords = interleaveBlocks(dataCodewords, spec);

  const baseModules: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const isFunction: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));

  drawFunctionPatterns(size, spec, baseModules, isFunction);
  drawCodewords(size, allCodewords, baseModules, isFunction);

  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestModules: boolean[][] = baseModules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.map((row) => row.slice());
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunction[r][c] && applyMaskPredicate(mask, r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    drawFormatBits(size, mask, candidate, isFunction);
    const score = computePenaltyScore(candidate);
    if (score < bestPenalty) {
      bestPenalty = score;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  return {
    version: spec.version,
    size,
    mask: bestMask,
    modules: bestModules,
  };
}

/**
 * Builds a single crisp SVG path string (`M x y h w v 1 h -w z ...`) for all dark modules
 * with an optional quiet zone border (default 4 modules per QR spec).
 */
export function qrMatrixToSvgPath(qr: QrMatrix, quietZone = 4): { viewBoxSize: number; path: string } {
  const parts: string[] = [];
  for (let r = 0; r < qr.size; r++) {
    const row = qr.modules[r];
    let c = 0;
    while (c < qr.size) {
      if (!row[c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < qr.size && row[c]) c++;
      const runLen = c - start;
      parts.push(`M${start + quietZone} ${r + quietZone}h${runLen}v1h-${runLen}z`);
    }
  }
  return {
    viewBoxSize: qr.size + quietZone * 2,
    path: parts.join(''),
  };
}
