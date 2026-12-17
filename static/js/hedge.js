// Hedge sizing: which contracts make up a hedge, how many of them offset a holding of shares, and
// how many shares a whole portfolio moves like. Pure functions: no DOM, no network. Checked by tests.mjs.
import { MULT } from './model.js';

/** The hedges that are sized: a bought put, alone, or with a lower put or a higher call sold against it. */
export const KINDS = ['put', 'spread', 'collar'];
/** How far below the price the protection levels on offer start. */
const LEVELS = [0, -0.025, -0.05, -0.075, -0.1, -0.15, -0.2, -0.25, -0.3];
/** Protection is mostly held for months, so the expiry first shown is the first at least this many days away. */
export const FIRST_DAYS = 60;

/** What a contract costs for one share: the middle of its bid and ask, or the model's price when it has no quote. */
export const priceOf = c => c.mark ?? c.theo;
/** A contract that can be costed and sized: it has a price (quoted, or the model's) and a delta. */
const usable = c => priceOf(c) > 0 && c.delta != null;
const nearest = (list, target) =>
  list.reduce((a, b) => (Math.abs(b.strike - target) < Math.abs(a.strike - target) ? b : a), list[0]) ?? null;

/** What the sold leg can be, given the bought put: lower puts for a spread, calls above the price for a collar. */
export const soldChoices = (exp, kind, S, put) =>
  kind === 'spread'
    ? exp.puts.filter(c => usable(c) && c.strike < put.strike)
    : exp.calls.filter(c => usable(c) && c.strike > Math.max(S, put.strike));

/**
 * The contracts of a hedge in one expiry: [[contract, side], ...] with side +1 bought and -1 sold,
 * or null when the expiry does not list what the hedge needs.
 *   kind     'put'     a bought put
 *            'spread'  a bought put and a sold put at a lower strike
 *            'collar'  a bought put and a sold call above the price
 *   S        the price of the shares now
 *   strikes  { put, low, call }: the strikes wanted. One that is left out or not listed falls back to
 *            a starting point: the put 5% below the price, the sold put 20% below it, and the sold
 *            call as far above the price as the put is below.
 */
export function hedgePicks(exp, kind, S, strikes = {}) {
  const puts = exp.puts.filter(usable);
  const at = (list, strike) => list.find(c => c.strike === strike);
  const put = at(puts, strikes.put) || nearest(puts, S * 0.95);
  if (!put) return null;
  if (kind === 'put') return [[put, 1]];
  const others = soldChoices(exp, kind, S, put);
  const sold =
    at(others, kind === 'spread' ? strikes.low : strikes.call) ||
    nearest(others, kind === 'spread' ? S * 0.8 : 2 * S - put.strike);
  return sold
    ? [
        [put, 1],
        [sold, -1],
      ]
    : null;
}

/** The expiry a hedge starts on: the first at least minDays away, or the last one listed. */
export const firstExpiry = (expiries, minDays = FIRST_DAYS) =>
  expiries.find(e => e.days >= minDays) || expiries[expiries.length - 1] || null;

/**
 * The puts of an expiry nearest to each level, highest first, with the chosen one among them: the
 * floors to choose from. levels are moves from the price: the default runs from the price itself
 * down to 30% below it, which gives up to nine puts.
 */
export function protectionLevels(exp, S, chosen = null, levels = LEVELS) {
  const puts = exp.puts.filter(usable);
  const picked = new Set([chosen, ...levels.map(drop => nearest(puts, S * (1 + drop)))]);
  return [...picked].filter(Boolean).sort((a, b) => b.strike - a.strike);
}

/**
 * How many contracts offset part of a holding.
 *   shares  what is held, in shares of the options' underlying. For a portfolio: the shares that move like it.
 *   part    the share of the holding to offset, above 0 and up to 1
 *   by      'shares'  one contract for every 100 shares, which covers them in full below the strike at expiry
 *           'delta'   enough contracts to cancel that part of today's moves. One contract moves like
 *                     only |delta| x 100 shares, so this takes more of them, and the number drifts as delta does.
 *   delta   the hedge's delta per share: the sum over its legs of side x delta (negative: it gains in a fall)
 * Returns null when there is nothing to size. Otherwise { want, exact, contracts, covered, cancelled }:
 *   want       shares to offset
 *   exact      the contracts that would offset them to the share
 *   contracts  the nearest whole number, and at least one: options do not trade in parts
 *   covered    the share of the holding those contracts cover at expiry (1 is all of it, more is more than is held)
 *   cancelled  the share of the holding's moves they cancel today
 */
export function sizeHedge({ shares, part = 1, by = 'shares', delta }) {
  const each = by === 'delta' ? MULT * Math.abs(delta) : MULT; // the shares one contract offsets
  if (!(shares > 0 && part > 0 && each >= 1)) return null; // a delta under 0.01 would ask for hundreds of contracts
  const want = shares * part,
    exact = want / each,
    contracts = Math.max(Math.round(exact), 1);
  return {
    want,
    exact,
    contracts,
    covered: (contracts * MULT) / shares,
    cancelled: Number.isFinite(delta) ? (contracts * MULT * Math.abs(delta)) / shares : null,
  };
}

/**
 * How one series of prices moved against another on the same days. beta is the percent move of
 * `values` for each 1% move of `against`; corr says how closely they kept step, from -1 to 1.
 * Days with no price in either are skipped. Returns null with fewer than minDays moves to go on,
 * or when `against` never moved.
 */
export function betaTo(values, against, minDays = 60) {
  const a = [],
    b = [];
  for (let i = 1; i < Math.min(values.length, against.length); i++)
    if (values[i - 1] > 0 && values[i] > 0 && against[i - 1] > 0 && against[i] > 0) {
      a.push(values[i] / values[i - 1] - 1);
      b.push(against[i] / against[i - 1] - 1);
    }
  const n = a.length;
  if (n < minDays) return null;
  const mean = list => list.reduce((s, x) => s + x, 0) / n,
    ma = mean(a),
    mb = mean(b);
  let ab = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < n; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return bb > 0 ? { beta: ab / bb, corr: aa > 0 ? ab / Math.sqrt(aa * bb) : 0, days: n } : null;
}
