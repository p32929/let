/**
 * Regularised linear models with exact coefficient attribution.
 *
 * Linear models are chosen deliberately over anything fancier: the user asked
 * to see *how* a prediction was reached, and for a linear model the
 * contribution of each input is exactly coef_j * (x_j - mean_j). That is a
 * true decomposition that sums to the prediction, not a post-hoc
 * approximation. A gradient-boosted forest would predict marginally better on
 * a lot of data and would not be explainable on 40 days of it.
 *
 * Both models are fitted on standardised inputs with an unpenalised
 * intercept, so the penalty treats every feature on equal footing.
 */
import {
  choleskySolve,
  gram,
  matTvec,
  fitStandardiser,
  applyStandardiser,
  applyStandardiserRow,
  mean,
  dot,
  type Standardiser,
} from './linalg';

export interface FitDiagnostics {
  /** Ridge penalty actually used. */
  lambda: number;
  /** Rows used for fitting. */
  n: number;
  /** Features used for fitting. */
  p: number;
  converged: boolean;
  iterations: number;
}

export interface RidgeModel {
  kind: 'ridge';
  intercept: number;
  /** Coefficients on the standardised scale. */
  coefficients: number[];
  standardiser: Standardiser;
  /** Residual standard deviation, for prediction intervals. */
  residualSd: number;
  /** Effective degrees of freedom: trace(H). */
  effectiveDf: number;
  diagnostics: FitDiagnostics;
}

export interface LogisticModel {
  kind: 'logistic';
  intercept: number;
  coefficients: number[];
  standardiser: Standardiser;
  diagnostics: FitDiagnostics;
}

export function sigmoid(z: number): number {
  // Branch to avoid overflow of exp() at large |z|.
  if (z >= 0) {
    const e = Math.exp(-z);
    return 1 / (1 + e);
  }
  const e = Math.exp(z);
  return e / (1 + e);
}

/**
 * Ridge regression: minimise ||y - Xb||^2 + lambda*||b||^2 with the intercept
 * exempt from the penalty. Solved in closed form via Cholesky on the
 * standardised Gram matrix, escalating lambda if the system is ill-conditioned.
 */
export function fitRidge(X: number[][], y: number[], lambda: number): RidgeModel | null {
  const n = X.length;
  if (n === 0) return null;
  const p = X[0].length;
  if (p === 0 || y.length !== n) return null;

  const standardiser = fitStandardiser(X);
  const Z = applyStandardiser(X, standardiser);
  const yMean = mean(y);
  const yCentered = y.map((v) => v - yMean);

  const G = gram(Z);
  let lam = Math.max(lambda, 1e-8);
  let beta: number[] | null = null;
  for (let attempt = 0; attempt < 8 && !beta; attempt++) {
    const A = G.map((row, i) => row.map((v, j) => (i === j ? v + lam : v)));
    beta = choleskySolve(A, matTvec(Z, yCentered));
    if (!beta) lam *= 10;
  }
  if (!beta) return null;

  // Residuals and effective degrees of freedom trace(Z (ZᵀZ+lam I)^-1 Zᵀ).
  let sse = 0;
  for (let i = 0; i < n; i++) {
    const r = yCentered[i] - dot(Z[i], beta);
    sse += r * r;
  }

  // trace(H) where H = Z (ZᵀZ + lam I)^-1 Zᵀ. Since trace(H) = trace(A^-1 G),
  // the j-th diagonal entry is the full inner product of A^-1's j-th column
  // with G's j-th row -- not G_jj * A^-1_jj, which would understate it.
  const A = G.map((row, i) => row.map((v, j) => (i === j ? v + lam : v)));
  let effectiveDf = 1; // the intercept, which is never penalised
  for (let j = 0; j < p; j++) {
    const e = new Array(p).fill(0);
    e[j] = 1;
    const col = choleskySolve(A, e);
    if (col) effectiveDf += dot(col, G[j]);
  }

  const dfResidual = Math.max(1, n - effectiveDf);
  return {
    kind: 'ridge',
    intercept: yMean,
    coefficients: beta,
    standardiser,
    residualSd: Math.sqrt(sse / dfResidual),
    effectiveDf,
    diagnostics: { lambda: lam, n, p, converged: true, iterations: 1 },
  };
}

export function predictRidge(model: RidgeModel, row: number[]): number {
  const z = applyStandardiserRow(row, model.standardiser);
  return model.intercept + dot(z, model.coefficients);
}

/**
 * L2-penalised logistic regression by damped Newton-Raphson (IRLS with step
 * halving). Step halving matters: habit data is frequently separable on some
 * feature, and undamped Newton diverges to infinite coefficients there.
 */
export function fitLogistic(
  X: number[][],
  y: number[],
  lambda: number,
  maxIter = 60
): LogisticModel | null {
  const n = X.length;
  if (n === 0) return null;
  const p = X[0].length;
  if (p === 0 || y.length !== n) return null;

  const standardiser = fitStandardiser(X);
  const Z = applyStandardiser(X, standardiser);
  const lam = Math.max(lambda, 1e-6);

  // Parameter vector is [intercept, ...coefficients].
  const base = mean(y);
  const clamped = Math.min(0.999, Math.max(0.001, base));
  let theta = new Array(p + 1).fill(0);
  theta[0] = Math.log(clamped / (1 - clamped));

  const negLogLik = (th: number[]): number => {
    let ll = 0;
    for (let i = 0; i < n; i++) {
      const eta = th[0] + dot(Z[i], th.slice(1));
      // log(1+exp(eta)) computed stably.
      const softplus = eta > 0 ? eta + Math.log1p(Math.exp(-eta)) : Math.log1p(Math.exp(eta));
      ll += y[i] * eta - softplus;
    }
    let pen = 0;
    for (let j = 1; j <= p; j++) pen += th[j] * th[j];
    return -ll + 0.5 * lam * pen;
  };

  let current = negLogLik(theta);
  let converged = false;
  let iterations = 0;

  for (let iter = 0; iter < maxIter; iter++) {
    iterations = iter + 1;

    // Gradient and Hessian of the penalised negative log-likelihood.
    const grad = new Array(p + 1).fill(0);
    const H: number[][] = Array.from({ length: p + 1 }, () => new Array(p + 1).fill(0));

    for (let i = 0; i < n; i++) {
      const row = Z[i];
      const eta = theta[0] + dot(row, theta.slice(1));
      const mu = sigmoid(eta);
      const resid = mu - y[i];
      // Floor the weight so the Hessian stays positive definite at saturation.
      const wgt = Math.max(mu * (1 - mu), 1e-10);

      grad[0] += resid;
      for (let a = 0; a < p; a++) grad[a + 1] += resid * row[a];

      H[0][0] += wgt;
      for (let a = 0; a < p; a++) {
        const wa = wgt * row[a];
        H[0][a + 1] += wa;
        H[a + 1][0] += wa;
        for (let b = a; b < p; b++) {
          const v = wa * row[b];
          H[a + 1][b + 1] += v;
          if (b !== a) H[b + 1][a + 1] += v;
        }
      }
    }
    for (let j = 1; j <= p; j++) {
      grad[j] += lam * theta[j];
      H[j][j] += lam;
    }

    let step = choleskySolve(H, grad);
    if (!step) {
      // Escalate the ridge on the Hessian until it factorises.
      let extra = 1e-6;
      for (let k = 0; k < 10 && !step; k++) {
        const Hr = H.map((r, i) => r.map((v, j) => (i === j ? v + extra : v)));
        step = choleskySolve(Hr, grad);
        extra *= 10;
      }
      if (!step) break;
    }

    // Damped update: halve the step until the objective actually decreases.
    let accepted = false;
    let scale = 1;
    for (let halving = 0; halving < 25; halving++) {
      const candidate = theta.map((v, j) => v - scale * step[j]);
      if (candidate.every(Number.isFinite)) {
        const value = negLogLik(candidate);
        if (Number.isFinite(value) && value <= current + 1e-12) {
          const delta = current - value;
          theta = candidate;
          current = value;
          accepted = true;
          if (delta < 1e-10) converged = true;
          break;
        }
      }
      scale /= 2;
    }
    if (!accepted) {
      converged = true;
      break;
    }

    let gradNorm = 0;
    for (const g of grad) gradNorm += g * g;
    if (Math.sqrt(gradNorm) < 1e-8) {
      converged = true;
      break;
    }
    if (converged) break;
  }

  return {
    kind: 'logistic',
    intercept: theta[0],
    coefficients: theta.slice(1),
    standardiser,
    diagnostics: { lambda: lam, n, p, converged, iterations },
  };
}

/** Predicted probability for one row of raw (unstandardised) features. */
export function predictLogistic(model: LogisticModel, row: number[]): number {
  const z = applyStandardiserRow(row, model.standardiser);
  return sigmoid(model.intercept + dot(z, model.coefficients));
}

export interface Contribution {
  index: number;
  /** coef_j * z_j , additive on the model's linear scale. */
  value: number;
  /** The standardised feature value, i.e. how unusual today is on this input. */
  z: number;
  /** The raw feature value, for display. */
  raw: number;
  coefficient: number;
}

/**
 * Exact additive decomposition of a single prediction.
 *
 * For both model families the linear predictor is
 * eta = intercept + sum_j coef_j * z_j
 * so the returned contributions sum exactly to (eta - intercept). This is the
 * attribution shown to the user; it is arithmetic, not an approximation.
 */
export function explain(
  model: RidgeModel | LogisticModel,
  row: number[]
): { baseline: number; contributions: Contribution[]; linearPredictor: number } {
  const z = applyStandardiserRow(row, model.standardiser);
  const contributions: Contribution[] = model.coefficients.map((coefficient, index) => ({
    index,
    value: coefficient * z[index],
    z: z[index],
    raw: row[index],
    coefficient,
  }));
  let sum = 0;
  for (const c of contributions) sum += c.value;
  return {
    baseline: model.intercept,
    contributions,
    linearPredictor: model.intercept + sum,
  };
}

/**
 * One-vs-rest multinomial classifier for string-valued events.
 * Probabilities are normalised across the per-class logistic outputs.
 */
export interface MulticlassModel {
  kind: 'multiclass';
  classes: string[];
  models: LogisticModel[];
}

export function fitMulticlass(
  X: number[][],
  labels: string[],
  classes: string[],
  lambda: number
): MulticlassModel | null {
  if (classes.length < 2) return null;
  const models: LogisticModel[] = [];
  for (const c of classes) {
    const y = labels.map((l) => (l === c ? 1 : 0));
    const m = fitLogistic(X, y, lambda);
    if (!m) return null;
    models.push(m);
  }
  return { kind: 'multiclass', classes, models };
}

export function predictMulticlass(
  model: MulticlassModel,
  row: number[]
): { label: string; probability: number }[] {
  const raw = model.models.map((m) => predictLogistic(m, row));
  const total = raw.reduce((a, b) => a + b, 0);
  const probs = total > 1e-12 ? raw.map((v) => v / total) : raw.map(() => 1 / raw.length);
  return model.classes
    .map((label, i) => ({ label, probability: probs[i] }))
    .sort((a, b) => b.probability - a.probability);
}
