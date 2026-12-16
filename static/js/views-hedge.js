// Hedge view: sizes an options hedge on the ticker on screen. What it protects is either your
// shares of that ticker, or the whole portfolio counted as the shares of the ticker it moves like.
// hedge.js picks the contracts and counts them, model.js works out what the hedged holding makes
// or loses, and views-portfolio.js supplies the portfolio's value and its year of moves.
// Nothing here places an order.
import * as H from './hedge.js';
import * as M from './model.js';
import * as P from './portfolio.js';
import * as Q from './quant.js';
import * as F from './fmt.js';
import {
  h,
  append,
  chart,
  panel,
  stat,
  table,
  empty,
  note,
  story,
  seg,
  select,
  numberInput,
  btn,
  tone,
  skeleton,
  C,
} from './ui.js';
import { expiryPicker } from './expiries.js';
import { drawPayoff } from './payoff.js';
import { measure } from './views-portfolio.js';

const KIND = {
  put: ['Put', 'Buy puts. Below their strike they gain a dollar for every dollar the shares lose, until they expire.'],
  spread: ['Put spread', 'Buy a put and sell a lower one. It costs less, and the cover stops at the lower strike.'],
  collar: [
    'Collar',
    'Buy a put and sell a call above the price. The call helps pay for the put, and gives up the gains above its strike.',
  ],
};
const BY = [
  [
    'shares',
    'Shares covered',
    'One contract for every 100 shares. Below the strike the puts make up, dollar for dollar, what those shares lose by expiry.',
  ],
  [
    'delta',
    'Moves today',
    "Enough contracts to cancel that share of the holding's day-to-day moves now (its delta). It takes more contracts, and the number goes out of date as the price moves.",
  ],
];
const PARTS = [0.25, 0.5, 0.75, 1];
const MOVES = [-0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2]; // the prices at expiry that the table works through
const FIRST_DAYS = 60; // the expiry first shown is the first this far away: protection is mostly held for months

const typed = {}; // shares typed by hand, by ticker. Not saved: the portfolio is the lasting record.
const chosen = {}; // by ticker: { exp, put, low, call }, the expiry and the strikes picked for it

const amount = x => x.toLocaleString('en-US', { maximumFractionDigits: 4 });
const cash = (x, currency) => `${currency} ${F.int(x)}`;
const priceOf = c => c.mark ?? c.theo;
const modelTag = c =>
  c.mark == null
    ? h(
        'span',
        {
          class: 'tag',
          tiptext:
            'This contract has no usable quote right now, so its price is the model’s, read off the volatility curve.',
        },
        'MODEL',
      )
    : null;

/**
 * The whole portfolio as shares of the ticker on screen: how many of them would have moved like it
 * over the past year. Returns { shares, moving, fit, ... }, or { wait } while the market data is on
 * its way, or { why } when it cannot be worked out.
 */
function asShares(ctx, q, S) {
  const sym = q.symbol.replace('^', '');
  const { p, accounts, m, rate, valued, risk } = measure(ctx, q.symbol);
  const closes = m.history?.closes[q.symbol];
  // The portfolio's moves are in its own currency and the ticker's in the one its options trade in,
  // because that is what an option on it pays out on.
  const fit = risk && closes ? H.betaTo(risk.path.values, closes.slice(-risk.path.values.length)) : null;
  const fx = P.fxRate(p.base, q.currency, rate);
  const out = { p, accounts, m, valued, risk, fit, fx };
  const problem = m.problems.quotes || m.problems.history;
  if (problem) return { ...out, why: `The market data for the portfolio did not arrive: ${problem}`, retry: true };
  if (!m.got.quotes || !m.got.history || (!fit && Object.values(m.busy).some(Boolean))) return { ...out, wait: true };
  if (fx == null)
    return {
      ...out,
      why: `${sym} options trade in ${q.currency}. Only US and Canadian dollars can be converted here.`,
    };
  if (!fit)
    return {
      ...out,
      why: `How the portfolio moves with ${sym} could not be measured: the two share too little price history.`,
    };
  if (!(fit.beta > 0))
    return {
      ...out,
      why: `Over the past year the portfolio did not move with ${sym}: it moved ${F.num(fit.beta, 2)}% for each 1% move in ${sym}. Puts on ${sym} would not offset it.`,
    };
  const moving = valued.total * fit.beta; // what the portfolio moves like, held in the ticker (in its own currency)
  return { ...out, moving, shares: (moving * fx) / S };
}

export function render(root, ctx) {
  const { app } = ctx,
    chain = app.chain,
    q = app.quote,
    sym = q.symbol.replace('^', ''),
    S = chain?.spot ?? q.price;
  const p = ctx.prefs(
    'hedge',
    { target: 'shares', part: 1, kind: 'put', by: 'shares' },
    { target: ['shares', 'portfolio'], part: PARTS, kind: H.KINDS, by: ['shares', 'delta'] },
  );
  const set = (key, value) => {
    p[key] = value;
    ctx.savePrefs();
    ctx.rerenderView();
  };
  const whole = p.target === 'portfolio';
  // A call sold against a portfolio has no shares of this ticker behind it, so a collar is offered for shares only.
  const kinds = whole ? H.KINDS.filter(k => k !== 'collar') : H.KINDS,
    kind = kinds.includes(p.kind) ? p.kind : 'put';

  // ---- what is protected, as shares of the ticker on screen
  const owned = app.portfolio.holdings.filter(hd => ['stock', 'fund'].includes(hd.kind) && hd.symbol && hd.qty > 0);
  const count = symbol => Q.sum(owned.filter(hd => hd.symbol === symbol).map(hd => hd.qty));
  const own = count(app.symbol);
  const port = whole && app.portfolio.holdings.length ? asShares(ctx, q, S) : null;
  const shares = whole ? port?.shares : (typed[app.symbol] ?? (own || 100));

  const heldTickers = [...new Set(owned.map(hd => hd.symbol))];
  const rows = [
    h(
      'div',
      { class: 'row' },
      seg(
        [
          ['shares', `${sym} shares`, `Protect shares of ${sym} with options on ${sym}.`],
          [
            'portfolio',
            'Whole portfolio',
            `Protect everything the Portfolio view shows with options on ${sym}, sized by how the two have moved together.`,
          ],
        ],
        p.target,
        v => set('target', v),
        'Protect',
      ),
      !whole && heldTickers.length
        ? select(
            [
              ...(heldTickers.includes(app.symbol) ? [] : [[app.symbol, `${app.symbol} (not held)`]]),
              ...heldTickers.map(s => [s, `${s} · ${amount(count(s))} sh`]),
            ],
            app.symbol,
            v => ctx.load(v, 'hedge'),
            'Holding',
            'hedge:holding',
          )
        : null,
      whole
        ? null
        : numberInput({
            label: 'Shares',
            value: shares,
            min: 0,
            key: 'hedge:shares',
            onChange: v => {
              typed[app.symbol] = v;
              ctx.rerenderView();
            },
          }),
      seg(
        PARTS.map(x => [x, F.pct(x, 0)]),
        p.part,
        v => set('part', v),
        'Share of it',
      ),
      seg(
        kinds.map(k => [k, ...KIND[k]]),
        kind,
        v => set('kind', v),
        'Using',
      ),
      seg(BY, p.by, v => set('by', v), 'Count by'),
    ),
  ];
  const tools = [];
  const done = (...rest) =>
    append(
      root,
      panel(
        `Hedge with ${sym} options`,
        { cls: 'hedge-setup', code: 'HEDGE', tools, lesson: ['strategies', () => ctx.openLesson('strategies')] },
        rows,
      ),
      rest,
    );

  if (whole && !app.portfolio.holdings.length)
    return done(
      empty(
        'There are no holdings to protect yet.  ',
        btn('OPEN PORTFOLIO', () => ctx.go('portfolio'), '', 'Import holdings, link a brokerage or add them by hand'),
      ),
    );
  if (!chain)
    return done(
      ctx.noChain(),
      app.chainLoading
        ? null
        : note(
            `A hedge needs listed options. For a holding without any, the options of something that moves with it can stand in: load a ticker that has them, such as an index fund, and choose Whole portfolio.`,
          ),
    );
  if (port?.wait) return done(skeleton(`Measuring how the portfolio moves with ${sym}…`, 6));
  if (port?.why)
    return done(
      empty(
        port.why,
        '  ',
        port.retry
          ? btn(
              'RETRY',
              () => {
                port.m.failed = {};
                ctx.rerenderView();
              },
              '',
              'Ask for it again',
            )
          : null,
      ),
    );
  if (!(shares > 0)) return done(empty('Type how many shares to protect.'));

  // ---- the contracts
  const st = (chosen[app.symbol] ||= {});
  const pick = change => {
    Object.assign(st, change);
    ctx.rerenderView();
  };
  const exp =
    chain.expiries.find(e => e.label === st.exp) ||
    chain.expiries.find(e => e.days >= FIRST_DAYS) ||
    chain.expiries[chain.expiries.length - 1];
  rows.push(expiryPicker(chain.expiries, { on: e => e === exp, onPick: e => pick({ exp: e.label }), label: 'Until' }));
  const picks = H.hedgePicks(exp, kind, S, st);
  if (!picks)
    return done(
      empty(
        H.hedgePicks(exp, 'put', S, st)
          ? `${F.expiryName(exp)} lists no ${kind === 'spread' ? 'put below' : 'call above'} the put that is bought, so a ${KIND[kind][0].toLowerCase()} cannot be built there. Pick another expiry, or a plain put.`
          : `${F.expiryName(exp)} has no put with a usable price. Pick another expiry.`,
      ),
    );
  const [put] = picks[0],
    sold = picks[1]?.[0] ?? null;
  if (sold) {
    const list = H.soldChoices(exp, kind, S, put).filter(c => c === sold || Math.abs(c.strike / S - 1) < 0.5);
    rows.push(
      h(
        'div',
        { class: 'row' },
        select(
          (kind === 'spread' ? [...list].reverse() : list).map(c => [
            c.strike,
            `${F.strike(c.strike)}  (${F.signedPct(c.strike / S - 1, 0)}, about ${F.usd(priceOf(c))})`,
          ]),
          sold.strike,
          v => pick({ [kind === 'spread' ? 'low' : 'call']: +v }),
          kind === 'spread' ? 'Put sold at' : 'Call sold at',
          'hedge:sold',
        ),
        h(
          'span',
          { class: 'muted' },
          kind === 'spread'
            ? 'Below this strike the cover stops: the two puts cancel.'
            : 'Above this strike the gains on the shares go to whoever bought the call.',
        ),
      ),
    );
  }

  // ---- how many, and what they do
  const now = Date.now() / 1000;
  const unit = Q.sum(picks.map(([c, side]) => side * c.delta)); // the hedge's delta per share
  let by = p.by,
    size = H.sizeHedge({ shares, part: p.part, by, delta: unit });
  if (!size) {
    by = 'shares'; // the hedge hardly moves with the shares today, so there is no delta to count by
    size = H.sizeHedge({ shares, part: p.part, by, delta: unit });
  }
  const n = size.contracts,
    each = by === 'delta' ? M.MULT * Math.abs(unit) : M.MULT;
  const legs = picks.map(([c, side]) => M.legFromContract(c, side, n, null, now));
  const stock = M.stockLeg(1, shares, S);
  const a = M.analysePosition([stock, ...legs], { S, r: chain.rate, now, vol: exp.atmIV });
  const cost = M.positionCost(legs),
    value = shares * S; // what the hedge is sized against, in the currency the options trade in
  // What is protected, in that currency: the costs are shown as a share of it.
  const worth = whole ? port.valued.total * port.fx : value,
    thing = whole ? 'portfolio' : 'holding';
  const net = Math.round(a.greeks.delta); // the shares the hedged holding moves like today
  // What the same contracts cost at the prices on offer: the ask for what is bought, the bid for what is sold.
  const atQuotes = Q.sum(
    legs.map(l => l.side * l.qty * M.MULT * (l.side > 0 ? (l.ask > 0 ? l.ask : l.price) : l.bid > 0 ? l.bid : l.price)),
  );
  const perYear = cost > 0 ? ((cost / worth) * 365) / exp.days : null;
  const over = size.covered > 1.1; // clearly more puts than shares, not just the nearest whole contract
  const heldText = `${amount(+shares.toFixed(1))} ${whole ? 'the portfolio moves like' : 'held'}`;
  // The smallest trade there is already covers the holding twice over: say so before any other figure.
  const tooBig =
    n === 1 && size.covered >= 2
      ? h(
          'div',
          { class: 'banner', role: 'status' },
          `One contract is the smallest trade there is, and it covers 100 ${sym} shares: ${F.money(M.MULT * S)} of ${sym}. That is ${F.num(size.covered, 1)} times the ${F.money(value)} ${whole ? 'the portfolio moves like' : 'held'}, so the figures below are for a hedge far larger than what it protects. ` +
            (whole
              ? `A contract fits when 100 shares cost about what is to be protected: here, something that moves like ${sym} and trades near ${F.usd((size.want * S) / M.MULT)} a share.`
              : 'A contract fits a holding of 100 shares.'),
        )
      : null;
  tools.push(
    btn(
      'OPEN IN STRATEGY',
      () => {
        ctx.setLegs(whole ? legs : [stock, ...legs]);
        ctx.status(`The Strategy view now holds this hedge on ${sym}`);
        ctx.go('strategy');
      },
      '',
      'Put these legs in the Strategy view, in place of the legs there now, for the day-by-day grid and the what-if sliders',
    ),
  );

  const stats = h(
    'div',
    { class: 'stats big fit' },
    stat('Contracts', F.int(n), { tone: 'amber', sub: `${F.num(size.exact, 2)} before rounding`, tip: 'contract' }),
    stat('Covers at expiry', F.pct(size.covered, 0), {
      tone: over ? 'down' : '',
      sub: `${F.int(n * M.MULT)} of ${amount(+shares.toFixed(1))} shares`,
      tiptext:
        'The share of the holding the contracts cover at expiry: each one covers 100 shares. Above 100% there are more puts than shares, so below the strike the position gains as the price falls.' +
        (whole ? ` The portfolio is counted as the ${sym} shares it has moved like.` : ''),
    }),
    stat('Cancels today', F.pct(size.cancelled, 0), {
      sub: net < 0 ? `moves like ${F.int(-net)} shares sold short` : `moves like ${F.int(net)} shares`,
      tiptext:
        'The share of the holding’s day-to-day moves the hedge cancels right now, from its delta. It changes as the price and the date move.' +
        (whole ? ` For a portfolio, only the moves it shares with ${sym} are counted.` : ''),
    }),
    stat(cost >= 0 ? 'Cost' : 'You receive', F.money(Math.abs(cost)), {
      sub: `${F.pct(Math.abs(cost) / worth, 2)} of the ${thing}`,
      tip: 'debit',
    }),
    perYear != null
      ? stat('Cost per year', F.pct(perYear, 1), {
          sub: `if repeated every ${F.days(exp.days)}`,
          tiptext: `The cost as a share of the ${thing}, scaled to a full year: what protection at this price would cost if it were bought again each time it ran out.`,
        })
      : null,
    stat(whole ? 'Pays out below' : 'Protected below', F.usd(put.strike), {
      sub: `${F.signedPct(put.strike / S - 1, 1)} from ${F.usd(S)}`,
    }),
    sold
      ? stat(kind === 'spread' ? 'Cover stops at' : 'Gains stop at', F.usd(sold.strike), {
          sub: `${F.signedPct(sold.strike / S - 1, 1)} from ${F.usd(S)}`,
        })
      : null,
    // No worst case or break-even for a portfolio: it also moves for reasons the ticker does not share,
    // and nothing here limits those.
    whole
      ? null
      : stat('Worst case', F.pnl(a.maxLoss), {
          tone: 'down',
          sub: `${F.pnl(-value)} without`,
          tiptext:
            'The most the holding and the hedge together can lose by expiry, counted from today’s price. Without the hedge the holding could lose everything.',
        }),
    whole
      ? null
      : stat('Break-even', a.breakevens.length ? a.breakevens.map(F.price).join(' / ') : '—', {
          tip: 'breakeven',
          sub: `at ${F.date(a.horizon)}`,
        }),
    stat('Time cost', F.pnl(a.greeks.theta) + '/day', { tip: 'theta', tone: tone(a.greeks.theta) }),
  );

  // ---- the levels to choose from
  const levelRows = H.protectionLevels(exp, S, put).map(c => {
    const sized = H.sizeHedge({ shares, part: p.part, by, delta: c.delta });
    return { c, sized, cost: sized ? sized.contracts * M.MULT * priceOf(c) : null };
  });
  const levels = table(
    [
      { label: 'Put strike', cls: 'l', cell: r => [h('b', null, F.usd(r.c.strike)), modelTag(r.c)] },
      { label: 'From here', cell: r => F.signedPct(r.c.strike / S - 1, 1) },
      {
        label: 'Price',
        tiptext: 'For one share, at the middle of the bid and the ask. One contract costs 100 times this.',
        cell: r => F.price(priceOf(r.c)),
      },
      { label: 'Delta', tip: 'delta', cell: r => F.num(r.c.delta, 2) },
      { label: 'Ends below', tip: 'probitm', cell: r => F.pct(r.c.probITM, 0) },
      { label: 'Contracts', cell: r => (r.sized ? F.int(r.sized.contracts) : '—') },
      { label: 'Cost', cell: r => F.money(r.cost) },
      { label: `Of the ${thing}`, cell: r => (r.cost != null ? F.pct(r.cost / worth, 2) : '—') },
      {
        label: 'Per year',
        tiptext: `The cost as a share of the ${thing}, scaled to a full year.`,
        cell: r => (r.cost != null ? F.pct(((r.cost / worth) * 365) / exp.days, 1) : '—'),
      },
    ],
    levelRows,
    { onRow: r => pick({ put: r.c.strike }), rowClass: r => (r.c === put ? 'on' : '') },
  );

  // ---- how the size was worked out
  const name = c => `${sym} ${F.contractName(c)}`;
  const lines = [];
  if (whole) {
    const { p: view, accounts, valued, risk, fit, fx, moving } = port;
    lines.push(
      {
        k: 'Portfolio',
        text: `${cash(valued.total, view.base)}: ${view.account === 'all' ? (accounts.length > 1 ? 'all accounts' : 'every holding') : view.account}, as the Portfolio view shows it.`,
      },
      {
        k: `Moves with ${sym}`,
        text: `From ${F.dateLong(risk.from)} to ${F.dateLong(risk.to)} it moved about ${F.num(fit.beta, 2)}% for each 1% move in ${sym}: it has risen and fallen like ${cash(moving, view.base)} held in ${sym}. ${sym} accounted for about ${F.pct(fit.corr ** 2, 0)} of the portfolio’s day-to-day swings, and a hedge on ${sym} does nothing about the rest.`,
      },
      {
        k: `In ${sym} shares`,
        text: `${view.base === q.currency ? `${cash(moving, view.base)} is` : `${cash(moving, view.base)} is ${cash(moving * fx, q.currency)} at today’s exchange rate,`} the value of ${F.num(shares, 1)} ${sym} shares at ${F.usd(S)}. The hedge is sized as if those were held.`,
      },
    );
    if (risk.left.length)
      lines.push({
        k: 'Left out',
        tone: 'warn',
        text: `${risk.left.join(', ')} ${risk.left.length === 1 ? 'has' : 'have'} too little price history to measure, so the figure above rests on ${F.pct(risk.covered, 0)} of the portfolio.`,
      });
  } else
    lines.push({
      k: 'Holding',
      text:
        `${amount(shares)} ${sym} shares, worth ${F.money(value)} at ${F.usd(S)}. ` +
        (typed[app.symbol] != null && own && typed[app.symbol] !== own
          ? `Your portfolio lists ${amount(own)}.`
          : own
            ? 'The count comes from your portfolio.'
            : `${sym} is not in your portfolio, so this is an example: type your own number of shares above.`),
    });
  lines.push(
    { k: 'To protect', text: `${F.pct(p.part, 0)} of it: ${amount(+size.want.toFixed(1))} shares.` },
    {
      k: 'One contract',
      text:
        by === 'delta'
          ? `It covers 100 shares at expiry, but today this hedge moves only ${F.num(Math.abs(unit), 3)} for each $1 move in ${sym} (its delta), so one contract cancels the moves of ${F.num(each, 1)} shares.`
          : 'Covers 100 shares. Below the strike it gains a dollar for every dollar those shares lose by expiry.',
    },
    {
      k: 'Contracts',
      tone: over ? 'warn' : '',
      text:
        `${amount(+size.want.toFixed(1))} ÷ ${F.num(each, by === 'delta' ? 1 : 0)} = ${F.num(size.exact, 2)}. Options trade in whole contracts, so ${F.plural(n, 'contract')}, covering ${F.int(n * M.MULT)} shares at expiry. ` +
        (over
          ? `That is more than the ${heldText}: below ${F.usd(put.strike)} the extra puts gain as ${sym} falls, and the premium for them is paid either way.`
          : `That is ${F.pct(size.covered, 0)} of the ${heldText}.`),
    },
    {
      k: 'The trade',
      text:
        picks
          .map(
            ([c, side]) =>
              `${side > 0 ? 'Buy' : 'Sell'} to open ${F.int(n)} × ${name(c)} at about ${F.usd(priceOf(c))} a share: ${F.money(n * M.MULT * priceOf(c))} ${side > 0 ? 'paid' : 'received'}.`,
          )
          .join(' ') +
        (sold ? ` Net ${cost >= 0 ? 'cost' : 'credit'}: ${F.money(Math.abs(cost))}.` : '') +
        (Math.abs(atQuotes - cost) > 0.5
          ? ` At the bid and ask on offer now it comes to ${F.money(Math.abs(atQuotes))} ${atQuotes >= 0 ? 'paid' : 'received'}.`
          : ''),
    },
  );
  if (by !== p.by)
    lines.push({
      k: 'Counted by shares',
      tone: 'warn',
      text: 'This hedge hardly moves with the shares today, so there is no delta to count by. The contracts are counted by shares covered.',
    });
  if (a.maxLoss === -Infinity)
    lines.push({
      k: 'Uncovered calls',
      tone: 'warn',
      text: `More calls are sold than the shares held can cover. Above ${F.usd(sold.strike)} the loss on the extra calls grows without limit, and brokers require margin approval for that.`,
    });

  // ---- with and without it
  const bare = a.grid.map(x => (x - S) * shares);
  const outcomes = MOVES.map(move => {
    const without = value * move,
      added = M.positionPnl(legs, S * (1 + move), a.horizon, chain.rate); // the options' own result, after their cost
    return { move, without, added, hedged: without + added };
  });
  // Rounded to the cent first, so that two cells holding the same amount never print a dollar apart.
  const amountCell = x => h('span', { class: tone(x) }, F.pnl(Math.round(x * 100) / 100));
  const payoff = chart('tall');
  done(
    tooBig,
    stats,
    panel(
      `Protection levels for ${F.expiryName(exp)}`,
      { cls: 's7 flush', code: F.days(exp.days).toUpperCase() },
      levels,
      note(
        `Click a row to move the put that is bought. A lower strike costs less and leaves more of a fall uncovered. "Ends below" is the chance the market gives ${sym} of finishing under that strike.`,
      ),
    ),
    panel('How the size is worked out', { cls: 's5' }, story(lines)),
    panel(
      `With and without the hedge, on ${F.dateLong(exp.date)}`,
      { cls: 's8', code: 'P/L' },
      payoff,
      note(
        'White: the holding with the hedge, at expiry. Dotted: the same holding with no hedge. Amber dashes: the hedged holding if the move happened today. The shaded band is the market’s typical range by that date.' +
          (whole
            ? ` The holding here is the part of the portfolio that moves with ${sym}, counted in ${q.currency}; the rest of the portfolio is not on the chart.`
            : ''),
      ),
    ),
    panel(
      'At expiry',
      { cls: 's4 flush' },
      table(
        [
          {
            label: `${sym} at`,
            cls: 'l',
            cell: r => [F.usd(S * (1 + r.move)), h('span', { class: 'muted' }, `  ${F.signedPct(r.move, 0)}`)],
          },
          {
            label: 'No hedge',
            tiptext: whole
              ? `What the portfolio makes or loses at that price if it keeps moving with ${sym} as it did over the past year.`
              : undefined,
            cell: r => amountCell(r.without),
          },
          { label: 'Hedged', cell: r => amountCell(r.hedged) },
          {
            label: 'Difference',
            tiptext: 'What the hedge added or took away at that price, after its cost.',
            cell: r => amountCell(r.added),
          },
        ],
        outcomes,
        { rowClass: r => (r.move === 0 ? 'on' : '') },
      ),
    ),
    note(
      'What this leaves out. Options trade in whole contracts of 100 shares, so a small holding cannot be matched exactly. A hedge counted by today’s moves drifts as the price and the date change, and one counted by shares is exact only at expiry. A call that is sold can be assigned early, most often just before a dividend. Costs here use the middle of the bid and the ask: a real order fills nearer the ask when buying and the bid when selling, plus commission.' +
        (whole
          ? ` The portfolio figures rest on how it moved with ${sym} over the past year, which will not repeat exactly, and the exchange rate moves the result too.`
          : '') +
        ' This is arithmetic on what you chose, not advice, and nothing here places an order.',
    ),
  );
  drawPayoff(payoff, a, {
    spot: S,
    showRange: true,
    lines: [{ name: 'With no hedge', y: bare, color: C.ink2 }],
  });
}
