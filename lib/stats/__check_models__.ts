/**
 * Self-check for models + validation.
 *   node --experimental-strip-types --import ./scripts/register-ts.mjs lib/stats/__check_models__.ts
 */
import {
  fitRidge, predictRidge, fitLogistic, predictLogistic, explain, sigmoid,
  fitMulticlass, predictMulticlass,
} from './models.ts';
import {
  regressionMetrics, classificationMetrics, rocAuc, rollingOrigin, selectLambda,
} from './validation.ts';

let failures = 0;
function near(label: string, got: number, want: number, tol = 1e-6) {
  const good = Number.isFinite(got) && Math.abs(got - want) <= tol;
  if (!good) { failures++; console.log(`  FAIL ${label}: got ${got}, want ${want}`); }
  else console.log(`  ok   ${label} = ${got.toPrecision(8)}`);
}
function ok(label: string, cond: boolean) {
  if (!cond) { failures++; console.log(`  FAIL ${label}`); } else console.log(`  ok   ${label}`);
}

// Deterministic LCG so the suite never flakes.
function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function gauss(rng: () => number) {
  const u = Math.max(1e-12, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

console.log('\nsigmoid');
near('sigmoid(0)', sigmoid(0), 0.5, 1e-15);
near('sigmoid(2) = 1/(1+e^-2)', sigmoid(2), 1 / (1 + Math.exp(-2)), 1e-15);
ok('no overflow at +1000', sigmoid(1000) === 1);
ok('no overflow at -1000', sigmoid(-1000) === 0);
near('symmetry', sigmoid(-3) + sigmoid(3), 1, 1e-15);

console.log('\nridge: exact recovery of y = 3 + 2*x1 - 1*x2 (noiseless, tiny lambda)');
const rng1 = makeRng(42);
const Xr: number[][] = [];
const yr: number[] = [];
for (let i = 0; i < 200; i++) {
  const x1 = gauss(rng1) * 2;
  const x2 = gauss(rng1);
  Xr.push([x1, x2]);
  yr.push(3 + 2 * x1 - 1 * x2);
}
const ridge = fitRidge(Xr, yr, 1e-8)!;
ok('ridge fits', !!ridge);
// Coefficients are on the standardised scale; undo to compare to the truth.
near('beta1 (raw scale)', ridge.coefficients[0] / ridge.standardiser.scales[0], 2, 1e-5);
near('beta2 (raw scale)', ridge.coefficients[1] / ridge.standardiser.scales[1], -1, 1e-5);
near('noiseless residual sd ~ 0', ridge.residualSd, 0, 1e-5);
near('prediction at [1,1]', predictRidge(ridge, [1, 1]), 3 + 2 - 1, 1e-5);
near('prediction at [0,0]', predictRidge(ridge, [0, 0]), 3, 1e-5);
near('effective df ~ 3 (2 features + intercept)', ridge.effectiveDf, 3, 1e-3);

console.log('\nridge: shrinkage and degeneracy');
const strong = fitRidge(Xr, yr, 1e6)!;
ok('large lambda shrinks coefficients toward 0',
   Math.abs(strong.coefficients[0]) < Math.abs(ridge.coefficients[0]) / 100);
near('heavily shrunk model predicts the mean', strong.intercept, yr.reduce((a, b) => a + b, 0) / yr.length, 1e-9);
ok('effective df falls with lambda', strong.effectiveDf < ridge.effectiveDf);
// A perfectly collinear duplicate column must not crash or produce NaN.
const dup = fitRidge(Xr.map(([a, b]) => [a, b, a]), yr, 0.1);
ok('survives collinear columns', !!dup && dup.coefficients.every(Number.isFinite));
// p > n must still return a usable model thanks to the penalty.
const wide = fitRidge(
  Array.from({ length: 5 }, (_, i) => Array.from({ length: 12 }, (_, j) => (i + 1) * (j + 1) % 7)),
  [1, 2, 3, 4, 5], 1
);
ok('survives p > n', !!wide && wide.coefficients.every(Number.isFinite));
ok('rejects empty input', fitRidge([], [], 1) === null);

console.log('\nridge: attribution sums exactly to the prediction');
const exR = explain(ridge, [1.5, -0.5]);
near('baseline + sum(contributions) = prediction',
     exR.linearPredictor, predictRidge(ridge, [1.5, -0.5]), 1e-12);
near('contribution sum', exR.contributions.reduce((a, c) => a + c.value, 0),
     predictRidge(ridge, [1.5, -0.5]) - ridge.intercept, 1e-12);
ok('a feature at its mean contributes nothing',
   Math.abs(explain(ridge, [ridge.standardiser.centers[0], ridge.standardiser.centers[1]])
     .contributions.reduce((a, c) => a + Math.abs(c.value), 0)) < 1e-12);

console.log('\nlogistic: recovers a known decision boundary');
const rng2 = makeRng(7);
const Xl: number[][] = [];
const yl: number[] = [];
for (let i = 0; i < 400; i++) {
  const x1 = gauss(rng2);
  const x2 = gauss(rng2);
  const eta = 0.5 + 1.8 * x1 - 1.2 * x2;
  Xl.push([x1, x2]);
  yl.push(rng2() < sigmoid(eta) ? 1 : 0);
}
const logit = fitLogistic(Xl, yl, 1e-4)!;
ok('logistic fits', !!logit);
ok('logistic converged', logit.diagnostics.converged);
near('beta1 (raw scale)', logit.coefficients[0] / logit.standardiser.scales[0], 1.8, 0.35);
near('beta2 (raw scale)', logit.coefficients[1] / logit.standardiser.scales[1], -1.2, 0.35);
ok('probabilities in [0,1]', Xl.every((r) => {
  const p = predictLogistic(logit, r);
  return p >= 0 && p <= 1;
}));
ok('x1 up => probability up', predictLogistic(logit, [2, 0]) > predictLogistic(logit, [-2, 0]));
ok('x2 up => probability down', predictLogistic(logit, [0, 2]) < predictLogistic(logit, [0, -2]));

console.log('\nlogistic: separable data must not diverge (the damping test)');
const Xs = Array.from({ length: 40 }, (_, i) => [i < 20 ? -1 - i * 0.1 : 1 + (i - 20) * 0.1]);
const ys = Array.from({ length: 40 }, (_, i) => (i < 20 ? 0 : 1));
const sep = fitLogistic(Xs, ys, 1e-3)!;
ok('separable fit returns a model', !!sep);
ok('coefficients stay finite', sep.coefficients.every(Number.isFinite) && Number.isFinite(sep.intercept));
ok('separable fit still ranks correctly', predictLogistic(sep, [3]) > predictLogistic(sep, [-3]));
// All-one-class target: must not produce NaN.
const degenerate = fitLogistic(Xs, new Array(40).fill(1), 1e-3)!;
ok('all-positive target stays finite',
   !!degenerate && Number.isFinite(degenerate.intercept) && predictLogistic(degenerate, [0]) > 0.5);

console.log('\nlogistic: attribution is exact on the logit scale');
const exL = explain(logit, [1.1, -0.4]);
near('sigmoid(linear predictor) = predicted probability',
     sigmoid(exL.linearPredictor), predictLogistic(logit, [1.1, -0.4]), 1e-12);
near('contributions sum to eta - intercept',
     exL.contributions.reduce((a, c) => a + c.value, 0), exL.linearPredictor - logit.intercept, 1e-12);

console.log('\nmulticlass');
const labels = Array.from({ length: 90 }, (_, i) => (i % 3 === 0 ? 'a' : i % 3 === 1 ? 'b' : 'c'));
const Xm = labels.map((l) => [l === 'a' ? 1 : 0, l === 'b' ? 1 : 0]);
const mc = fitMulticlass(Xm, labels, ['a', 'b', 'c'], 1e-3)!;
ok('multiclass fits', !!mc);
const predA = predictMulticlass(mc, [1, 0]);
ok('recovers class a', predA[0].label === 'a');
near('probabilities normalise to 1', predA.reduce((s, p) => s + p.probability, 0), 1, 1e-9);
ok('recovers class b', predictMulticlass(mc, [0, 1])[0].label === 'b');
ok('recovers class c', predictMulticlass(mc, [0, 0])[0].label === 'c');
ok('rejects single class', fitMulticlass(Xm, labels, ['a'], 1e-3) === null);

console.log('\nROC AUC');
near('perfect separation', rocAuc([0, 0, 1, 1], [0.1, 0.2, 0.8, 0.9]), 1, 1e-12);
near('perfectly wrong', rocAuc([1, 1, 0, 0], [0.1, 0.2, 0.8, 0.9]), 0, 1e-12);
near('all ties = 0.5', rocAuc([0, 1, 0, 1], [0.5, 0.5, 0.5, 0.5]), 0.5, 1e-12);
near('one class absent = 0.5', rocAuc([1, 1, 1], [0.1, 0.5, 0.9]), 0.5, 1e-12);
// 1 pos, 2 neg, pos beats one and ties the other -> (1 + 0.5)/2 = 0.75
near('tie credited 0.5', rocAuc([1, 0, 0], [0.5, 0.4, 0.5]), 0.75, 1e-12);

console.log('\nmetrics');
const rm = regressionMetrics([1, 2, 3, 4], [1, 2, 3, 4], [2.5, 2.5, 2.5, 2.5])!;
near('perfect model MAE 0', rm.mae, 0, 1e-12);
near('perfect model skill 1', rm.skill, 1, 1e-12);
near('perfect model correlation 1', rm.correlation, 1, 1e-12);
const rmBad = regressionMetrics([1, 2, 3, 4], [4, 3, 2, 1], [2.5, 2.5, 2.5, 2.5])!;
ok('anti-correlated model has negative skill', rmBad.skill < 0);
near('baseline-equal model has skill 0',
     regressionMetrics([1, 2, 3, 4], [2.5, 2.5, 2.5, 2.5], [2.5, 2.5, 2.5, 2.5])!.skill, 0, 1e-12);

const cm = classificationMetrics([1, 1, 0, 0], [0.9, 0.8, 0.2, 0.1], [0.5, 0.5, 0.5, 0.5])!;
near('brier', cm.brier, (0.01 + 0.04 + 0.04 + 0.01) / 4, 1e-12);
near('baseline brier = 0.25', cm.baselineBrier, 0.25, 1e-12);
near('auc = 1', cm.auc, 1, 1e-12);
near('accuracy = 1', cm.accuracy, 1, 1e-12);
ok('skill positive', cm.skill > 0.8);
const cmBad = classificationMetrics([1, 1, 0, 0], [0.1, 0.2, 0.8, 0.9], [0.5, 0.5, 0.5, 0.5])!;
ok('inverted forecast has negative skill', cmBad.skill < 0);
near('inverted forecast auc = 0', cmBad.auc, 0, 1e-12);

console.log('\nrolling origin');
const ro = rollingOrigin(10, 3, (trainEnd, t) =>
  trainEnd < 8 ? { predicted: t, actual: t, baseline: 0 } : null);
ok('respects minTrain', ro.points[0].index === 3);
ok('evaluates t=3..7', ro.points.length === 5);
ok('counts skips instead of hiding them', ro.skipped === 2);
ok('never evaluates index 0', ro.points.every((p) => p.index >= 3));

const sel = selectLambda([0.1, 1, 10], (l) => (l === 1 ? 5 : 1));
near('selects best-scoring lambda', sel.lambda, 1, 1e-12);
ok('ignores null scores', selectLambda([0.1, 1], (l) => (l === 1 ? null : 2)).lambda === 0.1);

console.log('\nend-to-end: rolling-origin skill on a real weekly signal');
// Target depends on day-of-week only. A model given day-of-week dummies must
// beat the mean baseline out of sample; one given pure noise must not.
const rng3 = makeRng(99);
const n = 120;
const dow = Array.from({ length: n }, (_, i) => i % 7);
const target = dow.map((d) => (d === 5 || d === 6 ? 8 : 3) + gauss(rng3) * 0.4);
const noise = Array.from({ length: n }, () => [gauss(rng3), gauss(rng3)]);
const dowFeatures = dow.map((d) => Array.from({ length: 6 }, (_, k) => (d === k + 1 ? 1 : 0)));

function backtest(features: number[][]): number {
  const actual: number[] = [], pred: number[] = [], base: number[] = [];
  const r = rollingOrigin(n, 30, (trainEnd, t) => {
    const m = fitRidge(features.slice(0, trainEnd), target.slice(0, trainEnd), 1);
    if (!m) return null;
    const mu = target.slice(0, trainEnd).reduce((a, b) => a + b, 0) / trainEnd;
    return { predicted: predictRidge(m, features[t]), actual: target[t], baseline: mu };
  });
  for (const p of r.points) { actual.push(p.actual); pred.push(p.predicted); base.push(p.baseline); }
  return regressionMetrics(actual, pred, base)!.skill;
}
const skillReal = backtest(dowFeatures);
const skillNoise = backtest(noise);
console.log(`  day-of-week features skill = ${skillReal.toFixed(4)}`);
console.log(`  pure-noise features skill  = ${skillNoise.toFixed(4)}`);
ok('real weekly signal yields high skill', skillReal > 0.85);
ok('pure noise yields ~no skill', skillNoise < 0.1);
ok('noise skill is not inflated above the real signal', skillNoise < skillReal);

console.log(failures === 0 ? '\nALL MODEL CHECKS PASSED\n' : `\n${failures} FAILURE(S)\n`);
if (failures > 0) process.exit(1);
