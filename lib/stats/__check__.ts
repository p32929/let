/**
 * Self-check for the statistics core. Run with:
 *   node --experimental-strip-types lib/stats/__check__.ts
 * Every assertion is a published critical value or a closed-form result.
 */
import {
  logGamma, incBeta, incGammaP, normalCdf, normalQuantile, tTwoSided, tCdf,
  chi2UpperTail, fUpperTail, erf, tCritical,
} from './distributions.ts';
import {
  cholesky, choleskySolve, spdInverse, gram, matTvec, rank, variance, stdDev,
  median, quantile, fitStandardiser, applyStandardiser,
} from './linalg.ts';

let failures = 0;
function near(label: string, got: number, want: number, tol = 1e-6) {
  const ok = Number.isFinite(got) && Math.abs(got - want) <= tol;
  if (!ok) { failures++; console.log(`  FAIL ${label}: got ${got}, want ${want} (tol ${tol})`); }
  else console.log(`  ok   ${label} = ${got.toPrecision(10)}`);
}
function ok(label: string, cond: boolean) {
  if (!cond) { failures++; console.log(`  FAIL ${label}`); } else console.log(`  ok   ${label}`);
}

console.log('\nlogGamma / incomplete functions');
near('logGamma(5) = log 24', logGamma(5), Math.log(24), 1e-9);
near('logGamma(0.5) = log sqrt(pi)', logGamma(0.5), Math.log(Math.sqrt(Math.PI)), 1e-9);
near('logGamma(10) = log 362880', logGamma(10), Math.log(362880), 1e-8);
// Beta(2,3) CDF at 0.5 integrates in closed form to 11/16.
near('incBeta(2,3,0.5) = 0.6875', incBeta(2, 3, 0.5), 0.6875, 1e-10);
near('incBeta(0.5,0.5,0.5) = 0.5', incBeta(0.5, 0.5, 0.5), 0.5, 1e-10);
// P(1,x) = 1 - e^-x
near('incGammaP(1,2) = 1-e^-2', incGammaP(1, 2), 1 - Math.exp(-2), 1e-12);
near('incGammaP(3,0.5)', incGammaP(3, 0.5), 1 - Math.exp(-0.5) * (1 + 0.5 + 0.125), 1e-12);
near('erf(1)', erf(1), 0.8427007929, 1e-9);
near('erf(-0.5)', erf(-0.5), -0.5204998778, 1e-9);

console.log('\nnormal distribution');
near('normalCdf(0)', normalCdf(0), 0.5, 1e-12);
near('normalCdf(1.96)', normalCdf(1.96), 0.9750021049, 1e-9);
near('normalCdf(-2.5758293)', normalCdf(-2.5758293035), 0.005, 1e-9);
near('normalQuantile(0.975)', normalQuantile(0.975), 1.9599639845, 1e-9);
near('normalQuantile(0.005)', normalQuantile(0.005), -2.5758293035, 1e-8);
near('probit roundtrip', normalQuantile(normalCdf(0.7321)), 0.7321, 1e-9);

console.log('\nStudent t  (two-sided p at published 5% critical values)');
near('t=12.706, df=1', tTwoSided(12.7062047362, 1), 0.05, 1e-8);
near('t=2.228,  df=10', tTwoSided(2.2281388519, 10), 0.05, 1e-8);
near('t=2.042,  df=30', tTwoSided(2.0422724563, 30), 0.05, 1e-8);
near('t=1.984,  df=100', tTwoSided(1.9839715185, 100), 0.05, 1e-8);
near('t=3.169,  df=10 (1%)', tTwoSided(3.1692726726, 10), 0.01, 1e-8);
near('tCdf(0, df=7)', tCdf(0, 7), 0.5, 1e-12);
near('tCritical(0.05, 10)', tCritical(0.05, 10), 2.2281388519, 1e-7);

console.log('\nchi-square  (upper tail at published 5% critical values)');
near('x=3.8415, df=1', chi2UpperTail(3.8414588207, 1), 0.05, 1e-8);
near('x=5.9915, df=2', chi2UpperTail(5.9914645471, 2), 0.05, 1e-8);
near('x=12.5916, df=6', chi2UpperTail(12.5915872437, 6), 0.05, 1e-8);
near('x=16.9190, df=9', chi2UpperTail(16.9189776046, 9), 0.05, 1e-8);
near('x=6.6349, df=1 (1%)', chi2UpperTail(6.6348966011, 1), 0.01, 1e-8);

console.log('\nF distribution  (upper tail at published 5% critical values)');
near('F=4.9646, df=(1,10)', fUpperTail(4.9646027437, 1, 10), 0.05, 1e-8);
near('F=2.5990, df=(6,20)', fUpperTail(2.5990, 6, 20), 0.05, 1e-5);
near('F=2.9223, df=(3,30)', fUpperTail(2.9223, 3, 30), 0.05, 1e-5);
near('F=2.9782, df=(10,10)', fUpperTail(2.9782, 10, 10), 0.05, 1e-5);
near('F=5.7861, df=(2,5)', fUpperTail(5.7861, 2, 5), 0.05, 1e-5);
// F(1,df) upper tail must equal the two-sided t p-value at the same t^2.
near('F(1,25) vs t(25) identity', fUpperTail(2.06 ** 2, 1, 25), tTwoSided(2.06, 25), 1e-12);
// d1*F converges to chi2(d1) as d2 -> infinity.
near('F(3,1e7) -> chi2(3)', fUpperTail(2, 3, 1e7), chi2UpperTail(6, 3), 1e-6);

console.log('\nlinear algebra');
const A = [[4, 2, 0], [2, 5, 1], [0, 1, 3]];
const L = cholesky(A)!;
ok('cholesky returns L', !!L);
// Reconstruct A from L Lᵀ.
let maxErr = 0;
for (let i = 0; i < 3; i++)
  for (let j = 0; j < 3; j++) {
    let s = 0;
    for (let k = 0; k < 3; k++) s += L[i][k] * L[j][k];
    maxErr = Math.max(maxErr, Math.abs(s - A[i][j]));
  }
near('L Lt reconstructs A', maxErr, 0, 1e-12);
ok('cholesky rejects non-SPD', cholesky([[1, 2], [2, 1]]) === null);

const x = choleskySolve(A, [6, 13, 10])!;
// Verify by multiplying back rather than hardcoding the solution.
for (let i = 0; i < 3; i++) {
  let s = 0;
  for (let j = 0; j < 3; j++) s += A[i][j] * x[j];
  near(`A x = b row ${i}`, s, [6, 13, 10][i], 1e-10);
}
const Ainv = spdInverse(A)!;
let idErr = 0;
for (let i = 0; i < 3; i++)
  for (let j = 0; j < 3; j++) {
    let s = 0;
    for (let k = 0; k < 3; k++) s += A[i][k] * Ainv[k][j];
    idErr = Math.max(idErr, Math.abs(s - (i === j ? 1 : 0)));
  }
near('A A^-1 = I', idErr, 0, 1e-10);

const X = [[1, 2], [1, 3], [1, 5]];
const G = gram(X);
near('gram[0][0] = n', G[0][0], 3, 1e-12);
near('gram[0][1] = sum x', G[0][1], 10, 1e-12);
near('gram[1][1] = sum x^2', G[1][1], 4 + 9 + 25, 1e-12);
ok('gram symmetric', G[0][1] === G[1][0]);
const Xty = matTvec(X, [1, 1, 1]);
near('Xt y', Xty[1], 10, 1e-12);

console.log('\ndescriptive statistics');
near('variance([2,4,4,4,5,5,7,9]) sample', variance([2, 4, 4, 4, 5, 5, 7, 9]), 32 / 7, 1e-12);
near('stdDev matches sqrt(var)', stdDev([1, 2, 3, 4]), Math.sqrt(5 / 3), 1e-12);
near('median odd', median([3, 1, 2]), 2, 1e-12);
near('median even', median([4, 1, 3, 2]), 2.5, 1e-12);
near('quantile 0.5 = median', quantile([1, 2, 3, 4, 5], 0.5), 3, 1e-12);
near('quantile 0.25 interpolated', quantile([1, 2, 3, 4, 5], 0.25), 2, 1e-12);

const r = rank([10, 20, 20, 30]);
ok('ranks with ties averaged', r[0] === 1 && r[1] === 2.5 && r[2] === 2.5 && r[3] === 4);

const std = fitStandardiser([[1, 5], [3, 5], [5, 5]]);
near('standardiser center', std.centers[0], 3, 1e-12);
near('standardiser scale', std.scales[0], 2, 1e-12);
ok('constant column gets scale 1', std.scales[1] === 1);
const Z = applyStandardiser([[1, 5], [3, 5], [5, 5]], std);
near('z-scored col mean 0', (Z[0][0] + Z[1][0] + Z[2][0]) / 3, 0, 1e-12);
ok('constant column maps to zeros', Z[0][1] === 0 && Z[2][1] === 0);

console.log(failures === 0 ? '\nALL STATS CORE CHECKS PASSED\n' : `\n${failures} FAILURE(S)\n`);
if (failures > 0) process.exit(1);
