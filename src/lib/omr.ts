import jpeg from "jpeg-js";
import {
  BoundingBox,
  BubbleDot,
  Part2Choice,
  Part2StudentAnswer,
  Part2SubKey,
  StudentExtraction,
} from "@/types/exam";

const CANON_W = 1000;
const CANON_H = 1400;
const BUBBLE_FILL_THRESHOLD = 0.25;

interface Point2D {
  x: number;
  y: number;
}

interface CornerCandidate extends Point2D {
  score: number;
}

export interface OmrScanResult {
  extraction: StudentExtraction;
  nameCropBase64: string;
  method: "omr";
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function solveHomography(
  srcPts: [number, number][],
  dstPts: [number, number][]
): number[] | null {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = srcPts[i];
    const [u, v] = dstPts[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const n = 8;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[maxRow][col])) maxRow = r;
    }
    [M[col], M[maxRow]] = [M[maxRow], M[col]];
    const div = M[col][col];
    if (Math.abs(div) < 1e-8) return null;
    for (let j = col; j <= n; j++) M[col][j] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) M[r][j] -= factor * M[col][j];
    }
  }
  const h = M.map((r) => r[n]);
  h.push(1);
  return h;
}

function applyH(H: number[], u: number, v: number): Point2D {
  const w = H[6] * u + H[7] * v + H[8];
  return {
    x: (H[0] * u + H[1] * v + H[2]) / w,
    y: (H[3] * u + H[4] * v + H[5]) / w,
  };
}

function findCornerMarker(
  gray: Float32Array,
  w: number,
  h: number,
  rx0: number,
  rx1: number,
  ry0: number,
  ry1: number,
  anchorCornerX: number,
  anchorCornerY: number
): CornerCandidate | null {
  const x0 = Math.max(0, Math.floor(w * rx0));
  const x1 = Math.min(w, Math.floor(w * rx1));
  const y0 = Math.max(0, Math.floor(h * ry0));
  const y1 = Math.min(h, Math.floor(h * ry1));
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (bw <= 10 || bh <= 10) return null;

  let sumAll = 0;
  let cntAll = 0;
  for (let y = y0; y < y1; y += 2) {
    for (let x = x0; x < x1; x += 2) {
      sumAll += gray[y * w + x];
      cntAll++;
    }
  }
  const meanAll = sumAll / Math.max(1, cntAll);
  const darkThresh = Math.min(130, meanAll * 0.56);

  const visited = new Uint8Array(bw * bh);
  const queue = new Int32Array(bw * bh);
  const dirs = [1, -1, bw, -bw];
  const expectedMin = Math.max(4, (w / 1000) * 6);
  const expectedMax = (w / 1000) * 48;

  let best: CornerCandidate | null = null;

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const idx = y * bw + x;
      if (visited[idx] || gray[(y0 + y) * w + (x0 + x)] >= darkThresh) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = idx;
      visited[idx] = 1;

      let sx = 0;
      let sy = 0;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % bw;
        const cy = (cur / bw) | 0;
        sx += cx;
        sy += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        for (let k = 0; k < 4; k++) {
          const nb = cur + dirs[k];
          if (nb < 0 || nb >= bw * bh || visited[nb]) continue;
          const nbx = nb % bw;
          const nby = (nb / bw) | 0;
          if (Math.abs(nbx - cx) + Math.abs(nby - cy) !== 1) continue;
          if (gray[(y0 + nby) * w + (x0 + nbx)] < darkThresh) {
            visited[nb] = 1;
            queue[tail++] = nb;
          }
        }
      }

      const area = tail;
      const boxW = maxX - minX + 1;
      const boxH = maxY - minY + 1;
      const aspect = boxW / Math.max(1, boxH);
      const fill = area / (boxW * boxH);

      if (
        boxW >= expectedMin &&
        boxW <= expectedMax &&
        boxH >= expectedMin &&
        boxH <= expectedMax &&
        aspect >= 0.6 &&
        aspect <= 1.65 &&
        fill >= 0.56
      ) {
        const absX = x0 + sx / area;
        const absY = y0 + sy / area;
        const distCorner = Math.hypot(absX - anchorCornerX, absY - anchorCornerY);
        const cornerBonus = 1 / (1 + distCorner / Math.max(w, h));
        const score = area * fill * cornerBonus;
        if (!best || score > best.score) {
          best = { x: absX, y: absY, score };
        }
      }
    }
  }

  return best;
}

function validateQuad(
  tl: Point2D,
  tr: Point2D,
  bl: Point2D,
  br: Point2D,
  w: number,
  h: number
): boolean {
  if (tl.x >= tr.x || bl.x >= br.x || tl.y >= bl.y || tr.y >= br.y) {
    return false;
  }
  const topW = Math.hypot(tr.x - tl.x, tr.y - tl.y);
  const botW = Math.hypot(br.x - bl.x, br.y - bl.y);
  const leftH = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  const rightH = Math.hypot(br.x - tr.x, br.y - tr.y);

  if (topW < w * 0.32 || botW < w * 0.32) return false;
  if (leftH < h * 0.4 || rightH < h * 0.4) return false;

  const wRatio = topW / botW;
  const hRatio = leftH / rightH;
  if (wRatio < 0.68 || wRatio > 1.47 || hRatio < 0.68 || hRatio > 1.47) {
    return false;
  }

  const avgW = (topW + botW) / 2;
  const avgH = (leftH + rightH) / 2;
  const sheetAspect = avgW / avgH;
  // Canonical sheet fiducial rectangle is 1000 / 1400 ≈ 0.714
  return sheetAspect >= 0.48 && sheetAspect <= 0.98;
}

function scoreBubble(
  warped: Float32Array,
  cx: number,
  cy: number
): number {
  const bgs: number[] = [];
  for (let dy = -13; dy <= 13; dy += 2) {
    for (let dx = -13; dx <= 13; dx += 2) {
      const d2 = dx * dx + dy * dy;
      if (d2 >= 49 && d2 <= 196) {
        const x = Math.round(cx + dx);
        const y = Math.round(cy + dy);
        if (x >= 0 && x < CANON_W && y >= 0 && y < CANON_H) {
          bgs.push(warped[y * CANON_W + x]);
        }
      }
    }
  }
  bgs.sort((a, b) => a - b);
  const bg = bgs[Math.floor(bgs.length * 0.78)] ?? 220;

  let best = -1;
  for (let oy = -2; oy <= 2; oy++) {
    for (let ox = -2; ox <= 2; ox++) {
      let sum = 0;
      let cnt = 0;
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          if (dx * dx + dy * dy <= 16) {
            const x = Math.round(cx + ox + dx);
            const y = Math.round(cy + oy + dy);
            if (x >= 0 && x < CANON_W && y >= 0 && y < CANON_H) {
              sum += warped[y * CANON_W + x];
              cnt++;
            }
          }
        }
      }
      const inner = sum / Math.max(1, cnt);
      const score = (bg - inner) / Math.max(40, bg);
      if (score > best) best = score;
    }
  }
  return best;
}

export function runOmrOnJpeg(jpegBuffer: Buffer): OmrScanResult | null {
  let raw: jpeg.UintArrRet;
  try {
    raw = jpeg.decode(jpegBuffer, { useTArray: true });
  } catch {
    return null;
  }

  const w = raw.width;
  const h = raw.height;
  if (w < 300 || h < 400) return null;

  const gray = new Float32Array(w * h);
  const data = raw.data;
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    gray[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  }

  const tl = findCornerMarker(gray, w, h, 0.0, 0.28, 0.0, 0.28, 0, 0);
  const tr = findCornerMarker(gray, w, h, 0.72, 1.0, 0.0, 0.28, w, 0);
  const bl = findCornerMarker(gray, w, h, 0.0, 0.28, 0.72, 1.0, 0, h);
  const br = findCornerMarker(gray, w, h, 0.72, 1.0, 0.72, 1.0, w, h);

  if (!tl || !tr || !bl || !br) return null;
  if (!validateQuad(tl, tr, bl, br, w, h)) return null;

  const H = solveHomography(
    [
      [0, 0],
      [CANON_W, 0],
      [0, CANON_H],
      [CANON_W, CANON_H],
    ],
    [
      [tl.x, tl.y],
      [tr.x, tr.y],
      [bl.x, bl.y],
      [br.x, br.y],
    ]
  );
  if (!H) return null;

  // Warp grayscale to canonical 1000 x 1400 sheet using bilinear interpolation
  const warped = new Float32Array(CANON_W * CANON_H);
  for (let v = 0; v < CANON_H; v++) {
    for (let u = 0; u < CANON_W; u++) {
      const pt = applyH(H, u, v);
      const ix = Math.floor(pt.x);
      const iy = Math.floor(pt.y);
      if (ix >= 0 && ix + 1 < w && iy >= 0 && iy + 1 < h) {
        const fx = pt.x - ix;
        const fy = pt.y - iy;
        const idx = iy * w + ix;
        warped[v * CANON_W + u] =
          (gray[idx] * (1 - fx) + gray[idx + 1] * fx) * (1 - fy) +
          (gray[idx + w] * (1 - fx) + gray[idx + w + 1] * fx) * fy;
      } else {
        warped[v * CANON_W + u] = 255;
      }
    }
  }

  // Sanity check: top-left fiducial center should be dark vs white paper inside header
  const cornerDark = warped[0];
  const paperLight = warped[40 * CANON_W + 40];
  if (paperLight - cornerDark < 45) return null;

  const toNormBox = (
    u0: number,
    v0: number,
    u1: number,
    v1: number
  ): BoundingBox => {
    const pts = [
      applyH(H, u0, v0),
      applyH(H, u1, v0),
      applyH(H, u0, v1),
      applyH(H, u1, v1),
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return {
      ymin: round1(clamp((minY / h) * 1000, 0, 1000)),
      xmin: round1(clamp((minX / w) * 1000, 0, 1000)),
      ymax: round1(clamp((maxY / h) * 1000, 0, 1000)),
      xmax: round1(clamp((maxX / w) * 1000, 0, 1000)),
    };
  };

  const toNormDot = (cu: number, cv: number): BubbleDot => {
    const center = applyH(H, cu, cv);
    const leftPt = applyH(H, cu - 5.4, cv);
    const rightPt = applyH(H, cu + 5.4, cv);
    const rPx = Math.hypot(rightPt.x - leftPt.x, rightPt.y - leftPt.y) / 2;
    return {
      cx: round1(clamp((center.x / w) * 1000, 0, 1000)),
      cy: round1(clamp((center.y / h) * 1000, 0, 1000)),
      r: round1(clamp((rPx / w) * 1000, 2.8, 6.2)),
    };
  };

  // --- 8. Mã đề thi (3 cột chuẩn, hoặc 4 cột nếu tô cột 4) ---
  let examCode = "";
  for (let col = 0; col < 4; col++) {
    const cx = 894 + col * 22;
    let bestD = -1;
    let bestS = BUBBLE_FILL_THRESHOLD;
    for (let digit = 0; digit < 10; digit++) {
      const s = scoreBubble(warped, cx, 146 + digit * 24);
      if (s > bestS) {
        bestS = s;
        bestD = digit;
      }
    }
    if (bestD >= 0) {
      examCode += String(bestD);
    } else if (col < 3) {
      examCode += "?";
    }
  }
  // Nếu cột 1..3 đều rõ ràng và cột 4 không tô -> giữ 3 chữ số; nếu toàn '?' thì rỗng
  if (/^\?+$/.test(examCode)) examCode = "";

  // --- Phần I: 18 câu (Câu 1-10 cột 1, Câu 11-18 cột 2) ---
  const p1Letters = ["A", "B", "C", "D"] as const;
  const part1: StudentExtraction["part1"] = [];
  for (let q = 0; q < 18; q++) {
    const xs = q < 10 ? [80, 123, 166, 209] : [321, 364, 407, 450];
    const cy = 520 + (q < 10 ? q : q - 10) * 24.78;
    const chosen: string[] = [];
    for (let opt = 0; opt < 4; opt++) {
      if (scoreBubble(warped, xs[opt], cy) >= BUBBLE_FILL_THRESHOLD) {
        chosen.push(p1Letters[opt]);
      }
    }
    let answer: string | null = null;
    if (chosen.length === 1) answer = chosen[0];
    else if (chosen.length >= 2) answer = chosen.join(",");

    part1.push({
      answer,
      box: toNormBox(xs[0] - 11, cy - 10, xs[3] + 11, cy + 10),
    });
  }

  // --- Phần II: 4 câu Đúng/Sai, mỗi câu 4 ý a,b,c,d ---
  const p2Blocks: [number, number][] = [
    [80, 123],
    [166, 209],
    [320, 363],
    [405, 448],
  ];
  const subKeys: Part2SubKey[] = ["a", "b", "c", "d"];
  const part2: StudentExtraction["part2"] = [];

  for (let q = 0; q < 4; q++) {
    const [xD, xS] = p2Blocks[q];
    const subBoxes: Partial<Record<Part2SubKey, BoundingBox>> = {};
    const subDots: Partial<Record<Part2SubKey, BubbleDot>> = {};
    const vals: Record<Part2SubKey, Part2StudentAnswer> = {
      a: null,
      b: null,
      c: null,
      d: null,
    };

    for (let r = 0; r < 4; r++) {
      const sub = subKeys[r];
      const cy = 866 + r * 24.5;
      const sD = scoreBubble(warped, xD, cy);
      const sS = scoreBubble(warped, xS, cy);
      const onD = sD >= BUBBLE_FILL_THRESHOLD;
      const onS = sS >= BUBBLE_FILL_THRESHOLD;

      let val: Part2StudentAnswer = null;
      let chosenChoice: Part2Choice | null = null;
      if (onD && onS) {
        val = "MULTI";
      } else if (onD) {
        val = "D";
        chosenChoice = "D";
      } else if (onS) {
        val = "S";
        chosenChoice = "S";
      }
      vals[sub] = val;
      subBoxes[sub] = toNormBox(xD - 11, cy - 10, xS + 11, cy + 10);
      if (chosenChoice) {
        subDots[sub] = toNormDot(chosenChoice === "D" ? xD : xS, cy);
      }
    }

    part2.push({
      ...vals,
      box: toNormBox(xD - 11, 866 - 11, xS + 11, 866 + 3 * 24.5 + 11),
      subBoxes,
      subDots,
    });
  }

  // --- Phần III: 6 câu trả lời ngắn (4 cột con x 12 hàng) ---
  const rowChars = ["-", ",", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
  const part3: StudentExtraction["part3"] = [];
  for (let q = 0; q < 6; q++) {
    const xStart = 75.5 + q * 152.5;
    let ans = "";
    for (let sc = 0; sc < 4; sc++) {
      const cx = xStart + sc * 25.5;
      const picked: string[] = [];
      for (let r = 0; r < 12; r++) {
        if (r === 0 && sc > 0) continue; // Hàng '-' chỉ có ở cột 1
        if (r === 1 && (sc === 0 || sc === 3)) continue; // Hàng ',' chỉ có ở cột 2,3
        if (
          scoreBubble(warped, cx, 1048 + r * 27.45) >= BUBBLE_FILL_THRESHOLD
        ) {
          picked.push(rowChars[r]);
        }
      }
      if (picked.length > 1) {
        ans = "MULTI";
        break;
      }
      if (picked.length === 1) {
        ans += picked[0];
      }
    }

    part3.push({
      answer: ans,
      box: toNormBox(xStart - 10, 1030, xStart + 3 * 25.5 + 10, 1048 + 11 * 27.45 + 10),
    });
  }

  // --- Crop vùng '4. Họ và tên thí sinh:' (u=250..670, v=255..325) sang JPEG 630x105 ---
  const srcX0 = 250;
  const srcY0 = 255;
  const srcW = 420;
  const srcH = 70;
  const cropW = 630;
  const cropH = 105;
  const cropBuf = Buffer.alloc(cropW * cropH * 4);
  for (let v = 0; v < cropH; v++) {
    for (let u = 0; u < cropW; u++) {
      const pt = applyH(H, srcX0 + (u / cropW) * srcW, srcY0 + (v / cropH) * srcH);
      const ix0 = Math.floor(pt.x);
      const iy0 = Math.floor(pt.y);
      const di = (v * cropW + u) * 4;
      if (ix0 >= 0 && ix0 + 1 < w && iy0 >= 0 && iy0 + 1 < h) {
        const fx = pt.x - ix0;
        const fy = pt.y - iy0;
        const i00 = (iy0 * w + ix0) * 4;
        const i10 = i00 + 4;
        const i01 = i00 + w * 4;
        const i11 = i01 + 4;
        for (let c = 0; c < 3; c++) {
          cropBuf[di + c] = Math.round(
            (data[i00 + c] * (1 - fx) + data[i10 + c] * fx) * (1 - fy) +
              (data[i01 + c] * (1 - fx) + data[i11 + c] * fx) * fy
          );
        }
        cropBuf[di + 3] = 255;
      } else {
        cropBuf[di] = 255;
        cropBuf[di + 1] = 255;
        cropBuf[di + 2] = 255;
        cropBuf[di + 3] = 255;
      }
    }
  }

  const encodedCrop = jpeg.encode(
    { data: cropBuf, width: cropW, height: cropH },
    90
  );

  return {
    extraction: {
      studentName: "Chưa rõ tên",
      examCode,
      part1,
      part2,
      part3,
    },
    nameCropBase64: Buffer.from(encodedCrop.data).toString("base64"),
    method: "omr",
  };
}
