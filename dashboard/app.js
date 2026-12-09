// Token Radar's plain dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, and a per-protocol detail view with the model's own
// inputs and the protocol's farm plan. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var RADAR = window.RADAR;
  if (!RADAR) return;
  var mount = document.getElementById('board');
  var ui = { q: '', category: 'all', chain: 'all', watchlistOnly: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usdFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function money(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usdFmt.format(n);
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function ageLabel(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  function recomputeImplied(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMul = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var nChains = row.chains && row.chains.length ? row.chains.length : 0;
    var breadth = 1 + model.breadth_step * Math.min(Math.max(nChains - 1, 0), model.breadth_cap_chains - 1);
    return Math.max(1, Math.round(row.tvl_usd * model.base_multiple * growthMul * maturity * breadth));
  }

  function node(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') el.className = attrs[k];
        else if (k === 'text') el.textContent = attrs[k];
        else if (k === 'html') el.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) el.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) el.appendChild(c); });
      else if (typeof child === 'string') el.appendChild(document.createTextNode(child));
      else el.appendChild(child);
    }
    return el;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the action, the capital, the hold and every cost and time. No name is special-cased.
  function firstChain(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function stakeFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionText(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
    if (c.indexOf('bridge') >= 0) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
    if (c.indexOf('prediction') >= 0) return `Fund $${capital} and place one market position on ${name}.`;
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
    if (c.indexOf('stable') >= 0) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
    if (c.indexOf('rwa') >= 0) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
    if (c.indexOf('insurance') >= 0) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
    return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
  }
  function renderStep(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function weeklyText(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return `Each week, supply or borrow a small amount on ${name} so the position shows fresh activity.`;
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return `Each week, swap $${Math.max(10, Math.round(capital / 10))} or add a little liquidity on ${name} on ${chain}.`;
    if (c.indexOf('bridge') >= 0) return `Each week, bridge a small amount through ${name} to ${chain} and use it in the app.`;
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return `Each week, restake the rewards ${name} paid out so the stake keeps growing.`;
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return `Each week, open and close one small hedge on ${name} to keep the account active.`;
    if (c.indexOf('prediction') >= 0) return `Each week, place one small market position on ${name} and let it settle.`;
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return `Each week, top up the ${name} vault on ${chain} with a small deposit.`;
    if (c.indexOf('stable') >= 0) return `Each week, mint or deposit a small amount of the stable asset through ${name} on ${chain}.`;
    if (c.indexOf('rwa') >= 0) return `Each week, check the yield asset's accrual on ${name} and reinvest the payout.`;
    if (c.indexOf('insurance') >= 0) return `Each week, check the cover's terms on ${name} and renew before it lapses.`;
    return 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.';
  }
  function farmPlan(p) {
    var chain = firstChain(p);
    var capital = stakeFor(p);
    var hold = holdFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionText(p, capital, chain), cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`, time: '15 minutes to set up' },
      { text: weeklyText(p, capital, chain), cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: "Check the protocol's points, quests or rewards page every two weeks and do any new task it lists the same day.", cost: 'nothing but the check', time: '10 minutes every two weeks' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(renderStep);
  }

  function loadHash() {
    var raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    var qs = new URLSearchParams(raw);
    if (qs.get('q')) ui.q = qs.get('q');
    if (qs.get('p')) ui.selected = qs.get('p');
    if (qs.get('category')) ui.category = qs.get('category');
    if (qs.get('chain')) ui.chain = qs.get('chain');
    if (qs.get('watchlist') === '1') ui.watchlistOnly = true;
  }
  function saveHash() {
    var qs = new URLSearchParams();
    if (ui.q) qs.set('q', ui.q);
    if (ui.category !== 'all') qs.set('category', ui.category);
    if (ui.chain !== 'all') qs.set('chain', ui.chain);
    if (ui.watchlistOnly) qs.set('watchlist', '1');
    if (ui.selected) qs.set('p', ui.selected);
    var next = qs.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function visibleRows() {
    var q = ui.q.trim().toLowerCase();
    return RADAR.rows.filter(function (r) {
      if (ui.category !== 'all' && r.category !== ui.category) return false;
      if (ui.chain !== 'all' && (!r.chains || r.chains.indexOf(ui.chain) < 0)) return false;
      if (ui.watchlistOnly && !r.watchlist) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortRows(list) {
    var key = ui.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -ui.dir;
      if (av > bv) return ui.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function topBar() {
    return node('header', { class: 'top' },
      node('div', { class: 'brand' }, node('span', { class: 'mark' }), node('span', { class: 'brand-name', text: 'Token Radar' })),
      node('div', { class: 'top-meta' },
        node('span', { text: 'Snapshot ' + RADAR.as_of }),
        node('span', { text: 'DefiLlama protocol index' }),
        node('span', { text: RADAR.model_version + ' model' })
      )
    );
  }

  function intro() {
    return node('section', { class: 'lede' },
      node('div', null,
        node('h1', { text: RADAR.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        node('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(RADAR.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + RADAR.early_size + ' pre-token protocols below that floor. Implied value is a model, not a promise.' })
      ),
      node('div', { class: 'facts' },
        node('div', { class: 'fact' }, node('span', { text: 'Watchlist covered' }), node('b', { text: RADAR.watchlist_size + ' / ' + RADAR.watchlist_size })),
        node('div', { class: 'fact' }, node('span', { text: 'Pre-token rows scored' }), node('b', { text: String(RADAR.board_size) })),
        node('div', { class: 'fact' }, node('span', { text: 'Early rows below the floor' }), node('b', { text: String(RADAR.early_size) })),
        node('div', { class: 'fact' }, node('span', { text: 'Live-token protocols set aside' }), node('b', { text: String(RADAR.live_size) }))
      )
    );
  }

  function filters() {
    var cats = Array.from(new Set(RADAR.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var allChains = Array.from(new Set(RADAR.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var qInput = node('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: ui.q, 'aria-label': 'Search the board' });
    qInput.addEventListener('input', function () { ui.q = qInput.value; saveHash(); draw(); });
    var catSelect = node('select', { id: 'category', 'aria-label': 'Filter by category' },
      node('option', { value: 'all', text: 'All categories' }),
      cats.map(function (c) { return node('option', { value: c, text: c, selected: c === ui.category ? 'selected' : null }); })
    );
    catSelect.addEventListener('change', function () { ui.category = catSelect.value; saveHash(); draw(); });
    var chainPick = node('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      node('option', { value: 'all', text: 'All chains' }),
      allChains.map(function (c) { return node('option', { value: c, text: c, selected: c === ui.chain ? 'selected' : null }); })
    );
    chainPick.addEventListener('change', function () { ui.chain = chainPick.value; saveHash(); draw(); });
    var watchToggle = node('button', { type: 'button', 'aria-pressed': ui.watchlistOnly ? 'true' : 'false', text: 'Watchlist only', onclick: function () { ui.watchlistOnly = !ui.watchlistOnly; saveHash(); draw(); } });
    var preBtn = node('button', { type: 'button', 'aria-pressed': ui.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { ui.tab = 'pre-token'; draw(); } });
    var liveBtn = node('button', { type: 'button', 'aria-pressed': ui.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { ui.tab = 'live'; draw(); } });
    return node('div', { class: 'controls' },
      node('div', { class: 'field' }, node('label', { for: 'q', text: 'Search' }), qInput),
      node('div', { class: 'field' }, node('label', { for: 'category', text: 'Category' }), catSelect),
      node('div', { class: 'field' }, node('label', { for: 'chain', text: 'Chain' }), chainPick),
      node('div', { class: 'field' }, node('span', { class: 'sub', text: 'Watchlist' }), node('div', { class: 'tabs' }, watchToggle)),
      node('div', { class: 'field' }, node('span', { class: 'sub', text: 'Token status' }), node('div', { class: 'tabs' }, preBtn, liveBtn)),
      node('span', { class: 'count', text: ui.tab === 'pre-token' ? visibleRows().length + ' rows shown' : RADAR.live.length + ' live-token protocols' })
    );
  }

  function sortTh(key, label) {
    return node('th', { scope: 'col' },
      node('button', { type: 'button', onclick: function () { if (ui.sort === key) ui.dir = -ui.dir; else { ui.sort = key; ui.dir = -1; } draw(); } },
        label,
        ui.sort === key ? node('span', { 'aria-hidden': 'true', text: ui.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardView() {
    var shown = sortRows(visibleRows());
    if (shown.length === 0) {
      return node('div', { class: 'panel' }, node('div', { class: 'empty' },
        node('h2', { text: 'No protocol matches that filter' }),
        node('p', { text: 'Clear the search or pick another category to see the board again.' }),
        node('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { ui.q = ''; ui.category = 'all'; saveHash(); draw(); } })
      ));
    }
    var top = shown[0].implied_value_usd || 1;
    var body = node('tbody');
    shown.forEach(function (r) {
      var chg = r.change_7d === null ? 'n/a' : pct(r.change_7d);
      var chgClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var rowEl = node('tr', {
        'data-selected': ui.selected === r.slug ? 'true' : 'false',
        'data-top': r.rank <= 3 ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { showDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); showDetail(r.slug); } }
      },
        node('td', { class: 'num', text: String(r.rank) }),
        node('td', null, node('div', { class: 'name' },
          node('b', { text: r.name }),
          node('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') + (r.watchlist ? ' · watchlist' : '') })
        )),
        node('td', { class: 'num', text: money(r.tvl_usd) }),
        node('td', { class: 'num ' + chgClass, text: chg }),
        node('td', { class: 'num', text: ageLabel(r.age_days) }),
        node('td', null, node('div', { class: 'implied' },
          node('div', { class: 'bar', 'aria-hidden': 'true' }, node('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / top) * 100)) + '%' })),
          node('span', { class: 'num', text: money(r.implied_value_usd) })
        )),
        node('td', null, node('span', { class: 'status', text: 'no token' }))
      );
      body.appendChild(rowEl);
    });
    return node('div', { class: 'panel' },
      node('div', { class: 'table-wrap' },
        node('table', null,
          node('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          node('thead', null, node('tr', null,
            sortTh('implied', 'Rank'),
            sortTh('name', 'Protocol'),
            sortTh('tvl', 'TVL'),
            sortTh('growth', '7d'),
            sortTh('age', 'Age'),
            sortTh('implied', 'Implied value'),
            node('th', { scope: 'col', text: 'Token' })
          )),
          body
        )
      )
    );
  }

  function liveView() {
    var body = node('tbody');
    RADAR.live.forEach(function (r) {
      body.appendChild(node('tr', null,
        node('td', { class: 'num', text: 'live' }),
        node('td', null, node('div', { class: 'name' }, node('b', { text: r.name }), node('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        node('td', { class: 'num', text: money(r.tvl_usd) }),
        node('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: pct(r.change_7d) }),
        node('td', { class: 'num', text: money(r.mcap_usd) }),
        node('td', null, node('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return node('div', { class: 'panel' },
      node('div', { class: 'table-wrap' },
        node('table', null,
          node('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          node('thead', null, node('tr', null, node('th', { scope: 'col', text: 'Status' }), node('th', { scope: 'col', text: 'Protocol' }), node('th', { scope: 'col', text: 'TVL' }), node('th', { scope: 'col', text: '7d' }), node('th', { scope: 'col', text: 'Market cap' }), node('th', { scope: 'col', text: 'Token' }))),
          body
        )
      )
    );
  }

  function modelCard() {
    var m = RADAR.model;
    return node('section', { class: 'panel model' },
      node('h2', { text: 'How implied value is computed' }),
      node('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      node('div', { class: 'formula' },
        'implied = round( tvl_usd x ' + m.base_multiple + ' x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') x (1 + ' + m.breadth_step + ' x min(chains - 1, ' + (m.breadth_cap_chains - 1) + ')) )'
      ),
      node('p', { class: 'sub', text: 'TVL, seven-day growth and chain count come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. Breadth rewards protocols whose TVL sits on more than one chain: a wider distribution is worth more at launch. The early radar is every pre-token protocol below the watchlist floor, by TVL, and the live-token protocols are set aside with their market caps shown.' })
    );
  }

  var detail = node('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  detail.addEventListener('close', function () { ui.selected = null; saveHash(); });

  function showDetail(slug) {
    var row = RADAR.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    ui.selected = slug;
    saveHash();
    detail.textContent = '';
    var steps = farmPlan(row);
    detail.appendChild(node('div', { class: 'detail-head' },
      node('div', null,
        node('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + RADAR.board_size }),
        node('h2', { id: 'detail-title', text: row.name }),
        node('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      node('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { detail.close(); } })
    ));
    detail.appendChild(node('section', { class: 'detail-section' },
      node('h3', { text: 'Implied value' }),
      node('div', { class: 'equation' },
        node('div', null, node('span', { text: 'TVL' }), node('b', { class: 'num', text: money(row.tvl_usd) })),
        node('div', null, node('span', { text: 'Seven-day growth' }), node('b', { class: 'num', text: pct(row.change_7d) })),
        node('div', null, node('span', { text: 'Age with no token' }), node('b', { class: 'num', text: ageLabel(row.age_days) })),
        node('div', null, node('span', { text: 'Growth multiplier' }), node('b', { class: 'num', text: String(row.growth_multiplier) })),
        node('div', null, node('span', { text: 'Maturity multiplier' }), node('b', { class: 'num', text: String(row.maturity_multiplier) })),
        node('div', null, node('span', { text: 'Breadth multiplier (' + (row.chains ? row.chains.length : 0) + ' chains)' }), node('b', { class: 'num', text: String(row.breadth_multiplier) })),
        node('div', null, node('span', { text: 'Implied value' }), node('b', { class: 'num', text: money(row.implied_value_usd) }))
      ),
      node('p', { class: 'sub', text: 'Model ' + RADAR.model_version + ': the same function scores every protocol. The page recomputes this row as ' + money(recomputeImplied(row, RADAR.model)) + (recomputeImplied(row, RADAR.model) === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    detail.appendChild(node('section', { class: 'detail-section' },
      node('h3', { text: 'Farm plan' }),
      node('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return node('li', null, node('b', { text: action }), node('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof detail.showModal === 'function') {
      if (!detail.open) detail.showModal();
    } else {
      detail.setAttribute('open', '');
    }
  }

  function draw() {
    mount.textContent = '';
    var shell = node('div', { class: 'shell' });
    shell.appendChild(topBar());
    shell.appendChild(intro());
    shell.appendChild(filters());
    shell.appendChild(ui.tab === 'pre-token' ? boardView() : liveView());
    if (ui.tab === 'pre-token') shell.appendChild(modelCard());
    mount.appendChild(shell);
    mount.setAttribute('aria-busy', 'false');
    if (!detail.isConnected) mount.appendChild(detail);
    if (ui.selected) showDetail(ui.selected);
  }

  loadHash();
  draw();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && detail.open) detail.close();
  });
})();
