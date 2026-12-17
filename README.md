# Options Terminal

A local, terminal-style web app for options. Load any US stock, ETF or index and get its option
chain, volatility, open interest, a strategy builder, a pricing calculator and an interactive
course on the Greeks. It also reads a list of your holdings and shows what they are worth, where
the money really is and how diversified it is. It runs on your own machine and needs no account or
API key.

## What you need

- [uv](https://docs.astral.sh/uv/). Both ways of starting the app use it. On the first run it
  fetches Python and the one library the server needs (`yfinance`) by itself.
- An internet connection: for the market data, and for the chart library (Plotly), which the page
  loads from a CDN.
- Node 18 or newer, only if you want to run the tests.

## Start it

On a Mac, build the app icon once:

    python3 make_app.py

That creates `Options Terminal.app` in this folder. Double-click it, or drag it to the Dock. It
starts the server if it is not running and opens the terminal in your browser. The server stops by
itself 15 minutes after the last tab is closed. Build the app again if you move this folder.

Or start it from a terminal:

    uv run server.py

It opens http://127.0.0.1:8765. Use `--port 9000` for another port and `--no-browser` to skip
opening the browser. Stop it with Ctrl+C.

## Running it in the cloud

Optional. The app can run on a small server instead of your own machine, so it is there whenever
you open its address, on any device. Three things change when it does:

- **A sign-in page.** Set `APP_PASSWORD` and nothing is served without it: not the data, not even
  the page. The server refuses to listen beyond your own machine unless a password of at least 12
  characters is set. Ten wrong passwords in ten minutes close sign-in to whoever is guessing for the
  rest of that time, and to nobody else. A hundred from everyone together close it to all. A sign-in
  lasts 30 days on that device, and changing the password ends every sign-in.
- **Shared lists.** Signed in, your watch list, strategy legs, saved positions, portfolio holdings
  and lesson progress are kept by the server, so a phone and a laptop show the same ones. Text
  size, column choices and the like stay with each browser.
- **Quieter logs.** The server's log leaves out which tickers were asked for.

One thing to know first: Yahoo often turns away requests from cloud servers ("too many requests"),
because many people share their addresses. Prices and fund data can therefore fail there in a way
they do not at home. A paid data source cures that. See "Where the numbers come from".

### On Fly.io

The repository has a `Dockerfile` and a `fly.toml` for [Fly.io](https://fly.io). One small machine
that stays on costs about $4 a month. Run these in this folder:

    brew install flyctl
    fly auth signup
    fly apps create YOUR-NAME
    fly volumes create data -r yyz -a YOUR-NAME
    read -rs pw && printf %s "$pw" | fly secrets set APP_PASSWORD=- -a YOUR-NAME; unset pw
    fly deploy -a YOUR-NAME --ha=false

`YOUR-NAME` is a name you choose: the app is then at `https://YOUR-NAME.fly.dev`. Put the same name
on the `app =` line of `fly.toml`. The `read` line waits while you type the password and press
Return: nothing shows, and the password stays out of your shell's history. The volume keeps the
brokerage keys, your lists and the secret that signs sign-ins across redeploys. After changing the
code, `fly deploy` again.

Any host that runs a container works the same way: build the `Dockerfile`, set `APP_PASSWORD`, and
mount a disk at `/data`. One difference: behind a front door other than Fly's, wrong passwords from
all visitors count together, because that door's address is the only one the server sees.

### Trying the sign-in at home

    APP_PASSWORD='CHANGE-ME' uv run server.py

Use a password of your own, 12 characters or more. The server refuses a shorter one, this example
included.

## Find your way around

Type a ticker in the command line at the top and press Enter (`AAPL`, `SPY`, `^SPX`). A company
name works too (`nvidia`): pick it from the list, or press Enter to open the best match. Add a
view after the ticker to land on it (`SPY CHAIN`).

| Key | View | What it shows |
|---|---|---|
| 1 | Overview | A plain-English reading of the whole chain, and every expiry at a glance |
| 2 | Price | Candles, moving averages and the range options imply for each expiry |
| 3 | Chain | Calls, strikes and puts; click a contract for an explanation and what-if sliders |
| 4 | Volatility | Skew by strike, term structure and a 3D surface |
| 5 | Open interest | Positions and volume by strike, max pain, estimated dealer gamma |
| 6 | Strategy | Multi-leg positions with payoff, break-evens, odds and net Greeks |
| 7 | Calculator | Price any option, solve for implied volatility |
| 8 | Learn | Fourteen lessons with live examples, sliders and quizzes |
| 9 | Portfolio | Your holdings: value, where the money really is, how diversified it is |
| 0 | Hedge | How many puts offset your shares, or the whole portfolio, and what they cost |

Other keys: `/` jumps to the command line, `[` and `]` step through expiries, `r` reloads, `g`
opens the glossary and `?` lists every shortcut. On the Chain view the arrow keys move between
contracts and Enter opens the one under the cursor.

A few things worth knowing:

- **The address bar is a bookmark.** It holds the ticker, the view, the expiry, the selected
  contract, the legs of a strategy and the lesson. The browser's Back button steps back through
  the views and tickers you visited.
- **Everything else is remembered by this browser only**: your watch list, strategy legs, saved
  positions, portfolio holdings, lesson progress, calculator inputs, chart range and text size.
  Another browser, or clearing site data, starts empty. (Behind a sign-in page the lists are kept
  by the server instead: see "Running it in the cloud".)
- **The screen refreshes every minute** while auto-refresh is ticked. It pauses on the Learn,
  Calculator, Strategy and Hedge views and while a slider has the focus. The Portfolio view refreshes
  its prices on the same beat.
- **Estimates are marked.** A volatility in italics is read off the curve rather than taken from
  that contract's own quote. Grey figures are borrowed from a neighbouring expiry or guessed from
  far-away strikes.
- The command bar hides while you scroll down and returns when you scroll up. The `A A A` buttons
  set the text size. On the Price view, drag across the chart to zoom into a stretch of dates.

## Your portfolio

The Portfolio view (key 9, or `PORTFOLIO` in the command line) works on a list of holdings that
you give it.

Getting your holdings in:

- **From Wealthsimple**: on the web, open Documents, choose a custom download, pick "Holdings
  report (CSV)", choose the accounts and download. Drop the file on the Portfolio view, or press
  IMPORT.
- **From anywhere else**: any CSV with a symbol column and a quantity column works. Optional
  columns are `Book Value` (the total paid), `Currency`, `Account` and `Name`. Write tickers the
  way Yahoo does: Toronto listings end in `.TO`, coins look like `BTC-CAD`.
- **By hand**: ADD takes a ticker and a quantity. An option takes its underlying, expiry, strike
  and type.
- **To look around first**: TRY A SAMPLE PORTFOLIO loads a made-up one.
- **Live, with no file**: link your brokerage (see "The live link" below).

The file is read in your browser and is not uploaded. Only ticker symbols leave it: they go to the
local server, which asks Yahoo for prices. Account numbers in the file are not kept. Quantities and
costs come from the file, so import a newer one after you trade. Prices are fetched live.

What it shows:

- **Holdings**: value, weight, today's change and gain, in Canadian or US dollars. An option is
  priced from its live chain and shown with the shares it behaves like and what it loses per day.
- **Where the money really is**: by sector, asset type, currency and country. Funds are opened up:
  each one is spread over the sectors, stocks, bonds and cash inside it, and a table lists the
  largest single companies counting what your funds hold.
- **Diversification check**: how concentrated the money is, how much the mix swung over the past
  year, which holdings carried the risk, how the holdings move together, how the mix moves with the
  S&P 500 and the TSX, and its deepest fall.

### The live link

Optional. With it, the Portfolio view reads your holdings from your brokerage through
[SnapTrade](https://snaptrade.com/personal), a separate company, and keeps them current by itself:
it reads again every quarter of an hour while the tab is open, and whenever you press SYNC.

Before you set it up, know what it involves. Wealthsimple has no public way in, so SnapTrade signs
in with your Wealthsimple login, which you type into SnapTrade's page (never into this app).
Wealthsimple's Account Security Guarantee asks you not to share your login with another
organisation. Read its terms and decide whether that suits you. The file import stays available
either way.

To set it up, press LIVE LINK on the Portfolio view and follow the three steps there:

1. Create a free Personal account at SnapTrade and turn on its two-factor sign-in.
2. Create a Personal API key in its dashboard, and paste its two values into the dialog.
3. Press CONNECT A BROKERAGE, sign in to Wealthsimple on SnapTrade's page, come back and press
   SYNC NOW.

What the link does and does not do:

- **It only reads.** The app asks SnapTrade for accounts, positions, cash and the state of the
  connection, and nothing else. The connection is opened for data access only. If SnapTrade ever
  reports a connection that can trade, the dialog says so and tells you how to replace it.
- **Trouble on SnapTrade's side is named.** When SnapTrade has a connected brokerage under
  maintenance, switched off or degraded, the link dialog says so, so a failed read is not mistaken
  for a fault of yours.
- **Wealthsimple's state before you connect.** The dialog also says whether SnapTrade is taking
  Wealthsimple connections right now. This comes from a list that SnapTrade's documentation marks
  as not generally available, so it is a best-effort line: if SnapTrade changes or removes the
  list, the line simply stops appearing and everything else works as before.
- **Where the keys are.** In `~/.config/options-terminal/snaptrade.json` on your computer, readable
  only by you. They are never sent to the page or written to the log. UNLINK deletes them. To
  remove the connection itself, use SnapTrade's dashboard.
- **What is kept.** Each account's name and what it holds. Account numbers are left behind.
- **Hand-added holdings stay.** A sync replaces what the brokerage reports and keeps what you typed
  in yourself, unless the brokerage now reports the same holding.
- **Cash** is read too, and shows as its own line in every split.
- **Options.** An option arrives with its exchange code and is priced from its live chain like any
  other. One that arrives in a form the app cannot read is valued at the brokerage's price and
  shown without Greeks.

Limits worth knowing:

- **It measures and describes.** It does not recommend what to buy or sell.
- **The past year is not a forecast.** The risk figures show how today's holdings moved over the
  last twelve months. A calm year says little about a rough one.
- **Funds are only partly visible.** Yahoo gives the sector mix of a whole fund but only its ten
  largest holdings, and no country split for funds.
- **Options are counted by delta.** In the risk figures an option stands for the shares it behaves
  like today, which changes as the price moves.
- **No live price**: a holding Yahoo cannot price is valued at the price in the file, and is
  marked. One with no price at all is left out of every figure, and listed.
- **Two currencies.** Holdings in Canadian and US dollars are handled. Anything else is left out.

## Sizing a hedge

The Hedge view (key 0, or `HEDGE` in the command line) answers one question: how many option
contracts offset a holding, and what do they cost? It uses the options of the ticker on screen,
and reads from top to bottom: five numbered choices, then the answer.

1. **Protect.** Shares of that ticker (the count comes from your portfolio, or type one), or the
   whole portfolio, and how much of it. A portfolio is turned into shares first: the view measures
   how far it moved for each 1% move in the ticker over the past year, and sizes the hedge for the
   shares that would have moved the same way. Load a ticker the portfolio moves with, such as an
   index fund, or press HEDGE on the Portfolio view, which starts with `SPY`.
2. **Until.** The date the cover runs to: the expiry of the options.
3. **Floor.** The price below which the hedge pays: the strike of the put. A lower floor costs
   less and leaves more of a fall to you.
4. **Hedge with.** A put, a put spread (cheaper, and its cover stops at a lower strike) or a
   collar (the put is paid for in part by selling a call, which gives up the gains above its
   strike).
5. **Count.** One contract covers 100 shares. Counted *1 per 100 shares*, the puts make up on the
   last day what those shares lost below the floor. Counted *by today's moves*, there are enough
   contracts to offset the holding's moves now (its delta): that takes more contracts, and the
   number goes out of date as the price moves.

**The answer** then says in a few sentences what to buy, what it costs, what it pays and the most
the holding can still lose. When one contract is far bigger than what it would protect, it says
that first. Under it are the same figures as numbers, a table of what the holding makes or loses
with and without the hedge, more floors to choose from, and the sum that led to the number of
contracts. OPEN IN STRATEGY sends the legs to the Strategy view.

**The teacher** (the TEACHER button) walks through the screen in nine short steps on the live
prices of the ticker that is loaded. Each step explains one idea, asks you to change one thing,
and then says what that did to the cost and the cover, with the numbers before and after. The
Learn course has the same ideas as a lesson, "Hedging: insurance on what you own".

What it cannot do:

- **Contracts are whole.** A holding under 100 shares, or a small portfolio against an expensive
  index fund, cannot be matched. The view says so when one contract is far larger than what it
  protects.
- **A portfolio is only partly covered.** A hedge on one ticker offsets the moves the portfolio
  shares with that ticker, measured over the past year. The view says how much of the portfolio's
  swings that was, and gives no worst case for a portfolio.
- **Prices are the middle of the bid and the ask.** A real order fills worse, plus commission.
- **Long holdings only**, and it does not say whether to hedge. It is a calculator.

## Where the numbers come from

Free sources, no key, about 15 minutes delayed:

- **Option chains**: Nasdaq's public feed first (the complete listing for stocks and ETFs), and
  Yahoo Finance when Nasdaq has none (most indexes). The status bar names the source in use.
- **Quotes, price history, ticker search and the risk-free rate**: Yahoo Finance, through
  `yfinance`.
- **What a holding is and what a fund holds** (sector, country, asset mix, largest holdings), and
  the US dollar exchange rate: Yahoo Finance too.
- **Your holdings, once you link a brokerage**: SnapTrade, read-only. Nothing is asked of it until
  you set the link up.

Implied volatility and the Greeks are not downloaded. The browser computes them from bid and ask
prices with the Black-Scholes-Merton model. The limits of that are worth knowing:

- **Delayed prices.** Never time an order from this screen. Check your broker's live quote.
- **Closed market.** Quotes freeze at the close, so volatility and Greeks are worked out as of the
  close. The status bar says "Options as of ..." when that is the case.
- **Early exercise.** The model treats every option as exercisable only at expiry. Stock options
  can be exercised early, so deep in-the-money puts are worth a little more than shown. The
  Calculator's Binomial model shows the difference.
- **Thin chains.** With few usable quotes the inputs are rough and so are the outputs. The app
  says so instead of hiding it.
- **Chance of profit** assumes one bell-shaped spread of prices at the at-the-money volatility of
  the first expiry. It ignores skew, costs and selling early.

## How it works

    browser (static/)                          server.py                    the internet
    -----------------                          ---------                    ------------
    app.js    load("AAPL")  -- /api/quote   -->  get_quote    -- yfinance -->  Yahoo Finance
                            -- /api/chain   -->  get_chain    -- HTTPS    -->  Nasdaq, then Yahoo
                            -- /api/history -->  get_history  -- yfinance -->  Yahoo Finance
    model.js  buildChain(raw, quote)    turns the raw rows into expiries and contracts with
                                        implied volatility, Greeks and statistics
    views-*.js  render(root, ctx)       draws the current view from that model

    views-portfolio.js      -- /api/quotes   -->  get_quotes   -- yfinance -->  Yahoo Finance
                            -- /api/profiles -->  get_profiles
                            -- /api/closes   -->  get_closes
                            -- /api/snaptrade/holdings --> snaptrade_holdings -- HTTPS --> SnapTrade
                                                      (only with the live link set up)
    portfolio.js  readHoldings, valuePortfolio, breakdown, riskModel
                                        the arithmetic behind the Portfolio view
    hedge.js      hedgePicks, sizeHedge, betaTo
                                        the arithmetic behind the Hedge view, which reads the
                                        chain model and the portfolio's year of moves

The server only fetches, caches and repackages data. Every calculation happens in the browser,
in plain JavaScript modules with no build step: edit a file and reload the page.

The server listens on this machine only (127.0.0.1) and refuses requests that do not come from
its own page, so other web sites cannot use it. Started with a password, it can listen publicly
and puts everything behind a sign-in page instead.

## The code, file by file

Start with `static/js/app.js`, then `model.js`, then any one view. The Portfolio view stands a
little apart: read `portfolio.js`, then `views-portfolio.js`. The Hedge view sits on top of both:
read `hedge.js`, then `views-hedge.js`; its sentences are in `hedge-teacher.js`.

| File | What is in it |
|---|---|
| `server.py` | The data server: endpoints, the two chain sources, the brokerage link, the cache |
| `make_app.py` | Builds the double-click macOS launcher |
| `Dockerfile`, `fly.toml` | For running it on a server: the container, and settings for Fly.io |
| `static/index.html`, `static/app.css` | The page shell and every style |
| `static/js/app.js` | State, loading, the address bar, the command line, keys, the list of views |
| `static/js/model.js` | The chain model (its data shapes are listed at the top) and strategy maths |
| `static/js/quant.js` | Pricing maths. The units of every number are listed at the top |
| `static/js/explain.js` | The plain-English readings |
| `static/js/views-market.js` | Overview and Price views |
| `static/js/views-chain.js` | Chain view and the contract panel |
| `static/js/views-vol.js` | Volatility and Open interest views |
| `static/js/views-strategy.js` | Strategy builder and Calculator |
| `static/js/learn.js`, `learn-widgets.js` | The course: lesson text, and its interactive widgets |
| `static/js/portfolio.js` | Portfolio maths: reading holdings (file or brokerage), valuing, breakdowns, risk |
| `static/js/views-portfolio.js` | The Portfolio view: importing, the live link, the table and the panels |
| `static/js/hedge.js` | Hedge maths: which contracts, how many, and how a portfolio moves with a ticker |
| `static/js/views-hedge.js` | The Hedge view: the five choices, the answer, the tables and the teacher's panel |
| `static/js/hedge-teacher.js` | The words of the Hedge view: the answer in plain English, and the teacher's nine steps |
| `static/js/glossary.js` | Every hover tip and glossary entry |
| `static/js/expiries.js`, `payoff.js` | The expiry picker and the profit-and-loss chart, shared by several views |
| `static/js/ui.js`, `fmt.js` | Page and chart helpers; number and date formatting |
| `tests.mjs`, `tests-model.mjs`, `tests-portfolio.mjs` | The checks (see below) |

To change things:

- **A new view**: write `render(root, ctx)` in a views file and add it to `VIEWS` in `app.js`.
- **A new lesson**: add an entry to `LESSONS` in `learn.js`.
- **A new term**: add it to `TERMS` in `glossary.js`.
- **Another data source** (a real-time one, say): write a `chain_<name>(symbol, kind)` in
  `server.py` that returns the same rows as `chain_nasdaq`, and put it first in `get_chain()`.

The JavaScript, CSS and HTML are laid out by [Prettier](https://prettier.io), 120 characters wide
(settings in `.prettierrc.json`). After editing, tidy up with:

    npx prettier@3.10.1 --write .

`server.py` and `make_app.py` are wrapped by hand to the same width.

Text that appears on screen (lesson paragraphs, glossary entries, tips) is the exception: each
piece stays on one line however long, so words you see in the app can be found by searching the
code. Turn on soft wrap in your editor when reading those.

## Tests

    node tests.mjs

Thirty-five checks run offline: the pricing formulas against textbook and reference values, the
chain model on made-up chains with known answers, strategy maths, hostile input from links, the
portfolio maths (the holdings reader, the brokerage reader, valuation, breakdowns and risk
measures) and the hedge sizing (contract counts, the strikes picked, and that the sized puts cap
the loss) on inputs whose right answers are known, and that the Hedge view's answer and every
step of its teacher read cleanly for each kind of hedge. With the server running, nine more build live
chains for GEMI, SPY, SPX and VIX, and price and measure the sample portfolio, checking that every
number is sane. Set `TERMINAL_URL` if the server is on another port.

`server.py` checks its own parsing rules each time it starts, the way it signs requests to
SnapTrade, and that a sign-in cannot be forged or outlive its time. The live link itself can only
be tried with real keys.

## If something goes wrong

- **"Cannot reach the local data server"**: the server has stopped. Open the app again, or run
  `uv run server.py`, then press RETRY.
- **The app icon does nothing**: it needs `uv` on this Mac. It always uses port 8765 and writes
  its log to `~/Library/Logs/OptionsTerminal.log`.
- **"REFRESH FAILED" in the status bar**: the latest update did not arrive, so the screen shows
  older numbers. It retries every minute; press `r` to try now.
- **No options for a ticker**: the free sources list none for crypto, futures, most funds and many
  foreign shares. The price views still work.
- **"Your brokerage could not be read"**: the banner gives SnapTrade's reason. A connection that
  has stopped answering needs signing in again: open LINK and press CONNECT A BROKERAGE. Keys that
  are refused were not pasted in full, or were deleted in SnapTrade's dashboard.
- **A holdings file is refused**: it needs a heading row with a symbol column and a quantity
  column. A holding marked FILE PRICE has a ticker Yahoo does not know: press ✎ and correct it.
- **Charts are missing**: the chart library could not be fetched. Check the connection and reload.

## Not advice

This is a learning and analysis tool. The data is delayed and unofficial, nothing here is
investment advice, and it cannot place orders.
