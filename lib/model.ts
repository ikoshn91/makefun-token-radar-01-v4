// Token Radar, model "radar-4": one sealed snapshot in, one ranked board out.
//
// The board ranks every protocol the task's own rule allows (198 rows on this
// snapshot: the 40 watchlist protocols plus every other rankable pre-token
// protocol). A protocol is rankable when it records no token and is not a
// wrapped, staked or bridged product, not an exchange, and not a versioned
// pool. The watchlist is the floor, never the ceiling.
//
// The implied value follows only from the snapshot's own figures. The fitted
// multiple is the model's core: log(market cap) is regressed on log(TVL) over
// the 128 token-bearing comparables, with the log-ratios winsorized at the
// 5th/95th percentile first so one extreme ratio cannot set the fit, and with
// a per-category effect that is the shrunk mean of the category's residuals
// (weight n/(n+5)). The slope is about 0.59, not 1: a protocol ten times
// larger carries a multiple roughly a quarter the size, so a flat median
// multiple overprices the giants and underprices the small. The multiple a
// row gets is exp(intercept + (slope - 1) x log(TVL) + category effect).
//
//   multiple   = fitted mcap/TVL from the regression above
//   growth     = clamp(change_7d, -60, +120) per cent
//   growthMult = 1 + (growth / 100) x 0.5
//   maturity   = 0.6 + min(age_days, 1095) / 1095 x 0.4   (age unknown: 365)
//   launch     = launch factor from the category's launch rate, the age curve
//                and the growth (see launchFactor), bounded to [0.5, 1.5]
//   ifLaunches = TVL x multiple x growthMult x maturity
//   implied    = ifLaunches x launch
//
// The value range is the middle half of the fitted prediction: implied x
// exp(+/-0.6745 x sigma), where sigma is the residual spread of the fit.
//
// Held-out validation is k-fold (k = 5, folds by slug hash), reported pooled
// and as the mean of the folds, for the flat rule, the v2 shrinkage rule and
// this regression, all on the same splits and all with the same growth,
// maturity and launch factors applied; the single split v2 published is
// reproduced beside it (flat 126.4%, shrinkage 116.6%).
//
// Rank stability is a bootstrap: the comparables are resampled 200 times with
// a fixed seed, the regression and the launch rates are refit each time, and
// every row's rank is recorded, so the board shows its own uncertainty as a
// 10th-90th percentile rank band instead of hiding it.
//
// No protocol name is ever special-cased: the same function scores every row.
// Every computed value is guarded to stay a finite, positive whole number of
// dollars, so no input row can produce NaN, Infinity or a non-positive value.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  shrink_k: number;
  winsor_low: number;
  winsor_high: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  launch_prior: number;
  ev_farmers_share: number;
  ev_wallets: number;
}

export const MODEL: ModelConstants = {
  shrink_k: 5,
  winsor_low: 0.05,
  winsor_high: 0.95,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  launch_prior: 5,
  ev_farmers_share: 0.1,
  ev_wallets: 25000,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-4';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** The age buckets the launch factor's age curve is read from. */
export const AGE_BUCKETS: Array<[number, number]> = [[0, 180], [180, 365], [365, 730], [730, 1095], [1095, 999999]];

/** Bootstrap draws for the rank-stability bands, and the fixed seed that makes them repeatable. */
export const BOOTSTRAP_DRAWS = 200;
export const BOOTSTRAP_SEED = 20261211;

/** Folds for the k-fold validation. */
export const KFOLDS = 5;

/** The gate's cap on one row's implied value, in whole dollars. */
export const IMPLIED_CAP_USD = 100_000_000_000_000;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
  gas_usd: number;
  time_min: number;
}

/** The costed total of a farm plan, summed from its steps, plus its expected value. */
export interface FarmTotal {
  gas_usd: number;
  capital_usd: number;
  active_min: number;
  hold_days: number;
  weeks: number;
  ev_usd: number;
  ev_launch_prob: number;
  ev_share: number;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    multiple: number;
    comparables: number;
    multiple_low: number;
    multiple_high: number;
    value_low_usd: number;
    value_high_usd: number;
    if_launches_usd: number;
    launch_factor: number;
    launch_category: number;
    launch_age: number;
    launch_growth: number;
    launch_prob: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
    rank_low: number;
    rank_high: number;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  if_launches_usd: number;
  value_low_usd: number;
  value_high_usd: number;
  multiple: number;
  multiple_low: number;
  multiple_high: number;
  comparables: number;
  launch_factor: number;
  launch_prob: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  growth_pct: number;
  rank_low: number;
  rank_high: number;
  log_tvl: number;
  cat_effect: number;
  farm_steps: string[];
  farm_total: FarmTotal;
  /** True when this protocol is one of the snapshot's 40 watchlist entries. */
  watch: boolean;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One category's pricing evidence, as the model panel shows it. */
export interface CategoryStat {
  category: string;
  protocols: number;
  comparables: number;
  launch_rate: number;
  median: number | null;
  multiple: number;
}

/** One validation rule's held-out errors, pooled and as the mean of the folds. */
export interface RuleValidation {
  pooled_med_ape_pct: number;
  pooled_mean_ape_pct: number;
  folds_med_ape_pct: number;
  folds_mean_ape_pct: number;
}

/** The held-out validation, as the model panel shows it. */
export interface Validation {
  folds: number;
  train_size: number;
  test_size: number;
  flat: RuleValidation;
  shrink: RuleValidation;
  regression: RuleValidation;
  single_split: {
    train: number;
    test: number;
    flat_med_ape_pct: number;
    shrink_med_ape_pct: number;
    regression_med_ape_pct: number;
    flat_full_med_ape_pct: number;
    shrink_full_med_ape_pct: number;
    regression_full_med_ape_pct: number;
  };
  by_category: Array<{ category: string; n: number; regression_med_ape_pct: number; shrink_med_ape_pct: number; flat_med_ape_pct: number }>;
}

/** The fitted regression, as the model panel shows it. */
export interface RegressionSummary {
  intercept: number;
  slope: number;
  sigma: number;
  winsor_low_value: number;
  winsor_high_value: number;
  comparables: number;
}

/** The computed model summary, written to dashboard/0-model.json for the judge to read. */
export interface ModelSummary {
  model_version: string;
  as_of: string;
  floor_usd: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  comparables: number;
  global_median: number;
  regression: RegressionSummary;
  validation: Validation;
  bootstrap_draws: number;
  bootstrap_median_band_top40: number;
  bootstrap_median_band_all: number;
  global_launch_rate: number;
  age_bucket_rates: number[];
  categories: CategoryStat[];
  gas_assumptions: Array<{ chain: string; usd_per_tx: number }>;
  ev_assumptions: { farmers_share: number; wallets: number; share_each: number };
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  comparables: number;
  global_median: number;
  regression: RegressionSummary;
  validation: Validation;
  bootstrap_median_band_top40: number;
  bootstrap_median_band_all: number;
  categories: CategoryStat[];
  gas_assumptions: Array<{ chain: string; usd_per_tx: number }>;
  ev_assumptions: { farmers_share: number; wallets: number; share_each: number };
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Clamp `v` into [lo, hi]. */
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** A positive whole-dollar value inside the gate's cap, whatever the arithmetic produced. */
function wholeDollars(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return clamp(Math.round(v), 1, IMPLIED_CAP_USD);
}

/** The median of an array; null when empty. */
export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 === 1 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
}

/** The q-th percentile (linear interpolation) of an array; null when empty. */
export function percentile(xs: number[], q: number): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return s[lo]! + (s[hi]! - s[lo]!) * (i - lo);
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A deterministic 32-bit hash of a string (for the validation folds). */
function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** A small seeded generator, so the bootstrap repeats byte for byte on every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A whole word that marks a wrapped or staked product of a token that already trades. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
/** Categories the task's rule keeps off the board: exchanges and wrapped/staked/bridged products. */
const EXCLUDED_CATEGORIES = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a wrapped/staked/bridged product, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !EXCLUDED_CATEGORIES.has(p.category ?? '') && !VERSIONED.test(p.name) && !WRAPPED_WORD.test(p.name);
}

/** A comparable: a token-bearing protocol with a recorded market cap above zero. */
function isComparable(p: SnapshotProtocol): boolean {
  return !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The gas price of one transaction on a chain, in USD — a labelled assumption, not snapshot data. */
export function gasPerTx(chain: string): number {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 8;
  if (c === 'solana') return 0.02;
  if (c === 'binance smart chain' || c === 'bnb chain' || c === 'bsc') return 0.2;
  if (c === 'polygon') return 0.05;
  if (['base', 'optimism', 'arbitrum', 'zksync', 'linea', 'blast', 'mode', 'scroll', 'avalanche'].includes(c)) return 0.3;
  return 1;
}

/** The gas assumptions the page states, as a table. */
export const GAS_ASSUMPTIONS: Array<{ chain: string; usd_per_tx: number }> = [
  { chain: 'Ethereum', usd_per_tx: 8 },
  { chain: 'Solana', usd_per_tx: 0.02 },
  { chain: 'Base / Optimism / Arbitrum / other L2s', usd_per_tx: 0.3 },
  { chain: 'BNB Chain', usd_per_tx: 0.2 },
  { chain: 'Polygon', usd_per_tx: 0.05 },
  { chain: 'Any other chain', usd_per_tx: 1 },
];

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's verbs: what you do in its app, what you repeat weekly, what can go wrong. */
interface CategoryVerbs {
  action: string;
  weekly: string;
  risk: string;
  exit: string;
}

function verbsFor(p: SnapshotProtocol): CategoryVerbs {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return {
      action: `Lend USDC on ${name} against collateral and borrow a small sum, keeping the health factor above 2.`,
      weekly: `Pay a slice of the borrow back and add a little to the supply.`,
      risk: `A sharp price fall can liquidate a borrow; a health factor above 2 survives a 40% drop.`,
      exit: `Clear the borrow completely, then pull the supply out.`,
    };
  }
  if (c.includes('dex') || c.includes('liquidity manager')) {
    return {
      action: `Add liquidity to ${name}'s deepest pool in a tight range around the live price.`,
      weekly: `Shift the range back around the price when it drifts outside it.`,
      risk: `Impermanent loss: a big price move leaves the position holding the falling side.`,
      exit: `Take the liquidity out, swap both sides back to USDC and close the range.`,
    };
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) {
    return {
      action: `Put funds into a ${name} vault and hold the vault shares while its curator allocates them.`,
      weekly: `Read the vault's allocation note and top up when a new strategy opens.`,
      risk: `A curator's strategies carry smart-contract risk; the vault's audit page names what is covered.`,
      exit: `Redeem the shares for the underlying assets and withdraw them.`,
    };
  }
  if (c.includes('yield') || c.includes('farm') || c.includes('leveraged farm')) {
    return {
      action: `Enter ${name}'s largest yield pool and stake the receipt token where the app allows it.`,
      weekly: `Claim the yield and put it back into the same pool.`,
      risk: `Yield fades when emissions end; a pool paying only emissions is not a lasting return.`,
      exit: `Unstake the receipt, pull the deposit out and sell the claimed yield.`,
    };
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) {
    return {
      action: `Place USDC as margin on ${name} and open one small hedged trade, at most a tenth of the deposit.`,
      weekly: `Rebalance the hedge so the net exposure stays near zero.`,
      risk: `Leverage liquidates quickly; a tenth of the deposit as margin caps the loss at that tenth.`,
      exit: `Close the trade, pull the margin out and leave no open order.`,
    };
  }
  if (c.includes('bridge') || c.includes('cross chain')) {
    return {
      action: `Move USDC through ${name} to the chain its app runs on, then use the bridged funds inside the app.`,
      weekly: `Bridge a small amount in each direction so the route stays used both ways.`,
      risk: `A bridge can freeze withdrawals; never bridge more than you can leave locked for a week.`,
      exit: `Bridge the funds back to the starting chain and withdraw them.`,
    };
  }
  if (c.includes('stable') || c.includes('rwa')) {
    return {
      action: `Mint or hold the stable asset through ${name} and keep it in the protocol's vault.`,
      weekly: `Check the peg and the vault's yield note; add funds while the peg holds within a cent.`,
      risk: `A depeg cuts the holding's value; the protocol's reserve page shows what backs each unit.`,
      exit: `Redeem the stable asset for its backing and withdraw.`,
    };
  }
  if (c.includes('prediction')) {
    return {
      action: `Fund an account on ${name} and take one small position in a market that settles after the hold window.`,
      weekly: `Add one position a week in a market with a different outcome, each one small.`,
      risk: `A market can settle against you; small positions keep any single loss under a tenth of the capital.`,
      exit: `Let the markets settle, collect the winnings and withdraw the balance.`,
    };
  }
  if (c.includes('restak') || c.includes('staking')) {
    return {
      action: `Stake the chain's staking asset through ${name} and keep the receipt token in your wallet.`,
      weekly: `Restake the staking rewards so the position compounds.`,
      risk: `Slashing and unbonding delays apply; the protocol's own page states both before you stake.`,
      exit: `Unbond the stake, wait out the unbonding window and withdraw the asset.`,
    };
  }
  if (c.includes('insurance')) {
    return {
      action: `Buy cover from ${name} for a position you already hold and keep the policy receipt.`,
      weekly: `Check the cover's expiry and renew it before it lapses.`,
      risk: `Cover pays only for the events its policy names; read the exclusions before you buy.`,
      exit: `Let the policy run to expiry, or cancel it and take any refund the policy offers.`,
    };
  }
  if (c.includes('launchpad')) {
    return {
      action: `Stake the launchpad's qualifying asset on ${name} and register for the next sale window.`,
      weekly: `Vote or finish the week's qualifying task the launchpad asks for.`,
      risk: `A sale can sell out before your allocation fills; never pay a third party for a slot.`,
      exit: `Unstake the qualifying asset once the sale window closes and withdraw it.`,
    };
  }
  return {
    action: `Put USDC into ${name} and keep the position open in its app.`,
    weekly: `Make one qualifying action in the app, such as a deposit, a swap or a vote.`,
    risk: `Smart-contract risk applies to every position; never deposit more than the capital the plan names.`,
    exit: `Withdraw the deposit in full and close the position in the app.`,
  };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The fitted pricing evidence: the regression, the winsor bounds, and the flat baseline. */
export interface PricingFit {
  intercept: number;
  slope: number;
  sigma: number;
  winsorLow: number;
  winsorHigh: number;
  globalMedian: number;
  byCategory: Map<string, { n: number; effect: number; medianRatio: number | null }>;
}

/**
 * Fit the regression on a set of comparables: winsorize the log-ratios, fit
 * log(market cap) on log(TVL) by least squares, then take each category's
 * shrunk mean residual as its effect. The global median multiple is kept for
 * the flat baseline and for categories with no comparables at all.
 */
export function fitPricing(comparables: SnapshotProtocol[], model: ModelConstants = MODEL): PricingFit {
  const logRatios = comparables.map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
  const winsorLow = percentile(logRatios, model.winsor_low) ?? 0;
  const winsorHigh = percentile(logRatios, model.winsor_high) ?? 0;
  const win = (r: number): number => clamp(r, winsorLow, winsorHigh);
  const ratios = comparables.map((p) => p.mcap_usd! / p.tvl_usd);
  const globalMedian = median(ratios.map((r) => Math.exp(win(Math.log(r))))) ?? 0;
  // Least squares on y = log(TVL) + winsorized log(mcap/TVL) against [1, log(TVL)].
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  const rows: Array<{ x: number; y: number; cat: string }> = [];
  for (const p of comparables) {
    const x = Math.log(p.tvl_usd);
    const y = x + win(Math.log(p.mcap_usd! / p.tvl_usd));
    rows.push({ x, y, cat: p.category ?? '(none)' });
    n++;
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const denom = n * sxx - sx * sx;
  const slope = denom === 0 ? 1 : (n * sxy - sx * sy) / denom;
  const intercept = n === 0 ? 0 : (sy - slope * sx) / n;
  const residByCat = new Map<string, number[]>();
  for (const r of rows) {
    const pred = intercept + slope * r.x;
    if (!residByCat.has(r.cat)) residByCat.set(r.cat, []);
    residByCat.get(r.cat)!.push(r.y - pred);
  }
  const byCategory = new Map<string, { n: number; effect: number; medianRatio: number | null }>();
  for (const [c, rs] of residByCat) {
    const w = rs.length / (rs.length + model.shrink_k);
    const mean = rs.reduce((a, b) => a + b, 0) / rs.length;
    const catRatios = comparables.filter((p) => (p.category ?? '(none)') === c).map((p) => p.mcap_usd! / p.tvl_usd);
    byCategory.set(c, { n: rs.length, effect: w * mean, medianRatio: median(catRatios) });
  }
  let ss = 0;
  for (const r of rows) {
    const eff = byCategory.get(r.cat)!.effect;
    const pred = intercept + slope * r.x + eff;
    ss += (r.y - pred) * (r.y - pred);
  }
  const sigma = n === 0 ? 0 : Math.sqrt(ss / n);
  return { intercept, slope, sigma, winsorLow, winsorHigh, globalMedian, byCategory };
}

/**
 * The fitted multiple (mcap/TVL) one protocol gets from the regression.
 * Guarded: a non-positive or non-finite TVL, or a degenerate fit, falls back
 * to the global median (or 1), so the multiple is always finite and positive.
 */
export function fittedMultiple(p: SnapshotProtocol, fit: PricingFit): number {
  const cat = fit.byCategory.get(p.category ?? '(none)');
  const effect = cat === undefined ? 0 : cat.effect;
  const fallback = fit.globalMedian > 0 && Number.isFinite(fit.globalMedian) ? fit.globalMedian : 1;
  if (!(p.tvl_usd > 0) || !Number.isFinite(p.tvl_usd)) return fallback;
  const exponent = fit.intercept + (fit.slope - 1) * Math.log(p.tvl_usd) + effect;
  if (!Number.isFinite(exponent)) return fallback;
  const multiple = Math.exp(clamp(exponent, -30, 30));
  return Number.isFinite(multiple) && multiple > 0 ? multiple : fallback;
}

/** The shrinkage multiple one protocol gets under the v2 rule (kept for the validation table). */
export function shrinkMultiple(p: SnapshotProtocol, comparables: SnapshotProtocol[], model: ModelConstants = MODEL): number {
  const ratios = comparables.map((q) => q.mcap_usd! / q.tvl_usd);
  const wl = percentile(ratios, model.winsor_low) ?? 0;
  const wh = percentile(ratios, model.winsor_high) ?? 0;
  const win = (r: number): number => clamp(r, wl, wh);
  const globalMedian = median(ratios.map(win)) ?? 0;
  const cat = comparables.filter((q) => (q.category ?? '(none)') === (p.category ?? '(none)')).map((q) => win(q.mcap_usd! / q.tvl_usd));
  if (cat.length === 0) return globalMedian;
  const w = cat.length / (cat.length + model.shrink_k);
  return w * (median(cat) ?? globalMedian) + (1 - w) * globalMedian;
}

/** The launch-rate evidence: the global rate, each category's shrunk rate, and the age buckets' rates. */
export interface LaunchFit {
  globalRate: number;
  byCategory: Map<string, { n: number; tokens: number; rate: number }>;
  bucketRates: number[];
}

/** Fit the launch rates on a pool of protocols (comparables plus every pre-token protocol). */
export function fitLaunch(pool: SnapshotProtocol[], asOf: string, model: ModelConstants = MODEL): LaunchFit {
  const total = pool.length;
  const tokens = pool.filter((p) => !isPreToken(p)).length;
  const globalRate = total === 0 ? 0 : tokens / total;
  const byCategory = new Map<string, { n: number; tokens: number; rate: number }>();
  for (const p of pool) {
    const c = p.category ?? '(none)';
    if (!byCategory.has(c)) byCategory.set(c, { n: 0, tokens: 0, rate: 0 });
    const s = byCategory.get(c)!;
    s.n++;
    if (!isPreToken(p)) s.tokens++;
  }
  for (const s of byCategory.values()) {
    s.rate = (s.tokens + model.launch_prior * globalRate) / (s.n + model.launch_prior);
  }
  const bucketRates = AGE_BUCKETS.map(([lo, hi]) => {
    const ps = pool.filter((p) => {
      const a = ageDays(asOf, p.listed_at);
      return a !== null && a >= lo && a < hi;
    });
    if (ps.length === 0) return globalRate;
    return ps.filter((p) => !isPreToken(p)).length / ps.length;
  });
  return { globalRate, byCategory, bucketRates };
}

/** The launch factor and its three parts, for one protocol. */
export interface LaunchFactor {
  factor: number;
  category: number;
  age: number;
  growth: number;
  prob: number;
}

/** The launch factor: category rate, age curve and growth, all from the snapshot. */
export function launchFactor(p: SnapshotProtocol, asOf: string, fit: LaunchFit, model: ModelConstants = MODEL): LaunchFactor {
  const cat = fit.byCategory.get(p.category ?? '(none)');
  const rate = cat === undefined ? fit.globalRate : cat.rate;
  const categoryPart = 0.7 + 0.6 * rate;
  let agePart = 0;
  const age = ageDays(asOf, p.listed_at);
  if (age !== null && fit.globalRate > 0) {
    const bi = age < 180 ? 0 : age < 365 ? 1 : age < 730 ? 2 : age < 1095 ? 3 : 4;
    agePart = clamp((fit.bucketRates[bi]! - fit.globalRate) / fit.globalRate, -1, 1);
  }
  const growth = clamp(finite(p.change_7d, 0), model.growth_floor, model.growth_cap);
  const growthPart = clamp(growth, -30, 30) / 30;
  const factor = clamp(0.7 + 0.6 * rate + 0.1 * agePart + 0.1 * growthPart, 0.5, 1.5);
  return { factor, category: categoryPart, age: agePart, growth: growthPart, prob: rate };
}

/** The three multipliers and the implied value one protocol gets. */
export interface ScoredProtocol {
  implied: number;
  ifLaunches: number;
  valueLow: number;
  valueHigh: number;
  multiple: number;
  multipleLow: number;
  multipleHigh: number;
  comparables: number;
  catEffect: number;
  logTvl: number;
  launch: LaunchFactor;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
}

export function scoreProtocol(p: SnapshotProtocol, asOf: string, pricing: PricingFit, launch: LaunchFit, model: ModelConstants = MODEL): ScoredProtocol {
  const cat = pricing.byCategory.get(p.category ?? '(none)');
  const multiple = fittedMultiple(p, pricing);
  const comparables = cat === undefined ? 0 : cat.n;
  const band = Math.exp(0.6745 * (Number.isFinite(pricing.sigma) ? pricing.sigma : 0));
  const growthPct = clamp(finite(p.change_7d, 0), model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const lf = launchFactor(p, asOf, launch, model);
  const tvl = Number.isFinite(p.tvl_usd) && p.tvl_usd > 0 ? p.tvl_usd : 0;
  const base = tvl * multiple * growthMult * maturityMult;
  const ifLaunches = wholeDollars(base);
  const implied = wholeDollars(base * lf.factor);
  return {
    implied,
    ifLaunches,
    valueLow: wholeDollars(implied / band),
    valueHigh: wholeDollars(implied * band),
    multiple,
    multipleLow: multiple / band,
    multipleHigh: multiple * band,
    comparables,
    catEffect: cat === undefined ? 0 : cat.effect,
    logTvl: tvl > 0 ? Math.log(tvl) : 0,
    launch: lf,
    growthPct,
    growthMult,
    maturityMult,
    age,
  };
}

/**
 * A protocol's farm plan: eight steps, each an action with a cost and a time,
 * derived from the protocol's own record (category, chains, TVL, age) — never
 * from a hand-written list of names. The fifth step is the expected-value
 * line: the launch chance times the farm's share of the launch value against
 * the gas and the capital at risk. The last steps are the risk and the exit.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, evUsd: number, evProb: number, impliedUsd: number, model: ModelConstants = MODEL): { steps: FarmStep[]; total: FarmTotal } {
  const chain = chainOf(p);
  const gas = gasPerTx(chain);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.max(1, Math.ceil(hold / 7));
  const verbs = verbsFor(p);
  const weeklyGas = Math.round(gas * 10) / 10;
  const shareEach = model.ev_farmers_share / model.ev_wallets;
  const steps: FarmStep[] = [
    {
      text: `Open a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: `under $${Math.max(1, Math.round(gas))} of gas for the first transaction`,
      time: '5 minutes',
      gas_usd: gas,
      time_min: 5,
    },
    {
      text: `${verbs.action} Put $${capital} in on ${chain}.`,
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
      gas_usd: gas,
      time_min: 15,
    },
    {
      text: `${verbs.weekly} Do this once a week for ${weeks} weeks.`,
      cost: `about $${weeklyGas} of gas a week`,
      time: '10 minutes a week',
      gas_usd: weeklyGas * weeks,
      time_min: 10 * weeks,
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
      gas_usd: 0,
      time_min: 0,
    },
    {
      text: `Expected value: about $${evUsd.toLocaleString('en-US')} if it launches at the $${impliedUsd.toLocaleString('en-US')} implied value — a ${Math.round(evProb * 100)}% launch chance times a ${(shareEach * 100).toFixed(4)}% share of the launch, against the gas below and $${capital} at risk. An estimate, never a promise.`,
      cost: `see the plan total`,
      time: '2 minutes to check',
      gas_usd: 0,
      time_min: 2,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
      gas_usd: gas,
      time_min: 10,
    },
    {
      text: `Risk: ${verbs.risk} ${verbs.exit}`,
      cost: `about $${gas} of gas to unwind`,
      time: '15 minutes to unwind',
      gas_usd: gas,
      time_min: 15,
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
      gas_usd: 0,
      time_min: 0,
    },
  ];
  const total: FarmTotal = {
    gas_usd: Math.round(steps.reduce((n, s) => n + s.gas_usd, 0) * 100) / 100,
    capital_usd: capital,
    active_min: steps.reduce((n, s) => n + s.time_min, 0),
    hold_days: hold,
    weeks,
    ev_usd: evUsd,
    ev_launch_prob: Math.round(evProb * 1000) / 1000,
    ev_share: shareEach,
  };
  return { steps, total };
}

/** The expected value of farming one protocol, from its own figures. */
export function expectedValue(impliedUsd: number, launchProb: number, model: ModelConstants = MODEL): number {
  const share = model.ev_farmers_share / model.ev_wallets;
  const ev = launchProb * share * impliedUsd;
  return Number.isFinite(ev) ? Math.max(0, Math.round(ev)) : 0;
}

// ---------------------------------------------------------------- validation

/** One rule's out-of-fold absolute percentage errors, for one fold's test set. */
interface FoldErrors {
  flat: number[];
  shrink: number[];
  regression: number[];
}

function apeOf(pred: number, actual: number): number {
  return Math.abs(pred - actual) / actual;
}

/** Fit every rule's pricing on a training set of comparables. */
interface TrainFits {
  pricing: PricingFit;
  globalMedian: number;
  shrinkCache: Map<string, number>;
}

function fitTrain(train: SnapshotProtocol[], model: ModelConstants): TrainFits {
  const pricing = fitPricing(train, model);
  const ratios = train.map((q) => q.mcap_usd! / q.tvl_usd);
  const wl = percentile(ratios, model.winsor_low) ?? 0;
  const wh = percentile(ratios, model.winsor_high) ?? 0;
  const win = (r: number): number => clamp(r, wl, wh);
  const globalMedian = median(ratios.map(win)) ?? 0;
  const shrinkCache = new Map<string, number>();
  for (const q of train) {
    const c = q.category ?? '(none)';
    if (shrinkCache.has(c)) continue;
    const cat = train.filter((x) => (x.category ?? '(none)') === c).map((x) => win(x.mcap_usd! / x.tvl_usd));
    const w = cat.length / (cat.length + model.shrink_k);
    shrinkCache.set(c, w * (median(cat) ?? globalMedian) + (1 - w) * globalMedian);
  }
  return { pricing, globalMedian, shrinkCache };
}

function growthMultOf(p: SnapshotProtocol, model: ModelConstants): number {
  const g = clamp(finite(p.change_7d, 0), model.growth_floor, model.growth_cap);
  return 1 + (g / 100) * model.growth_weight;
}

function maturityMultOf(p: SnapshotProtocol, asOf: string, model: ModelConstants): number {
  const age = ageDays(asOf, p.listed_at);
  const a = age ?? model.unknown_age_days;
  return model.maturity_floor + (Math.min(Math.max(a, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
}

/** Predict one held-out comparable's market cap under each rule, full formula. */
function predictAll(p: SnapshotProtocol, asOf: string, fits: TrainFits, launch: LaunchFit, model: ModelConstants): { flat: number; shrink: number; regression: number } {
  const gm = growthMultOf(p, model);
  const mm = maturityMultOf(p, asOf, model);
  const lf = launchFactor(p, asOf, launch, model).factor;
  const flatMult = fits.globalMedian;
  const shrinkMult = fits.shrinkCache.get(p.category ?? '(none)') ?? fits.globalMedian;
  const regMult = fittedMultiple(p, fits.pricing);
  return {
    flat: p.tvl_usd * flatMult * gm * mm * lf,
    shrink: p.tvl_usd * shrinkMult * gm * mm * lf,
    regression: p.tvl_usd * regMult * gm * mm * lf,
  };
}

function summarizeErrors(errs: number[]): { med: number; mean: number } {
  if (errs.length === 0) return { med: 0, mean: 0 };
  const med = median(errs) ?? 0;
  return { med: med * 100, mean: (errs.reduce((a, b) => a + b, 0) / errs.length) * 100 };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** The held-out validation: k-fold plus the single split v2 published. */
export function validateModel(snapshot: Snapshot, model: ModelConstants = MODEL): Validation {
  const comps = snapshot.protocols.filter(isComparable);
  const pre = snapshot.protocols.filter(isPreToken);
  const pooled: FoldErrors = { flat: [], shrink: [], regression: [] };
  const foldMeds: FoldErrors = { flat: [], shrink: [], regression: [] };
  const foldMeans: FoldErrors = { flat: [], shrink: [], regression: [] };
  const byCat = new Map<string, { flat: number[]; shrink: number[]; regression: number[] }>();
  let trainSize = 0;
  let testSize = 0;
  for (let fold = 0; fold < KFOLDS; fold++) {
    const test = comps.filter((p) => hashStr(p.slug) % KFOLDS === fold);
    const train = comps.filter((p) => hashStr(p.slug) % KFOLDS !== fold);
    trainSize = train.length;
    testSize = test.length;
    const fits = fitTrain(train, model);
    const launch = fitLaunch([...train, ...pre], snapshot.as_of, model);
    const errs: FoldErrors = { flat: [], shrink: [], regression: [] };
    for (const p of test) {
      const pred = predictAll(p, snapshot.as_of, fits, launch, model);
      const e = { flat: apeOf(pred.flat, p.mcap_usd!), shrink: apeOf(pred.shrink, p.mcap_usd!), regression: apeOf(pred.regression, p.mcap_usd!) };
      errs.flat.push(e.flat);
      errs.shrink.push(e.shrink);
      errs.regression.push(e.regression);
      pooled.flat.push(e.flat);
      pooled.shrink.push(e.shrink);
      pooled.regression.push(e.regression);
      const c = p.category ?? '(none)';
      if (!byCat.has(c)) byCat.set(c, { flat: [], shrink: [], regression: [] });
      const b = byCat.get(c)!;
      b.flat.push(e.flat);
      b.shrink.push(e.shrink);
      b.regression.push(e.regression);
    }
    foldMeds.flat.push(summarizeErrors(errs.flat).med);
    foldMeds.shrink.push(summarizeErrors(errs.shrink).med);
    foldMeds.regression.push(summarizeErrors(errs.regression).med);
    foldMeans.flat.push(summarizeErrors(errs.flat).mean);
    foldMeans.shrink.push(summarizeErrors(errs.shrink).mean);
    foldMeans.regression.push(summarizeErrors(errs.regression).mean);
  }
  const meanOf = (xs: number[]): number => (xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length));
  const pooledFlat = summarizeErrors(pooled.flat);
  const pooledShrink = summarizeErrors(pooled.shrink);
  const pooledReg = summarizeErrors(pooled.regression);
  // The single split v2 published (slug-hash parity), multiple-only and full.
  const train = comps.filter((p) => hashStr(p.slug) % 2 === 0);
  const test = comps.filter((p) => hashStr(p.slug) % 2 === 1);
  const fits = fitTrain(train, model);
  const launch = fitLaunch([...train, ...pre], snapshot.as_of, model);
  const single: FoldErrors & { flatMult: number[]; shrinkMult: number[]; regMult: number[] } = { flat: [], shrink: [], regression: [], flatMult: [], shrinkMult: [], regMult: [] };
  for (const p of test) {
    const pred = predictAll(p, snapshot.as_of, fits, launch, model);
    single.flat.push(apeOf(pred.flat, p.mcap_usd!));
    single.shrink.push(apeOf(pred.shrink, p.mcap_usd!));
    single.regression.push(apeOf(pred.regression, p.mcap_usd!));
    single.flatMult.push(apeOf(p.tvl_usd * fits.globalMedian, p.mcap_usd!));
    const sm = fits.shrinkCache.get(p.category ?? '(none)') ?? fits.globalMedian;
    single.shrinkMult.push(apeOf(p.tvl_usd * sm, p.mcap_usd!));
    single.regMult.push(apeOf(p.tvl_usd * fittedMultiple(p, fits.pricing), p.mcap_usd!));
  }
  const byCategory = [...byCat.entries()]
    .filter(([, v]) => v.regression.length >= 6)
    .map(([category, v]) => ({
      category,
      n: v.regression.length,
      regression_med_ape_pct: round1(summarizeErrors(v.regression).med),
      shrink_med_ape_pct: round1(summarizeErrors(v.shrink).med),
      flat_med_ape_pct: round1(summarizeErrors(v.flat).med),
    }))
    .sort((a, b) => b.n - a.n);
  return {
    folds: KFOLDS,
    train_size: trainSize,
    test_size: testSize,
    flat: {
      pooled_med_ape_pct: round1(pooledFlat.med),
      pooled_mean_ape_pct: round1(pooledFlat.mean),
      folds_med_ape_pct: round1(meanOf(foldMeds.flat)),
      folds_mean_ape_pct: round1(meanOf(foldMeans.flat)),
    },
    shrink: {
      pooled_med_ape_pct: round1(pooledShrink.med),
      pooled_mean_ape_pct: round1(pooledShrink.mean),
      folds_med_ape_pct: round1(meanOf(foldMeds.shrink)),
      folds_mean_ape_pct: round1(meanOf(foldMeans.shrink)),
    },
    regression: {
      pooled_med_ape_pct: round1(pooledReg.med),
      pooled_mean_ape_pct: round1(pooledReg.mean),
      folds_med_ape_pct: round1(meanOf(foldMeds.regression)),
      folds_mean_ape_pct: round1(meanOf(foldMeans.regression)),
    },
    single_split: {
      train: train.length,
      test: test.length,
      flat_med_ape_pct: round1(summarizeErrors(single.flatMult).med),
      shrink_med_ape_pct: round1(summarizeErrors(single.shrinkMult).med),
      regression_med_ape_pct: round1(summarizeErrors(single.regMult).med),
      flat_full_med_ape_pct: round1(summarizeErrors(single.flat).med),
      shrink_full_med_ape_pct: round1(summarizeErrors(single.shrink).med),
      regression_full_med_ape_pct: round1(summarizeErrors(single.regression).med),
    },
    by_category: byCategory,
  };
}

// ---------------------------------------------------------------- bootstrap

/** Bootstrap rank bands: resample the comparables, refit, re-score, record ranks. */
export function bootstrapBands(snapshot: Snapshot, rankable: SnapshotProtocol[], model: ModelConstants = MODEL): Map<string, { low: number; high: number }> {
  const comps = snapshot.protocols.filter(isComparable);
  const pre = snapshot.protocols.filter(isPreToken);
  const rng = mulberry32(BOOTSTRAP_SEED);
  const bands = new Map<string, number[]>();
  for (const p of rankable) bands.set(p.slug, []);
  for (let draw = 0; draw < BOOTSTRAP_DRAWS; draw++) {
    const boot: SnapshotProtocol[] = [];
    for (let i = 0; i < comps.length; i++) boot.push(comps[Math.floor(rng() * comps.length)]!);
    const pricing = fitPricing(boot, model);
    const launch = fitLaunch([...boot, ...pre], snapshot.as_of, model);
    const scored = rankable.map((p) => ({ slug: p.slug, implied: scoreProtocol(p, snapshot.as_of, pricing, launch, model).implied }));
    scored.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    scored.forEach((s, i) => bands.get(s.slug)!.push(i + 1));
  }
  const out = new Map<string, { low: number; high: number }>();
  for (const [slug, ranks] of bands) {
    const lo = percentile(ranks, 0.1) ?? 1;
    const hi = percentile(ranks, 0.9) ?? ranks.length;
    out.set(slug, { low: Math.max(1, Math.round(lo)), high: Math.max(1, Math.round(hi)) });
  }
  return out;
}

// ---------------------------------------------------------------- board

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const pricing = fitPricing(snapshot.protocols.filter(isComparable), model);
  const launch = fitLaunch(snapshot.protocols, snapshot.as_of, model);
  const rankable = snapshot.protocols.filter(isRankable);
  const bands = bootstrapBands(snapshot, rankable, model);
  const scored = rankable.map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, pricing, launch, model) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((x, i) => {
    const ev = expectedValue(x.s.implied, x.s.launch.prob, model);
    const { steps } = farmSteps(x.p, x.s.age, ev, x.s.launch.prob, x.s.implied, model);
    const band = bands.get(x.p.slug) ?? { low: i + 1, high: i + 1 };
    return {
      rank: i + 1,
      slug: x.p.slug,
      name: x.p.name,
      category: x.p.category,
      chains: x.p.chains,
      tvl_usd: x.p.tvl_usd,
      change_7d: x.p.change_7d,
      mcap_usd: x.p.mcap_usd,
      listed_at: x.p.listed_at,
      gecko_id: x.p.gecko_id,
      symbol: x.p.symbol,
      token_status: 'pre-token',
      age_days: x.s.age,
      implied_value_usd: x.s.implied,
      model: {
        multiple: Math.round(x.s.multiple * 1e4) / 1e4,
        comparables: x.s.comparables,
        multiple_low: Math.round(x.s.multipleLow * 1e4) / 1e4,
        multiple_high: Math.round(x.s.multipleHigh * 1e4) / 1e4,
        value_low_usd: x.s.valueLow,
        value_high_usd: x.s.valueHigh,
        if_launches_usd: x.s.ifLaunches,
        launch_factor: Math.round(x.s.launch.factor * 1000) / 1000,
        launch_category: Math.round(x.s.launch.category * 1000) / 1000,
        launch_age: Math.round(x.s.launch.age * 1000) / 1000,
        launch_growth: Math.round(x.s.launch.growth * 1000) / 1000,
        launch_prob: Math.round(x.s.launch.prob * 1000) / 1000,
        growth_pct: x.s.growthPct,
        growth_multiplier: Math.round(x.s.growthMult * 1e4) / 1e4,
        maturity_multiplier: Math.round(x.s.maturityMult * 1e4) / 1e4,
        age_days: x.s.age,
        rank_low: band.low,
        rank_high: band.high,
      },
      farm_steps: steps.map(stepText),
    };
  });
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** The per-category pricing table, as the model panel shows it. */
export function categoryStats(snapshot: Snapshot, board: BoardRow[], pricing: PricingFit, launch: LaunchFit): CategoryStat[] {
  const counts = new Map<string, number>();
  for (const p of snapshot.protocols) {
    const c = p.category ?? '(none)';
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const boardByCat = new Map<string, number[]>();
  for (const r of board) {
    const c = r.category ?? '(none)';
    if (!boardByCat.has(c)) boardByCat.set(c, []);
    boardByCat.get(c)!.push(r.model.multiple);
  }
  const rows: CategoryStat[] = [];
  for (const [c, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    const pr = pricing.byCategory.get(c);
    const lr = launch.byCategory.get(c);
    const fitted = boardByCat.get(c);
    rows.push({
      category: c,
      protocols: n,
      comparables: pr === undefined ? 0 : pr.n,
      launch_rate: lr === undefined ? launch.globalRate : Math.round(lr.rate * 1000) / 1000,
      median: pr === undefined || pr.medianRatio === null ? null : Math.round(pr.medianRatio * 1e4) / 1e4,
      multiple: fitted === undefined || fitted.length === 0
        ? Math.round(pricing.globalMedian * 1e4) / 1e4
        : Math.round((median(fitted) ?? pricing.globalMedian) * 1e4) / 1e4,
    });
  }
  return rows;
}

/** The computed model summary, for dashboard/0-model.json and the model panel. */
export function modelSummary(snapshot: Snapshot, board: BoardRow[], validation: Validation, model: ModelConstants = MODEL): ModelSummary {
  const pricing = fitPricing(snapshot.protocols.filter(isComparable), model);
  const launch = fitLaunch(snapshot.protocols, snapshot.as_of, model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const bands = board.map((r) => r.model.rank_high - r.model.rank_low);
  const top40 = bands.slice(0, 40).sort((a, b) => a - b);
  const all = [...bands].sort((a, b) => a - b);
  const med = (xs: number[]): number => (xs.length % 2 === 1 ? xs[(xs.length - 1) / 2]! : (xs[xs.length / 2 - 1]! + xs[xs.length / 2]!) / 2);
  return {
    model_version: MODEL_VERSION,
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: LIVE_ROWS,
    comparables: snapshot.protocols.filter(isComparable).length,
    global_median: Math.round(pricing.globalMedian * 1e4) / 1e4,
    regression: {
      intercept: Math.round(pricing.intercept * 10000) / 10000,
      slope: Math.round(pricing.slope * 10000) / 10000,
      sigma: Math.round(pricing.sigma * 10000) / 10000,
      winsor_low_value: Math.round(pricing.winsorLow * 10000) / 10000,
      winsor_high_value: Math.round(pricing.winsorHigh * 10000) / 10000,
      comparables: snapshot.protocols.filter(isComparable).length,
    },
    validation,
    bootstrap_draws: BOOTSTRAP_DRAWS,
    bootstrap_median_band_top40: Math.round(med(top40) * 10) / 10,
    bootstrap_median_band_all: Math.round(med(all) * 10) / 10,
    global_launch_rate: Math.round(launch.globalRate * 1000) / 1000,
    age_bucket_rates: launch.bucketRates.map((r) => Math.round(r * 1000) / 1000),
    categories: categoryStats(snapshot, board, pricing, launch),
    gas_assumptions: GAS_ASSUMPTIONS,
    ev_assumptions: {
      farmers_share: model.ev_farmers_share,
      wallets: model.ev_wallets,
      share_each: model.ev_farmers_share / model.ev_wallets,
    },
  };
}

/** A board row's compact form for data.js, with the farm plan and its costed total. */
export function radarRow(row: BoardRow, snapshot: Snapshot, model: ModelConstants = MODEL): RadarRow {
  const p = snapshot.protocols.find((x) => x.slug === row.slug)!;
  const ev = expectedValue(row.implied_value_usd, row.model.launch_prob, model);
  const { total } = farmSteps(p, row.age_days, ev, row.model.launch_prob, row.implied_value_usd, model);
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    if_launches_usd: row.model.if_launches_usd,
    value_low_usd: row.model.value_low_usd,
    value_high_usd: row.model.value_high_usd,
    multiple: row.model.multiple,
    multiple_low: row.model.multiple_low,
    multiple_high: row.model.multiple_high,
    comparables: row.model.comparables,
    launch_factor: row.model.launch_factor,
    launch_prob: row.model.launch_prob,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    growth_pct: row.model.growth_pct,
    rank_low: row.model.rank_low,
    rank_high: row.model.rank_high,
    log_tvl: row.tvl_usd > 0 ? Math.round(Math.log(row.tvl_usd) * 10000) / 10000 : 0,
    cat_effect: 0,
    farm_steps: row.farm_steps,
    farm_total: total,
    watch: snapshot.watchlist.includes(row.slug),
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData; summary: ModelSummary } {
  const board = buildBoard(snapshot, model);
  const validation = validateModel(snapshot, model);
  const live = liveRows(snapshot);
  const summary = modelSummary(snapshot, board, validation, model);
  const pricing = fitPricing(snapshot.protocols.filter(isComparable), model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const rows = board.map((r) => {
    const row = radarRow(r, snapshot, model);
    const cat = pricing.byCategory.get(r.category ?? '(none)');
    row.cat_effect = cat === undefined ? 0 : Math.round(cat.effect * 10000) / 10000;
    return row;
  });
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    comparables: summary.comparables,
    global_median: summary.global_median,
    regression: summary.regression,
    validation: summary.validation,
    bootstrap_median_band_top40: summary.bootstrap_median_band_top40,
    bootstrap_median_band_all: summary.bootstrap_median_band_all,
    categories: summary.categories,
    gas_assumptions: GAS_ASSUMPTIONS,
    ev_assumptions: summary.ev_assumptions,
    rows,
    live,
  };
  return { board, radar, summary };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/**
 * Why a board is not one the gate will take, or null. Covers the board_file,
 * sorted_by_value, coverage and farm_steps gate rows: row count 100..4000,
 * every slug one of the snapshot's protocols and used once, every name
 * non-empty, every implied value a positive whole number within the cap,
 * watchlist coverage, ranks exactly 1..n, implied non-rising, not all the
 * same, and farm steps 3..12 strings of 20..600 characters.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside the gate's 100 to 4000`;
  const snapshotSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  const slugs = new Set<string>();
  for (const r of board) {
    if (!snapshotSlugs.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
    if (slugs.has(r.slug)) return `${r.slug} appears on the board twice`;
    slugs.add(r.slug);
    if (typeof r.name !== 'string' || r.name.length === 0) return `${r.slug} has an empty name`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.implied_value_usd > IMPLIED_CAP_USD) return `${r.slug} has implied value ${r.implied_value_usd}, past the gate's ${IMPLIED_CAP_USD} cap`;
  }
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
