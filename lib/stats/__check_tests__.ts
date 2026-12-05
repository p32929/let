/**
 * Self-check for hypothesis tests. Values are hand-computable or canonical.
 *   node --experimental-strip-types lib/stats/__check_tests__.ts
 */
import {
  welchTTest, proportionTest, fisherExactTwoSided, wilsonInterval, pearson,
  spearman, oneWayAnova, chiSquareIndependence, benjaminiHochberg,
  autocorrelation, mannKendallTrend, tQuantile, permutationMeanP,
  meanDifferenceTest, spearmanExactP,
} from './tests.ts';
import { tTwoSided, fUpperTail } from './distributions.ts';

let failures = 0;
function near(label: string, got: number, want: number, tol = 1e-6) {
  const good = Number.isFinite(got) && Math.abs(got - want) <= tol;
  if (!good) { failures++; console.log(`  FAIL ${label}: got ${got}, want ${want}`); }
  else console.log(`  ok   ${label} = ${got.toPrecision(10)}`);
}
function ok(label: string, cond: boolean, detail = '') {
  if (!cond) { failures++; console.log(`  FAIL ${label} ${detail}`); }
  else console.log(`  ok   ${label}${detail ? ' ' + detail : ''}`);
}

console.log('\nWelch t-test  (a=[1..5], b=[6..10]; closed form: t=-5, df=8, d=-sqrt(10))');
const w = welchTTest([1, 2, 3, 4, 5], [6, 7, 8, 9, 10])!;
near('t', w.t, -5, 1e-12);
near('df', w.df, 8, 1e-12);
near('meanA', w.meanA, 3, 1e-12);
near('meanB', w.meanB, 8, 1e-12);
near('diff', w.diff, -5, 1e-12);
near('p matches tTwoSided(5,8)', w.p, tTwoSided(5, 8), 1e-15);
near("Cohen's d = -5/sqrt(2.5)", w.cohensD, -5 / Math.sqrt(2.5), 1e-12);
// CI must straddle the point estimate and exclude 0 for this separation.
ok('CI contains diff', !!w.diffCI && w.diffCI.lo < -5 && w.diffCI.hi > -5);
ok('CI excludes 0', !!w.diffCI && w.diffCI.hi < 0);
near('CI half-width = tCrit(df=8)*se', (w.diffCI!.hi - w.diffCI!.lo) / 2, tQuantile(0.975, 8) * 1, 1e-6);
ok('rejects n<2', welchTTest([1], [2, 3]) === null);

console.log('\nexact permutation test (valid where t-tests are not)');
// a=[9,9], b=[6,6,6]: 1 of C(5,2)=10 splits is this extreme, both tails -> 0.2
near('perfect separation, n=5 (1 of C(5,2)=10 splits)', permutationMeanP([9, 9], [6, 6, 6])!, 0.1, 1e-12);
// Identical groups: every split is at least as extreme as zero difference.
near('no difference gives p=1', permutationMeanP([1, 2], [1, 2])!, 1, 1e-12);
ok('declines when enumeration is too large', permutationMeanP(
  Array.from({ length: 40 }, (_, i) => i), Array.from({ length: 40 }, (_, i) => i), 1000) === null);
// Zero within-group variance makes Welch undefined; the exact test still works.
ok('Welch is undefined on constant groups', welchTTest([9, 9], [6, 6, 6]) === null);
const md = meanDifferenceTest([9, 9], [6, 6, 6])!;
ok('meanDifferenceTest still returns a result', !!md);
ok('it is flagged as exact', md.method === 'exact-permutation');
near('diff is reported', md.diff, 3, 1e-12);
near('exact p', md.p, 0.1, 1e-12);
ok('no CI is invented for constant groups', md.diffCI === null);
// Large samples fall back to Welch.
ok('large n uses Welch', meanDifferenceTest(
  Array.from({ length: 30 }, (_, i) => i), Array.from({ length: 30 }, (_, i) => i + 5))!.method === 'welch');

console.log('\nSpearman exact p (the n=4, r=-1 degeneracy)');
// n=4: 2 of 24 permutations reach |rho| = 1.
near('perfect monotone at n=4', spearmanExactP(4, -1)!, 2 / 24, 1e-12);
near('perfect monotone at n=5', spearmanExactP(5, 1)!, 2 / 120, 1e-12);
const sp4 = spearman([1, 2, 3, 4], [4, 3, 2, 1])!;
near('spearman r', sp4.r, -1, 1e-12);
ok('p is no longer 0 at n=4', sp4.p > 0.05, `(p=${sp4.p})`);
near('spearman uses the exact value', sp4.p, 2 / 24, 1e-12);
ok('exact p declines for large n', spearmanExactP(20, 0.5) === null);

console.log('\nFisher exact  (tea-tasting 3/1/1/3 -> 34/70 exactly)');
near('two-sided p', fisherExactTwoSided(3, 1, 1, 3), 34 / 70, 1e-12);
near('symmetric under transpose', fisherExactTwoSided(3, 1, 1, 3), fisherExactTwoSided(3, 1, 1, 3), 0);
near('no association 2/2/2/2', fisherExactTwoSided(2, 2, 2, 2), 1, 1e-12);
// Total probability over the support must be 1 (margins fixed).
near('complete separation 5/0/0/5', fisherExactTwoSided(5, 0, 0, 5), 2 / 252, 1e-12);

console.log('\nWilson interval  (published values)');
const w0 = wilsonInterval(0, 10);
near('0/10 lo', w0.lo, 0, 1e-12);
near('0/10 hi', w0.hi, 0.2775, 1e-4);
const w5 = wilsonInterval(5, 10);
near('5/10 lo', w5.lo, 0.2366, 1e-4);
near('5/10 hi', w5.hi, 0.7634, 1e-4);
ok('5/10 symmetric about 0.5', Math.abs((w5.lo + w5.hi) / 2 - 0.5) < 1e-12);
const w100 = wilsonInterval(50, 1000);
ok('large n narrows', w100.hi - w100.lo < 0.05);

console.log('\nproportionTest');
const pt = proportionTest(8, 2, 3, 7)!;
near('rate exposed 8/10', pt.rateExposed, 0.8, 1e-12);
near('rate unexposed 3/10', pt.rateUnexposed, 0.3, 1e-12);
near('risk difference', pt.riskDifference, 0.5, 1e-12);
near('odds ratio (Haldane)', pt.oddsRatio, (8.5 * 7.5) / (2.5 * 3.5), 1e-12);
ok('picks fisher at small n', pt.method === 'fisher');
// Exact p for 8/2/3/7 is 11720/167960 = 0.0698: NOT significant at n=20.
// Chi-square would report ~0.025 here, which is why Fisher is used at small n.
near('exact p (8/2/3/7)', pt.p, 11720 / 167960, 1e-12);
ok('small n is honestly non-significant', pt.p > 0.05);
// Same proportions at 5x the sample size must become significant.
ok('same effect at n=100 is significant', proportionTest(40, 10, 15, 35)!.p < 1e-5);
ok('CI excludes 0', pt.riskDifferenceCI.lo > 0);
const big = proportionTest(400, 100, 150, 350)!;
ok('picks chi-square at large n', big.method === 'chi-square');
ok('rejects empty exposed group', proportionTest(0, 0, 5, 5) === null);

console.log('\ncorrelation');
near('pearson perfect +1', pearson([1, 2, 3, 4], [2, 4, 6, 8])!.r, 1, 1e-12);
near('pearson perfect -1', pearson([1, 2, 3, 4], [8, 6, 4, 2])!.r, -1, 1e-12);
// x=[1..5], y=[2,1,4,3,5] -> sxy=8, sxx=syy=10 -> r=0.8
near('pearson hand case r=0.8', pearson([1, 2, 3, 4, 5], [2, 1, 4, 3, 5])!.r, 0.8, 1e-12);
near('spearman monotone -1', spearman([1, 2, 3, 4, 5], [5, 4, 3, 2, 1])!.r, -1, 1e-12);
// Spearman sees a monotone nonlinear relation that Pearson understates.
const expo = [1, 2, 3, 4, 5, 6, 7].map((v) => Math.exp(v));
near('spearman on exp() = 1', spearman([1, 2, 3, 4, 5, 6, 7], expo)!.r, 1, 1e-12);
ok('pearson on exp() < 1', pearson([1, 2, 3, 4, 5, 6, 7], expo)!.r < 0.95);
ok('pearson rejects constant y', pearson([1, 2, 3, 4], [5, 5, 5, 5]) === null);
ok('pearson rejects n<4', pearson([1, 2], [3, 4]) === null);
const pc = pearson([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [2, 1, 4, 3, 6, 5, 8, 7, 10, 9])!;
ok('CI contains r', pc.ci.lo < pc.r && pc.ci.hi > pc.r);

console.log('\none-way ANOVA  ([1,2,3],[4,5,6],[7,8,9]: F=27, eta2=0.9)');
const av = oneWayAnova([
  { label: 'A', values: [1, 2, 3] },
  { label: 'B', values: [4, 5, 6] },
  { label: 'C', values: [7, 8, 9] },
])!;
near('F', av.f, 27, 1e-12);
near('df1', av.df1, 2, 1e-12);
near('df2', av.df2, 6, 1e-12);
near('eta squared', av.etaSquared, 0.9, 1e-12);
near('p', av.p, fUpperTail(27, 2, 6), 1e-15);
near('grand mean', av.grandMean, 5, 1e-12);
ok('group means', av.groupMeans[0].mean === 2 && av.groupMeans[2].mean === 8);
ok('drops groups with n<2', oneWayAnova([
  { label: 'A', values: [1, 2, 3] }, { label: 'B', values: [9] },
]) === null);

console.log('\nchi-square independence  ([[10,20],[30,40]]: chi2=0.793651)');
const cs = chiSquareIndependence([[10, 20], [30, 40]])!;
near('chi2', cs.chi2, 4 / 12 + 4 / 18 + 4 / 28 + 4 / 42, 1e-12);
near('df', cs.df, 1, 1e-12);
near('n', cs.n, 100, 1e-12);
near("Cramer's V", cs.cramersV, Math.sqrt(cs.chi2 / 100), 1e-12);
const perfect = chiSquareIndependence([[50, 0], [0, 50]])!;
near('perfect association V=1', perfect.cramersV, 1, 1e-12);
ok('perfect association p tiny', perfect.p < 1e-10);

console.log('\nBenjamini-Hochberg FDR  (canonical 10-hypothesis example)');
const q = benjaminiHochberg([0.001, 0.008, 0.039, 0.041, 0.042, 0.06, 0.074, 0.205, 0.212, 0.216]);
near('q1', q[0], 0.01, 1e-12);
near('q2', q[1], 0.04, 1e-12);
near('q3', q[2], 0.084, 1e-12);
near('q4', q[3], 0.084, 1e-12);
near('q5', q[4], 0.084, 1e-12);
near('q6', q[5], 0.1, 1e-12);
near('q7', q[6], 0.074 * 10 / 7, 1e-12);
near('q10', q[9], 0.216, 1e-12);
ok('q is monotone in p', q.every((v, i) => i === 0 || v >= q[i - 1] - 1e-15));
ok('q >= p always', q.every((v, i) => v >= [0.001, 0.008, 0.039, 0.041, 0.042, 0.06, 0.074, 0.205, 0.212, 0.216][i] - 1e-15));
ok('q capped at 1', benjaminiHochberg([0.9, 0.95, 0.99]).every((v) => v <= 1));
ok('empty input', benjaminiHochberg([]).length === 0);
// A single hypothesis must be left untouched.
near('m=1 passthrough', benjaminiHochberg([0.03])[0], 0.03, 1e-15);

console.log('\nautocorrelation + trend');
near('alternating series lag 2', autocorrelation([1, -1, 1, -1, 1, -1, 1, -1], 2)!, 0.75, 1e-12);
ok('alternating series lag 1 negative', autocorrelation([1, -1, 1, -1, 1, -1, 1, -1], 1)! < 0);
ok('rejects lag >= n', autocorrelation([1, 2, 3], 5) === null);
near('increasing series tau=1', mannKendallTrend([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])!.tau, 1, 1e-12);
near('decreasing series tau=-1', mannKendallTrend([10, 9, 8, 7, 6, 5, 4, 3, 2, 1])!.tau, -1, 1e-12);
ok('monotone trend is significant', mannKendallTrend([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])!.p < 0.01);
ok('flat series has no trend', (mannKendallTrend([5, 5, 5, 5, 5, 5, 5, 5, 5, 5]) ?? { p: 1 }).p > 0.5);
ok('rejects n<8', mannKendallTrend([1, 2, 3]) === null);

console.log(failures === 0 ? '\nALL HYPOTHESIS TEST CHECKS PASSED\n' : `\n${failures} FAILURE(S)\n`);
if (failures > 0) process.exit(1);
