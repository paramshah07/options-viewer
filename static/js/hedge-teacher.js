// The words of the Hedge view: the answer in plain English, and the teacher's steps. Pure functions
// from a reading of the hedge on screen to text: no DOM, no network. Checked by tests.mjs.
// In every text a *starred* stretch is shown in bold.
//
// The reading `v` (views-hedge.js builds it):
//   sym, S            the ticker and its price
//   whole             true when the whole portfolio is protected, false for shares of the ticker
//   thing             'holding' or 'portfolio': what to call the thing protected
//   kind, by          'put' | 'spread' | 'collar', and 'shares' | 'delta': how the contracts are counted
//   shares, value     the shares protected (for a portfolio: the shares it has moved like) and their worth
//   want              the shares the hedge was asked to offset: shares times the part chosen
//   worth             what is protected, in the currency the options trade in
//   n, exact          the contracts, and the number before rounding
//   covers, covered   the shares they cover at expiry (n x 100), and that as a share of `shares`
//   cancelled, net    the share of today's moves they offset, and the shares the hedged holding moves like
//   date, days        the expiry
//   K, putName        the bought put: its strike, and its name ("Feb 19 310 put")
//   sold              null, or { strike, name } of the put or call that is sold
//   cost              what the hedge costs in all; negative when it pays
//   maxLoss, maxProfit  the least and the most the shares and the hedge make together by expiry
//   tooBig            one contract covers at least twice what is protected
//   port              for a portfolio: { beta, r2 }, its move per 1% move of the ticker, and the share
//                     of its swings that went with the ticker
//   holdings          how many holdings the portfolio has
import * as F from './fmt.js';

const count = x => x.toLocaleString('en-US', { maximumFractionDigits: 1 });
const s = n => (n === 1 ? '' : 's');
/** The verb ending that goes with n things: "1 put pays", "2 puts pay". */
const es = n => (n === 1 ? 's' : '');
const below = v => 1 - v.K / v.S;
const floorText = v => {
  const d = below(v);
  return d > 0.0005
    ? `${F.pct(d)} under today’s price`
    : d < -0.0005
      ? `${F.pct(-d)} above today’s price`
      : 'at today’s price';
};
const daysOf = v => `${Math.round(v.days)} days`;

/**
 * The hedge on screen in a few plain sentences: { head, lines, warn }. warn marks the case where
 * the smallest trade there is, one contract, is far bigger than what it protects.
 */
export function answer(v) {
  const { sym, n } = v;
  const until = F.dateLong(v.date);
  const held = v.whole
    ? `the ${count(v.shares)} ${sym} shares your portfolio has moved like`
    : `your ${count(v.shares)} ${sym} shares`;
  const paid = Math.abs(v.cost);

  if (v.tooBig)
    return {
      warn: true,
      head: `One contract is too big for this ${v.thing}.`,
      lines: [
        `The smallest trade there is, 1 contract, covers 100 ${sym} shares: ${F.money(100 * v.S)} of ${sym}. ` +
          (v.whole
            ? `Your portfolio has moved like ${count(v.shares)} ${sym} shares, worth ${F.money(v.value)}.`
            : `You have ${count(v.shares)} here, worth ${F.money(v.value)}.`) +
          ` The contract is *${F.num(v.covered, 1)} times* that.`,
        (v.cost >= 0
          ? `It would cost about ${F.money(paid)}, ${F.pct(paid / v.worth)} of the ${v.thing}, and most of that would pay for cover on shares that are not there.`
          : `Most of its cover would be for shares that are not there.`) +
          ' The figures below show what that one contract would do.',
        v.whole
          ? `A contract fits when 100 shares of what it is written on cost about what is to be protected: here, something that moves like ${sym} and trades near ${F.usd((v.want * v.S) / 100)} a share.`
          : 'A contract fits a holding of about 100 shares.',
      ],
    };

  const all = v.covers >= v.shares;
  const cover = all ? `all of ${held}` : `${F.int(v.covers)} of ${held}`;
  const extra =
    v.covers > v.shares * 1.1
      ? ` It covers ${F.int(v.covers)} shares, which is more than that: the extra cover is paid for too.`
      : '';
  const sized = v.whole
    ? `It is sized for ${held} and runs until *${until}*.${extra}`
    : `It insures ${cover} until *${until}*.${extra}`;
  const lose = Number.isFinite(v.maxLoss) ? F.money(-v.maxLoss) : null;
  const shared = v.whole
    ? `It offsets only the moves the portfolio shares with ${sym}: about ${F.pct(v.port.r2, 0)} of its swings over the past year. The rest is untouched.`
    : null;
  const spent = v.cost >= 0 ? `the ${F.money(paid)} is spent` : `you keep the ${F.money(paid)}`;
  const byDelta =
    v.by === 'delta'
      ? `Counted by today’s moves: ${F.plural(n, 'contract')} offset${es(n)} about ${F.pct(v.cancelled, 0)} of the ${v.thing}’s moves today. That share changes as the price does.`
      : null;
  let head, lines;

  if (v.kind === 'put') {
    head = `Buy ${F.int(n)} × ${sym} ${v.putName}: about ${F.money(paid)}.`;
    lines = [
      sized,
      `If ${sym} is below *${F.usd(v.K)}* that day (${floorText(v)}), the put${s(n)} pay${es(n)} back every dollar ${all ? 'the' : 'those'} shares lost below ${F.usd(v.K)}.`,
      shared ??
        `So the most the shares and the put${s(n)} can lose together is *${lose}*, against ${F.money(v.value)} with no hedge.`,
      `If ${sym} ends above ${F.usd(v.K)}, the put${s(n)} expire${es(n)} worthless and ${spent}. That is the price of the insurance.`,
    ];
  } else if (v.kind === 'spread') {
    head = `Buy ${F.int(n)} × ${sym} ${v.putName} and sell ${F.int(n)} × ${v.sold.name}: ${v.cost >= 0 ? `about ${F.money(paid)} net` : `you receive about ${F.money(paid)}`}.`;
    lines = [
      sized,
      `Below *${F.usd(v.K)}* the bought put${s(n)} pay${es(n)} back what the shares lose. Below *${F.usd(v.sold.strike)}* the sold put${s(n)} take${es(n)} it away again, so the hedge pays ${F.money((v.K - v.sold.strike) * v.covers)} at most.`,
      shared ??
        `That makes it cheaper than a put alone and leaves a deep fall uncovered: the most the shares and the hedge can lose together is *${lose}*, against ${F.money(v.value)} with no hedge.`,
      `If ${sym} ends above ${F.usd(v.K)}, both expire worthless and ${spent}.`,
    ];
  } else {
    head = `Buy ${F.int(n)} × ${sym} ${v.putName} and sell ${F.int(n)} × ${v.sold.name}: ${v.cost >= 0 ? `about ${F.money(paid)} net` : `you receive about ${F.money(paid)}`}.`;
    lines = [
      `Until *${until}* it holds ${cover} between a floor and a ceiling.${extra}`,
      `Below *${F.usd(v.K)}* the put${s(n)} pay${es(n)} back what the shares lose. Above *${F.usd(v.sold.strike)}* the gains go to whoever bought the call${s(n)}.`,
      !lose
        ? `More calls are sold than the shares can cover, so above ${F.usd(v.sold.strike)} the loss has no limit.`
        : Number.isFinite(v.maxProfit)
          ? `So the shares and the hedge together can lose *${lose}* at most, and make *${F.money(v.maxProfit)}* at most.`
          : `So the shares and the hedge together can lose *${lose}* at most. The shares with no call sold against them keep all their gains.`,
      `If ${sym} ends between the two strikes, neither pays anything and ${spent}.`,
    ];
  }
  return { warn: false, head, lines: [...lines, byDelta].filter(Boolean) };
}

/**
 * The teacher: nine steps, each about one idea, in the order the rows of the view come in.
 *   title   the idea
 *   where   the row of the view the step is about: 'answer', 'protect', 'until', 'floor', 'with' or 'count'
 *   say     v => the explanation, as paragraphs, with the numbers on screen
 *   task    v => what to try, or null when there is nothing to try
 *   done    (before, v) => has it been tried? `before` is the reading when the step began
 *   after   (before, v) => what the change did, as paragraphs
 */
export const STEPS = [
  {
    id: 'idea',
    title: 'A put is insurance',
    where: 'answer',
    say: v => [
      `Say you hold *${count(v.shares)} ${v.sym} shares*, worth ${F.money(v.value)} at ${F.usd(v.S)}. A put is an insurance policy on them.`,
      `You pay *${F.money(v.cost)}* now. If ${v.sym} is below *${F.usd(v.K)}* on ${F.dateLong(v.date)}, the put pays you the difference, share for share. If it is not, the ${F.money(v.cost)} is gone, like car insurance in a year without a crash.`,
      'The box marked THE ANSWER says the same thing for whatever is chosen. Rows 1 to 5 above it are the choices. Press NEXT to change them one at a time and watch the answer follow.',
    ],
  },
  {
    id: 'floor',
    title: 'The floor: how far it may fall first',
    where: 'floor',
    say: v => [
      `The strike of the put is your *floor*. It is ${F.usd(v.K)} now, ${floorText(v)}. A fall down to the floor is yours to carry, like the excess on an insurance policy. Below the floor the put pays.`,
    ],
    task: () => 'In row 3, FLOOR, pick a lower floor.',
    done: (b, v) => v.K !== b.K,
    after: (b, v) => [
      `The floor moved from ${F.usd(b.K)} to *${F.usd(v.K)}*, and the cost from ${F.money(b.cost)} to *${F.money(v.cost)}*.`,
      'A lower floor leaves more of a fall to you, so it costs less. A higher floor covers more and costs more. That is the main trade-off in any hedge.',
    ],
  },
  {
    id: 'until',
    title: 'The date: how long the cover lasts',
    where: 'until',
    say: v => [
      `Insurance runs for a period. This put runs until *${F.dateLong(v.date)}*, ${daysOf(v)} from now. After that day the cover is gone, and keeping it means buying again.`,
    ],
    task: () => 'In row 2, UNTIL, pick a later date.',
    done: (b, v) => v.date !== b.date,
    after: (b, v) => {
      const was = b.cost / b.days,
        is = v.cost / v.days,
        usual = v.days > b.days && v.cost > b.cost && is < was;
      return [
        `${daysOf(b)} of cover cost ${F.money(b.cost)}. ${daysOf(v)} cost *${F.money(v.cost)}*.`,
        `Per day that is ${F.money(was)} before and *${F.money(is)}* now. Here the ${v.days > b.days ? 'longer' : 'shorter'} cover costs ${v.cost > b.cost ? 'more' : 'less'} in all and ${is < was ? 'less' : 'more'} per day.` +
          (usual ? ' That is the usual pattern: time is cheaper in bulk.' : ''),
      ];
    },
  },
  {
    id: 'count',
    title: 'The number of contracts',
    where: 'protect',
    say: v => [
      `One contract always stands for *100 shares*, so ${count(v.shares)} shares take ${F.plural(v.n, 'contract')}. A contract cannot be split.`,
    ],
    task: () => 'In row 1, change SHARES to 250 and press Enter.',
    done: (b, v) => v.shares !== b.shares,
    after: (b, v) => [
      `${count(v.shares)} ÷ 100 = ${F.num(v.exact, 2)}. Nobody sells ${F.num(v.exact, 2)} contracts, so the number is rounded to *${F.int(v.n)}*, which covers ${F.int(v.covers)} shares.`,
      v.covers > v.shares
        ? `That is ${count(v.covers - v.shares)} more than you hold, and the extra cover costs money too.`
        : v.covers < v.shares
          ? `The other ${count(v.shares - v.covers)} shares are not covered.`
          : 'That fits exactly.',
    ],
  },
  {
    id: 'spread',
    title: 'Paying less: a put spread',
    where: 'with',
    say: v => [
      `This put costs *${F.money(v.cost)}*. One way to pay less is to sell a second put with a lower strike at the same time. What you are paid for it comes off the bill.`,
    ],
    task: () => 'In row 4, HEDGE WITH, choose Put spread.',
    done: (b, v) => v.kind === 'spread',
    after: (b, v) => [
      `The cost went from ${F.money(b.cost)} to *${F.money(v.cost)}*.`,
      `The catch: the cover now stops at *${F.usd(v.sold.strike)}*. Below that the two puts cancel out and the shares fall with nothing under them.` +
        (Number.isFinite(b.maxLoss) && Number.isFinite(v.maxLoss)
          ? ` The most you can lose went from ${F.money(-b.maxLoss)} to *${F.money(-v.maxLoss)}*.`
          : ''),
    ],
  },
  {
    id: 'collar',
    title: 'Paying less: a collar',
    where: 'with',
    say: () => [
      'Another way to pay less is to sell a *call* above today’s price. Its buyer pays you now, and in return gets your gains above the strike of the call.',
    ],
    task: () => 'In row 4, HEDGE WITH, choose Collar.',
    done: (b, v) => v.kind === 'collar',
    after: (b, v) => [
      v.cost >= 0
        ? `The cost went from ${F.money(b.cost)} to *${F.money(v.cost)}*.`
        : `Instead of paying ${F.money(b.cost)} you now receive *${F.money(-v.cost)}*.`,
      `The catch: above *${F.usd(v.sold.strike)}* the gains are no longer yours. The floor at ${F.usd(v.K)} is still there` +
        (Number.isFinite(v.maxLoss) && Number.isFinite(v.maxProfit)
          ? `, so by ${F.date(v.date)} the result lies between a loss of ${F.money(-v.maxLoss)} and a gain of ${F.money(v.maxProfit)}.`
          : '.'),
    ],
  },
  {
    id: 'today',
    title: 'Today is not the last day',
    where: 'count',
    say: v => [
      `All of that was about the day the put expires. Before then a put moves less than the shares do. Today this one offsets about *${F.pct(v.cancelled, 0)}* of each move, so your ${count(v.shares)} shares with the put move like *${F.int(v.net)} shares*.`,
      'That pull is called delta. It grows as the price nears the floor.',
    ],
    task: () => 'In row 5, COUNT, choose By today’s moves.',
    done: (b, v) => v.by === 'delta',
    after: (b, v) => [
      v.n === b.n
        ? `Here the number stays at ${F.int(v.n)}: this hedge already moves almost one for one with the shares.`
        : `To offset today’s moves it takes *${F.plural(v.n, 'contract')}* instead of ${F.int(b.n)}, for ${F.money(v.cost)} instead of ${F.money(b.cost)}. Together they offset about ${F.pct(v.cancelled, 0)} of each move today.`,
      `On the last day they cover ${F.int(v.covers)} shares, and the right number changes whenever the price does. Counting 1 contract per 100 shares is exact on the last day. Counting by today’s moves is exact only today.`,
    ],
  },
  {
    id: 'portfolio',
    title: 'One hedge for the whole portfolio',
    where: 'protect',
    say: v => [
      `A put on ${v.sym} protects ${v.sym} and nothing else. To cover several holdings with one trade, the options used are on something that moves with all of them, such as a fund that follows the whole market.`,
      `WHOLE PORTFOLIO measures how far your portfolio moved for each 1% move in ${v.sym} over the past year, turns that into a number of ${v.sym} shares, and sizes the hedge for those.`,
      ...(v.holdings
        ? []
        : ['No holdings are loaded yet, so there is nothing to measure. Add some in the PORTFOLIO view to try this.']),
    ],
    task: v => (v.holdings ? 'In row 1, PROTECT, choose Whole portfolio.' : null),
    done: (b, v) => v.whole,
    after: (b, v) => [
      `Your portfolio moved about ${F.num(v.port.beta, 2)}% for each 1% move in ${v.sym}. That is how *${count(v.shares)} ${v.sym} shares* would have moved, so the hedge is sized for those.`,
      `Those shared moves were about ${F.pct(v.port.r2, 0)} of the portfolio’s swings. A hedge on ${v.sym} offsets that part and nothing else.`,
      ...(v.tooBig
        ? [
            `One contract covers 100 shares, *${F.num(v.covered, 1)} times* that. That is what the answer box now says: the smallest hedge there is, is far bigger than what it would protect.`,
          ]
        : []),
    ],
  },
  {
    id: 'limits',
    title: 'Three things to remember',
    where: 'answer',
    say: () => [
      '*Contracts are whole.* One is 100 shares. A holding much smaller than that cannot be matched, and the answer box says so.',
      '*The prices are estimates.* They are the middle of the bid and the ask, about 15 minutes old. A real order fills a little worse, and there is commission.',
      '*This is a calculator.* It shows what a hedge costs and what it does. Whether to buy one is your decision, and nothing here places an order.',
    ],
  },
];
