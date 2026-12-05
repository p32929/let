/** Small dense linear algebra. Matrices are row-major number[][]. */

/**
 * Cholesky decomposition of a symmetric positive-definite matrix.
 * Returns the lower triangular L with A = L Lᵀ, or null if A is not SPD
 * (which is how the caller learns the ridge penalty was too small).
 */
export function cholesky(A: number[][]): number[][] | null {
  const n = A.length;
  const L: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = A[i][j];
      for (let k = 0; k < j; k++) sum -= L[i][k] * L[j][k];
      if (i === j) {
        if (sum <= 0 || !Number.isFinite(sum)) return null;
        L[i][i] = Math.sqrt(sum);
      } else {
        L[i][j] = sum / L[j][j];
      }
    }
  }
  return L;
}

/** Solve A x = b for SPD A via Cholesky. Returns null if A is not SPD. */
export function choleskySolve(A: number[][], b: number[]): number[] | null {
  const L = cholesky(A);
  if (!L) return null;
  const n = A.length;

  // Forward substitution: L y = b
  const y = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    let sum = b[i];
    for (let k = 0; k < i; k++) sum -= L[i][k] * y[k];
    y[i] = sum / L[i][i];
  }

  // Back substitution: Lᵀ x = y
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = y[i];
    for (let k = i + 1; k < n; k++) sum -= L[k][i] * x[k];
    x[i] = sum / L[i][i];
  }
  return x;
}

/** Inverse of an SPD matrix via Cholesky (used for coefficient standard errors). */
export function spdInverse(A: number[][]): number[][] | null {
  const n = A.length;
  const out: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let j = 0; j < n; j++) {
    const e = new Array(n).fill(0);
    e[j] = 1;
    const col = choleskySolve(A, e);
    if (!col) return null;
    for (let i = 0; i < n; i++) out[i][j] = col[i];
  }
  return out;
}

/** XᵀX for a row-major design matrix. */
export function gram(X: number[][]): number[][] {
  const n = X.length;
  const p = n > 0 ? X[0].length : 0;
  const G: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let i = 0; i < n; i++) {
    const row = X[i];
    for (let a = 0; a < p; a++) {
      const ra = row[a];
      if (ra === 0) continue;
      for (let b = a; b < p; b++) G[a][b] += ra * row[b];
    }
  }
  for (let a = 0; a < p; a++) for (let b = 0; b < a; b++) G[a][b] = G[b][a];
  return G;
}

/** Xᵀy */
export function matTvec(X: number[][], y: number[]): number[] {
  const p = X.length > 0 ? X[0].length : 0;
  const out = new Array(p).fill(0);
  for (let i = 0; i < X.length; i++) {
    const row = X[i];
    const yi = y[i];
    if (yi === 0) continue;
    for (let a = 0; a < p; a++) out[a] += row[a] * yi;
  }
  return out;
}

export function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function mean(v: number[]): number {
  if (v.length === 0) return 0;
  let s = 0;
  for (const x of v) s += x;
  return s / v.length;
}

/** Sample variance (n-1 denominator). */
export function variance(v: number[]): number {
  if (v.length < 2) return 0;
  const m = mean(v);
  let s = 0;
  for (const x of v) s += (x - m) * (x - m);
  return s / (v.length - 1);
}

export function stdDev(v: number[]): number {
  return Math.sqrt(variance(v));
}

export function median(v: number[]): number {
  if (v.length === 0) return 0;
  const s = [...v].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function quantile(v: number[], q: number): number {
  if (v.length === 0) return 0;
  const s = [...v].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export interface Standardiser {
  centers: number[];
  scales: number[];
}

/**
 * Column-wise z-scoring. Constant columns get scale 1 so they map to all-zeros
 * and are harmlessly annihilated by the penalty rather than producing NaN.
 */
export function fitStandardiser(X: number[][]): Standardiser {
  const p = X.length > 0 ? X[0].length : 0;
  const centers = new Array(p).fill(0);
  const scales = new Array(p).fill(1);
  for (let a = 0; a < p; a++) {
    const col = X.map((r) => r[a]);
    centers[a] = mean(col);
    const sd = stdDev(col);
    scales[a] = sd > 1e-12 ? sd : 1;
  }
  return { centers, scales };
}

export function applyStandardiser(X: number[][], s: Standardiser): number[][] {
  return X.map((row) => row.map((v, a) => (v - s.centers[a]) / s.scales[a]));
}

export function applyStandardiserRow(row: number[], s: Standardiser): number[] {
  return row.map((v, a) => (v - s.centers[a]) / s.scales[a]);
}

/** Fractional ranks with ties averaged (needed for Spearman). */
export function rank(v: number[]): number[] {
  const idx = v.map((value, i) => ({ value, i })).sort((a, b) => a.value - b.value);
  const out = new Array(v.length).fill(0);
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1].value === idx[i].value) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[idx[k].i] = avg;
    i = j + 1;
  }
  return out;
}
