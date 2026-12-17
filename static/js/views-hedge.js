// Hedge view: sizes an options hedge on the ticker on screen, and teaches how. What it protects is
// either your shares of that ticker, or the whole portfolio counted as the shares of the ticker it
// moves like. The screen reads top to bottom: five numbered choices, then the answer.
//   1 protect   2 until   3 floor   4 hedge with   5 count
// hedge.js picks the contracts and counts them, model.js works out what the hedged holding makes
// or loses, views-portfolio.js supplies the portfolio's value and its year of moves, and
// hedge-teacher.js holds the words: the answer in plain English and the teacher's steps.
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
import { answer, STEPS } from './hedge-teacher.js';

const KIND = {
  put: ['Put', 'Buy puts. Below the floor they pay back, dollar for dollar, what the shares lose.'],
  spread: ['Put spread', 'Buy a put and sell a lower one. It costs less, and the cover stops at the lower strike.'],
  collar: [
    'Collar',
    'Buy a put and sell a call above the price. The call helps pay for the put, and gives up the gains above its strike.',
  ],
};
const BY = [
  [
    'shares',
    '1 per 100 shares',
    'One contract for every 100 shares. On the last day the puts make up, dollar for dollar, what those shares lost below the floor.',
  ],
  [
    'delta',
    'By today’s moves',
    'Enough contracts to offset the moves of the holding today (its delta). That takes more contracts, and the number goes out of date as the price moves.',
  ],
];
const PARTS = [0.25, 0.5, 0.75, 1];
const FLOORS = [0, -0.05, -0.1, -0.15, -0.2]; // the floors offered as buttons, as moves from today's price
const MOVES = [-0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2]; // the prices at expiry that the table works through

const typed = {}; // shares typed by hand, by ticker. Not saved: the portfolio is the lasting record.
const chosen = {}; // by ticker: { exp, put, low, call }, the expiry and the strikes picked for it
/** The teacher: whether it is open, the step it is on, and the hedge as it stood when that step began. */
const teach = { on: false, step: 0, before: null };

const amount = x => x.toLocaleString('en-US', { maximumFractionDigits: 4 });
const cash = (x, currency) => `${currency} ${F.int(x)}`;
const priceOf = H.priceOf;
/** Text with its *starred* stretches in bold. */
const bold = text => text.split('*').map((part, i) => (i % 2 ? h('b', null, part) : part));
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

// ---------------------------------------------------------------- the teacher

/**
 * Put the teacher on a step. Every step starts from the same simple hedge (100 shares, a put, one
 * contract per 100 shares), so each one changes a single thing and the numbers before and after
 * can be compared.
 */
function begin(ctx, step) {
  Object.assign(ctx.prefs('hedge', {}), { target: 'shares', part: 1, kind: 'put', by: 'shares', met: true });
  ctx.savePrefs();
  typed[ctx.app.symbol] = 100;
  delete chosen[ctx.app.symbol]; // back to the date and the floor first shown
  Object.assign(teach, { on: true, step, before: null });
}
const enter = (ctx, step) => {
  begin(ctx, step);
  ctx.rerenderView();
};
/** Open this view with the teacher on its first step: the button in the hedging lesson. */
export function startTeacher(ctx) {
  begin(ctx, 0);
  ctx.go('hedge');
}

/** The teacher's panel. v is the hedge on screen in numbers, or null while there is none to talk about. */
function teacherPanel(ctx, v) {
  const step = STEPS[teach.step],
    last = teach.step === STEPS.length - 1,
    before = teach.before;
  const tried = !!(v && before && step.done?.(before, v));
  const from = before ?? v; // the explanation is about the hedge the step began with; `after` says what changed
  const task = from ? step.task?.(from) : null;
  const close = () => {
    teach.on = false;
    for (const symbol in typed) delete typed[symbol]; // the example's round 100 shares go with it
    ctx.rerenderView();
  };
  const para = text => h('p', null, bold(text));
  return panel(
    `Teacher: step ${teach.step + 1} of ${STEPS.length}`,
    {
      cls: 'teacher',
      tools: btn('✕ CLOSE', close, 'ghost', 'Close the teacher. The TEACHER button brings it back.'),
    },
    h('h3', null, step.title),
    from
      ? step.say(from).map(para)
      : h(
          'p',
          { class: 'muted' },
          'This step uses the numbers of a hedge, and there is none on screen yet. See below.',
        ),
    task ? h('p', { class: tried ? 'try did' : 'try' }, h('b', null, tried ? '✓ Done: ' : 'Try it: '), task) : null,
    tried ? step.after(before, v).map(para) : null,
    h(
      'div',
      { class: 'row nav' },
      // The keys keep the keyboard's place on the button through the redraw that each press causes.
      teach.step ? btn('← BACK', () => enter(ctx, teach.step - 1), '', null, 'teach:back') : null,
      last
        ? btn('✓ FINISH', close, 'primary', null, 'teach:next')
        : btn('NEXT →', () => enter(ctx, teach.step + 1), 'primary', null, 'teach:next'),
      h(
        'span',
        { class: 'dots', 'aria-hidden': 'true' },
        STEPS.map((_, i) => h('i', { class: i === teach.step ? 'on' : i < teach.step ? 'past' : '' })),
      ),
    ),
  );
}

/** Shown until the teacher has been opened or turned down once. sym is null when the ticker lists no options. */
const invitation = (ctx, sym, p) =>
  h(
    'div',
    { class: 'banner ok invite' },
    h(
      'span',
      null,
      `New to hedging? The teacher walks through this screen in ${STEPS.length} short steps, on live ${sym ? sym + ' ' : ''}prices.`,
    ),
    btn('START THE TEACHER', () => enter(ctx, 0), 'primary'),
    btn(
      'NOT NOW',
      () => {
        p.met = true;
        ctx.savePrefs();
        ctx.rerenderView();
      },
      'ghost',
      'Hide this. The TEACHER button stays in the panel below.',
    ),
  );

// ---------------------------------------------------------------- the portfolio as shares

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

// ---------------------------------------------------------------- the view

export function render(root, ctx) {
  const { app } = ctx,
    chain = app.chain,
    q = app.quote,
    sym = q.symbol.replace('^', ''),
    S = chain?.spot ?? q.price;
  const p = ctx.prefs(
    'hedge',
    { target: 'shares', part: 1, kind: 'put', by: 'shares', met: false },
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
  const step = teach.on ? STEPS[teach.step] : null;
  if (teach.on && typed[app.symbol] == null) typed[app.symbol] = 100; // the teacher's example is a round 100 shares

  // ---- 1: what is protected, as shares of the ticker on screen
  const owned = app.portfolio.holdings.filter(hd => ['stock', 'fund'].includes(hd.kind) && hd.symbol && hd.qty > 0);
  const count = symbol => Q.sum(owned.filter(hd => hd.symbol === symbol).map(hd => hd.qty));
  const own = count(app.symbol);
  const port = whole && app.portfolio.holdings.length ? asShares(ctx, q, S) : null;
  const shares = whole ? port?.shares : (typed[app.symbol] ?? (own || 100));
  const heldTickers = [...new Set(owned.map(hd => hd.symbol))];

  /** One numbered row of choices. The teacher lights up the row its step is about. */
  const row = (number, name, ...kids) =>
    h(
      'div',
      { class: step?.where === name ? 'choice hot' : 'choice' },
      h('span', { class: 'step', 'aria-hidden': 'true' }, number),
      h('div', { class: 'row' }, kids),
    );
  const hint = text => h('span', { class: 'hint' }, text);
  const rows = [
    row(
      1,
      'protect',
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
        'How much of it',
      ),
    ),
  ];
  const tools = [];
  let reading = null; // the hedge on screen in numbers, once there is one: the answer and the teacher speak from it
  const done = (...rest) =>
    append(
      root,
      teach.on ? teacherPanel(ctx, reading) : p.met ? null : invitation(ctx, chain ? sym : null, p),
      panel(
        `Hedge with ${sym} options`,
        {
          cls: 'hedge-setup',
          code: 'HEDGE',
          tools: [
            teach.on
              ? null
              : btn(
                  'TEACHER',
                  () => enter(ctx, 0),
                  '',
                  `Learn this screen in ${STEPS.length} short steps, on live numbers`,
                ),
            tools,
          ],
          lesson: ['hedging', () => ctx.openLesson('hedging')],
        },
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
            `A hedge needs listed options, and ${sym} has none here. The options of something that moves with it can stand in: load a ticker that has them, such as a fund that follows the market, and choose Whole portfolio.  `,
            btn(
              'TRY IT ON SPY',
              () => ctx.load('SPY', 'hedge'),
              '',
              'Open SPY, a fund that follows the S&P 500, in this view',
            ),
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
  if (!(shares > 0)) return done(empty('Type how many shares to protect, in row 1.'));

  // ---- 2 to 5: until when, from what price down, with what, and how the contracts are counted
  const st = (chosen[app.symbol] ||= {});
  const pick = change => {
    Object.assign(st, change);
    ctx.rerenderView();
  };
  const exp = chain.expiries.find(e => e.label === st.exp) || H.firstExpiry(chain.expiries);
  const put = H.hedgePicks(exp, 'put', S, st)?.[0][0] ?? null; // the floor, whatever is sold against it
  const picks = put && H.hedgePicks(exp, kind, S, st);
  const sold = picks?.[1]?.[0] ?? null;
  const drop = put ? 1 - put.strike / S : 0;
  const fromToday = d => (d > 0.0005 ? `${F.pct(d)} below` : d < -0.0005 ? `${F.pct(-d)} above` : 'at');
  /** A floor as a button: "$310.00 · 5% below". */
  const chip = c => {
    const d = 1 - c.strike / S;
    return `${F.usd(c.strike)} · ${Math.abs(d) < 0.005 ? 'at the price' : `${F.pct(Math.abs(d), 0)} ${d > 0 ? 'below' : 'above'}`}`;
  };

  rows.push(
    row(
      2,
      'until',
      expiryPicker(chain.expiries, { on: e => e === exp, onPick: e => pick({ exp: e.label }), label: 'Until' }),
    ),
  );
  if (put)
    rows.push(
      row(
        3,
        'floor',
        seg(
          H.protectionLevels(exp, S, put, FLOORS).map(c => [
            c.strike,
            chip(c),
            `A put with this strike costs about ${F.usd(priceOf(c))} a share`,
          ]),
          put.strike,
          v => pick({ put: v }),
          'Floor',
        ),
        hint(
          `Below ${F.usd(put.strike)} the put pays. A lower floor costs less and leaves more of a fall to you. The table further down has more floors.`,
        ),
      ),
    );
  rows.push(
    row(
      4,
      'with',
      seg(
        kinds.map(k => [k, ...KIND[k]]),
        kind,
        v => set('kind', v),
        'Hedge with',
      ),
      sold
        ? select(
            (kind === 'spread' ? [...H.soldChoices(exp, kind, S, put)].reverse() : H.soldChoices(exp, kind, S, put))
              .filter(c => c === sold || Math.abs(c.strike / S - 1) < 0.5)
              .map(c => [
                c.strike,
                `${F.strike(c.strike)}  (${F.signedPct(c.strike / S - 1, 0)}, about ${F.usd(priceOf(c))})`,
              ]),
            sold.strike,
            v => pick({ [kind === 'spread' ? 'low' : 'call']: +v }),
            kind === 'spread' ? 'Put sold at' : 'Call sold at',
            'hedge:sold',
          )
        : null,
      hint(
        kind === 'spread' && sold
          ? 'Below the strike of the put that is sold, the cover stops: the two puts cancel.'
          : kind === 'collar' && sold
            ? 'Above the strike of the call that is sold, the gains on the shares go to its buyer.'
            : KIND[kind][1],
      ),
    ),
    row(
      5,
      'count',
      seg(BY, p.by, v => set('by', v), 'Count'),
      hint(BY.find(b => b[0] === p.by)[2]),
    ),
  );
  if (!picks)
    return done(
      empty(
        put
          ? `${F.expiryName(exp)} lists no ${kind === 'spread' ? 'put below' : 'call above'} the put that is bought, so a ${KIND[kind][0].toLowerCase()} cannot be built there. Pick another date in row 2, or a plain put in row 4.`
          : `${F.expiryName(exp)} has no put with a usable price. Pick another date in row 2.`,
      ),
    );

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
  const round1 = amount(+shares.toFixed(1)),
    heldText = `${round1} ${whole ? 'the portfolio moves like' : 'held'}`;
  reading = {
    sym,
    S,
    whole,
    thing,
    kind,
    by,
    shares,
    value,
    want: size.want,
    worth,
    n,
    exact: size.exact,
    covers: n * M.MULT,
    covered: size.covered,
    cancelled: size.cancelled,
    net,
    date: exp.date,
    days: exp.days,
    K: put.strike,
    putName: F.contractName(put),
    sold: sold ? { strike: sold.strike, name: F.contractName(sold) } : null,
    cost,
    maxLoss: a.maxLoss,
    maxProfit: a.maxProfit,
    tooBig: n === 1 && size.covered >= 2, // the smallest trade there is already covers the holding twice over
    port: whole ? { beta: port.fit.beta, r2: port.fit.corr ** 2 } : null,
    holdings: app.portfolio.holdings.length,
  };
  if (teach.on && teach.before?.sym !== sym) teach.before = reading; // the step starts from here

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

  // ---- the answer, in words and then in figures
  const said = answer(reading);
  const answerPanel = panel(
    'The answer',
    { cls: ['s8 answer', said.warn ? 'warn' : '', step?.where === 'answer' ? 'hot' : ''].join(' ') },
    h('p', { class: 'head' }, said.head),
    said.lines.map(line => h('p', null, bold(line))),
  );
  const stats = h(
    'div',
    { class: 'stats big fit' },
    stat('Contracts', F.int(n), { tone: 'amber', sub: `${F.num(size.exact, 2)} before rounding`, tip: 'contract' }),
    stat(cost >= 0 ? 'Cost' : 'You receive', F.money(Math.abs(cost)), {
      sub: `${F.pct(Math.abs(cost) / worth, 2)} of the ${thing}`,
      tip: 'debit',
    }),
    stat(whole ? 'Pays out below' : 'Floor', F.usd(put.strike), {
      sub: `${fromToday(drop)} today’s ${F.usd(S)}`,
      tiptext: `The strike of the put that is bought. If ${sym} ends below it, the put pays the difference for every share it covers.`,
    }),
    sold
      ? stat(kind === 'spread' ? 'Cover stops at' : 'Gains stop at', F.usd(sold.strike), {
          sub: `${fromToday(1 - sold.strike / S)} today’s ${F.usd(S)}`,
          tiptext:
            kind === 'spread'
              ? 'The strike of the put that is sold. Below it the two puts cancel, so the hedge pays no more.'
              : 'The strike of the call that is sold. Above it the gains on the shares go to the buyer of the call.',
        })
      : null,
    // No worst case or break-even for a portfolio: it also moves for reasons the ticker does not share,
    // and nothing here limits those.
    whole
      ? null
      : stat('Most you can lose', F.pnl(a.maxLoss), {
          tone: 'down',
          sub: `${F.pnl(-value)} with no hedge`,
          tiptext:
            'The most the shares and the hedge together can lose by the last day, counted from today’s price. With no hedge the shares could lose everything.',
        }),
    whole || kind !== 'collar'
      ? null
      : stat('Most you can make', F.pnl(a.maxProfit), {
          tone: 'up',
          sub: `by ${F.date(a.horizon)}`,
          tiptext:
            'The most the shares and the hedge together can make by the last day: the call that is sold takes the rest.',
        }),
    whole
      ? null
      : stat('Break-even', a.breakevens.length ? a.breakevens.map(F.price).join(' / ') : '—', {
          tip: 'breakeven',
          sub: `at ${F.date(a.horizon)}`,
        }),
    stat('Covers', `${F.int(n * M.MULT)} shares`, {
      tone: over ? 'down' : '',
      sub:
        size.covered >= 2
          ? `${F.num(size.covered, 1)} times the ${heldText}`
          : `${F.pct(size.covered, 0)} of the ${heldText}`,
      tiptext:
        'The shares the contracts cover on the last day: each one covers 100. More than is held means more puts than shares, so below the floor the position gains as the price falls.' +
        (whole ? ` The portfolio is counted as the ${sym} shares it has moved like.` : ''),
    }),
    stat('Moves today like', net < 0 ? `${F.int(-net)} short` : `${F.int(net)} shares`, {
      sub: `not ${round1}: ${F.pct(size.cancelled, 0)} offset`,
      tiptext:
        'Before the last day a put moves less than the shares do. This is how many shares the holding with its hedge moves like right now, from its delta. It changes as the price and the date move.' +
        (whole ? ` For a portfolio, only the moves it shares with ${sym} are counted.` : ''),
    }),
    perYear != null
      ? stat('Cost per year', F.pct(perYear, 1), {
          sub: `if bought again every ${F.days(exp.days)}`,
          tiptext: `The cost as a share of the ${thing}, scaled to a full year: what protection at this price would cost if it were bought again each time it ran out.`,
        })
      : null,
    stat('Time cost', F.pnl(a.greeks.theta) + '/day', { tip: 'theta', tone: tone(a.greeks.theta) }),
  );

  // ---- with and without it
  const bare = a.grid.map(x => (x - S) * shares);
  const outcomes = MOVES.map(move => {
    const without = value * move,
      added = M.positionPnl(legs, S * (1 + move), a.horizon, chain.rate); // the options' own result, after their cost
    return { move, without, added, hedged: without + added };
  });
  // Rounded to the cent first, so that two cells holding the same amount never print a dollar apart.
  const amountCell = x => h('span', { class: tone(x) }, F.pnl(Math.round(x * 100) / 100));
  const outcomesPanel = panel(
    `What you make or lose by ${F.date(exp.date)}`,
    { cls: 's4 flush' },
    table(
      [
        {
          label: `${sym} ends at`,
          cls: 'l',
          cell: r => [F.usd(S * (1 + r.move)), h('span', { class: 'muted' }, `  ${F.signedPct(r.move, 0)}`)],
        },
        {
          label: whole ? 'No hedge' : 'Shares alone',
          tiptext: whole
            ? `What the portfolio makes or loses at that price if it keeps moving with ${sym} as it did over the past year.`
            : 'What the shares make or lose at that price with no hedge.',
          cell: r => amountCell(r.without),
        },
        { label: 'With the hedge', cell: r => amountCell(r.hedged) },
        {
          label: 'Hedge added',
          tiptext: 'What the hedge added or took away at that price, after its cost.',
          cell: r => amountCell(r.added),
        },
      ],
      outcomes,
      { rowClass: r => (r.move === 0 ? 'on' : '') },
    ),
  );

  // ---- the floors to choose from
  const levelRows = H.protectionLevels(exp, S, put).map(c => {
    const sized = H.sizeHedge({ shares, part: p.part, by, delta: c.delta });
    return { c, sized, cost: sized ? sized.contracts * M.MULT * priceOf(c) : null };
  });
  const levels = table(
    [
      {
        label: 'Floor',
        cls: 'l',
        tiptext: 'The strike of the put that is bought.',
        cell: r => [h('b', null, F.usd(r.c.strike)), modelTag(r.c)],
      },
      { label: 'From today', cell: r => F.signedPct(r.c.strike / S - 1, 1) },
      {
        label: 'Price',
        tiptext: 'For one share, at the middle of the bid and the ask. One contract costs 100 times this.',
        cell: r => F.price(priceOf(r.c)),
      },
      by === 'delta' ? { label: 'Delta', tip: 'delta', cell: r => F.num(r.c.delta, 2) } : null,
      {
        label: 'Chance it pays',
        tiptext: `The chance the market gives ${sym} of ending below that floor, which is when the put pays anything.`,
        cell: r => F.pct(r.c.probITM, 0),
      },
      { label: 'Contracts', cell: r => (r.sized ? F.int(r.sized.contracts) : '—') },
      {
        label: kind === 'put' ? 'Cost' : 'Put alone',
        tiptext: kind === 'put' ? undefined : 'What the puts cost before anything is sold against them.',
        cell: r => F.money(r.cost),
      },
      { label: `Of the ${thing}`, cell: r => (r.cost != null ? F.pct(r.cost / worth, 2) : '—') },
      {
        label: 'Per year',
        tiptext: `The cost as a share of the ${thing}, scaled to a full year.`,
        cell: r => (r.cost != null ? F.pct(((r.cost / worth) * 365) / exp.days, 1) : '—'),
      },
    ].filter(Boolean),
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
        (teach.on
          ? 'The teacher uses a round number of shares as its example.'
          : typed[app.symbol] != null && own && typed[app.symbol] !== own
            ? `Your portfolio lists ${amount(own)}.`
            : own
              ? 'The count comes from your portfolio.'
              : `${sym} is not in your portfolio, so this is an example: type your own number of shares in row 1.`),
    });
  lines.push(
    { k: 'To protect', text: `${F.pct(p.part, 0)} of it: ${amount(+size.want.toFixed(1))} shares.` },
    {
      k: 'One contract',
      text:
        by === 'delta'
          ? `It covers 100 shares on the last day, but today this hedge moves only ${F.num(Math.abs(unit), 3)} for each $1 move in ${sym} (its delta), so one contract offsets the moves of ${F.num(each, 1)} shares.`
          : 'Covers 100 shares. Below the floor it gains a dollar for every dollar those shares lose by the last day.',
    },
    {
      k: 'Contracts',
      tone: over ? 'warn' : '',
      text:
        `${amount(+size.want.toFixed(1))} ÷ ${F.num(each, by === 'delta' ? 1 : 0)} = ${F.num(size.exact, 2)}. Options trade in whole contracts, so ${F.plural(n, 'contract')}, covering ${F.int(n * M.MULT)} shares on the last day. ` +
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
      text: 'This hedge hardly moves with the shares today, so there is no delta to count by. The contracts are counted 1 per 100 shares.',
    });
  if (a.maxLoss === -Infinity)
    lines.push({
      k: 'Uncovered calls',
      tone: 'warn',
      text: `More calls are sold than the shares held can cover. Above ${F.usd(sold.strike)} the loss on the extra calls grows without limit, and brokers require margin approval for that.`,
    });

  const payoff = chart('tall');
  done(
    answerPanel,
    outcomesPanel,
    stats,
    panel(
      `Other floors for ${F.expiryName(exp)}`,
      { cls: 's7 flush', code: F.days(exp.days).toUpperCase() },
      levels,
      note(
        `Click a row to move the floor there. A lower floor costs less and leaves more of a fall to you. "Chance it pays" is the chance the market gives ${sym} of ending below that floor.`,
      ),
    ),
    panel('How the number of contracts is worked out', { cls: 's5' }, story(lines)),
    panel(
      `With and without the hedge, on ${F.dateLong(exp.date)}`,
      { code: 'P/L' },
      payoff,
      note(
        'White: the holding with the hedge, on the last day. Dotted: the same holding with no hedge. Amber dashes: the hedged holding if the move happened today. The shaded band is the market’s typical range by that date.' +
          (whole
            ? ` The holding here is the part of the portfolio that moves with ${sym}, counted in ${q.currency}; the rest of the portfolio is not on the chart.`
            : ''),
      ),
    ),
    note(
      'What this leaves out. Options trade in whole contracts of 100 shares, so a small holding cannot be matched exactly. A hedge counted by today’s moves drifts as the price and the date change, and one counted by shares is exact only on the last day. A call that is sold can be assigned early, most often just before a dividend. Costs here use the middle of the bid and the ask: a real order fills nearer the ask when buying and the bid when selling, plus commission.' +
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
