/* Token Radar 2.0 dashboard.
   Reads window.RADAR from ../data.js, ranks nothing on its own, and makes no network requests.
   The value model is repeated here so a reader can audit the equation in the page source. */
(function () {
  'use strict';

  var DATA = window.RADAR;
  var main = document.getElementById('board');

  if (!DATA || !Array.isArray(DATA.rows)) {
    main.removeAttribute('aria-busy');
    main.innerHTML =
      '<div class="shell"><div class="panel empty"><h1>data.js did not load</h1>' +
      '<p>This page expects the radar data beside it. Run <b>node main.ts</b> from the entry root, then open <b>dashboard/index.html</b>.</p></div></div>';
    return;
  }

  /* ---- the model, repeated from lib/model.ts so the page is self-auditing ---------------------- */
  var CATEGORY_MULTIPLE = {
    Chain: 0.55,
    Dexs: 0.45,
    Lending: 0.34,
    CDP: 0.34,
    'Collateral Markets': 0.28,
    'Uncollateralized Lending': 0.24,
    RWA: 0.36,
    Yield: 0.3,
    'Yield Aggregator': 0.24,
    'Basis Trading': 0.22,
    'Risk Curators': 0.16,
    'Onchain Capital Allocator': 0.16,
    Restaking: 0.26,
    'Liquid Restaking': 0.18,
    'Staking Pool': 0.22,
    'Liquid Staking': 0.14,
    'Restaked BTC': 0.12,
    Insurance: 0.22,
    Payments: 0.3,
    CeDeFi: 0.24,
    'Governance Incentives': 0.14,
    Perpetuals: 0.3,
    Derivatives: 0.26,
    'Interest Rate Derivatives': 0.24,
    'Prediction Market': 0.24,
    Bridge: 0.14,
    'Canonical Bridge': 0.12,
    'Cross Chain Bridge': 0.14,
    Launchpad: 0.35,
    'Liquidity Manager': 0.2,
    Farm: 0.18,
    'Leveraged Farming': 0.2,
    Stablecoin: 0.3,
    'Stablecoin Wrapper': 0.18,
    'Dual-Token Stablecoin': 0.22,
    'Crypto Card Issuer': 0.2,
    'Anchor BTC': 0.16,
    'Decentralized BTC': 0.18,
    'Liquid Staking Token': 0.14
  };
  var DEFAULT_MULTIPLE = 0.22;
  var M = Object.assign(
    {
      growth_floor: -40,
      growth_cap: 80,
      growth_weight: 0.35,
      maturity_floor: 0.55,
      maturity_range: 0.45,
      maturity_days: 1460,
      unknown_age_days: 486,
      breadth_step: 0.02,
      breadth_cap: 4
    },
    DATA.constants || {}
  );

  /* ---- formatting ----------------------------------------------------------------------------- */
  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtUsd(n) {
    if (typeof n !== 'number' || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(n);
  }
  function signedUsd(n) {
    if (typeof n !== 'number' || !isFinite(n)) return 'n/a';
    return (n >= 0 ? '+$' : '-$') + fmtUsd(Math.abs(n)).slice(1);
  }
  function fmtPct(n) {
    if (typeof n !== 'number' || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(d) {
    if (typeof d !== 'number' || !isFinite(d)) return 'n/a';
    if (d < 365) return d + 'd';
    return (d / 365).toFixed(1) + 'y';
  }
  function clamp(n, lo, hi) {
    return Math.min(hi, Math.max(lo, n));
  }
  function categoryMultiple(c) {
    return c === null || c === undefined ? DEFAULT_MULTIPLE : CATEGORY_MULTIPLE[c] || DEFAULT_MULTIPLE;
  }
  function shortChains(chains, max) {
    max = max || 2;
    if (!chains || chains.length === 0) return 'chain unknown';
    if (chains.length <= max) return chains.join(' · ');
    return chains.slice(0, max).join(' · ') + ' +' + (chains.length - max);
  }
  function sortLabel(key) {
    return { rank: 'Rank', value: 'Implied value', tvl: 'TVL', growth: '7d growth', age: 'Age' }[key] || key;
  }

  /* ---- the one scoring function --------------------------------------------------------------- */
  function compute(row) {
    var tvl = row.tvl_usd;
    var cat = categoryMultiple(row.category);
    var age = row.age_days === null || row.age_days === undefined ? DATA.median_age_days : row.age_days;
    var maturity =
      M.maturity_floor + (Math.min(Math.max(age, 0), M.maturity_days) / M.maturity_days) * M.maturity_range;
    var growthPct = clamp(typeof row.change_7d === 'number' ? row.change_7d : 0, M.growth_floor, M.growth_cap);
    var growth = 1 + (growthPct / 100) * M.growth_weight;
    var breadth = 1 + M.breadth_step * Math.min(Math.max((row.chains || []).length - 1, 0), M.breadth_cap);
    var value = Math.max(1, Math.round(tvl * cat * growth * maturity * breadth));
    return { tvl: tvl, cat: cat, age: age, maturity: maturity, growthPct: growthPct, growth: growth, breadth: breadth, value: value };
  }
  function valueAt(tvl, cat, growthPct, maturity, breadth) {
    return Math.max(1, Math.round(tvl * cat * (1 + (growthPct / 100) * M.growth_weight) * maturity * breadth));
  }
  function capitalFor(tvl) {
    if (tvl >= 5e9) return 500;
    if (tvl >= 1e9) return 250;
    if (tvl >= 25e7) return 150;
    if (tvl >= 5e7) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 45;
    if (age < 180) return 90;
    if (age < 365) return 60;
    if (age < 730) return 45;
    return 30;
  }

  /* ---- state and URL -------------------------------------------------------------------------- */
  var DEFAULTS = { q: '', category: 'all', chain: 'all', tier: 'all', sort: 'rank', view: 'radar', p: '' };
  var state = Object.assign({}, DEFAULTS);
  var SORTS = ['rank', 'value', 'tvl', 'growth', 'age'];
  var VIEWS = ['radar', 'live', 'excluded'];
  var TIERS = ['all', 'watchlist', 'early'];

  function readHash() {
    var raw = location.hash.replace(/^#/, '');
    var p = new URLSearchParams(raw);
    state.q = p.get('q') || '';
    state.category = p.get('category') || 'all';
    state.chain = p.get('chain') || 'all';
    state.tier = TIERS.indexOf(p.get('tier')) >= 0 ? p.get('tier') : 'all';
    state.sort = SORTS.indexOf(p.get('sort')) >= 0 ? p.get('sort') : 'rank';
    state.view = VIEWS.indexOf(p.get('view')) >= 0 ? p.get('view') : 'radar';
    state.p = p.get('p') || '';
  }
  function syncHash() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.category !== 'all') p.set('category', state.category);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.tier !== 'all' && state.view === 'radar') p.set('tier', state.tier);
    if (state.sort !== 'rank') p.set('sort', state.sort);
    if (state.view !== 'radar') p.set('view', state.view);
    if (state.p) p.set('p', state.p);
    var hash = p.toString();
    try {
      history.replaceState(null, '', hash ? '#' + hash : location.pathname + location.search);
    } catch (e) {
      /* file:// can refuse replaceState; the page still works without a shareable hash */
    }
  }

  /* ---- filters and sorts ---------------------------------------------------------------------- */
  function baseRows() {
    if (state.view === 'live') return DATA.live || [];
    if (state.view === 'excluded') return DATA.excluded || [];
    return DATA.rows || [];
  }
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var rows = baseRows().filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.view === 'radar' && state.tier !== 'all' && r.tier !== state.tier) return false;
      if (q) {
        var hay = [r.name, r.slug, r.category, r.symbol, r.reason, (r.chains || []).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    return sortRows(rows);
  }
  function sortRows(rows) {
    var copy = rows.slice();
    var byTvl = function (a, b) {
      return b.tvl_usd - a.tvl_usd || a.name.localeCompare(b.name);
    };
    if (state.sort === 'rank') {
      if (state.view === 'radar') return copy.sort(function (a, b) { return a.rank - b.rank; });
      if (state.view === 'live') return copy.sort(function (a, b) { return (b.mcap_usd || 0) - (a.mcap_usd || 0) || byTvl(a, b); });
      return copy.sort(byTvl);
    }
    if (state.sort === 'value') {
      if (state.view === 'radar') return copy.sort(function (a, b) { return b.implied_value_usd - a.implied_value_usd || a.rank - b.rank; });
      if (state.view === 'live') return copy.sort(function (a, b) { return (b.mcap_usd || 0) - (a.mcap_usd || 0); });
      return copy.sort(byTvl);
    }
    if (state.sort === 'tvl') return copy.sort(byTvl);
    if (state.sort === 'growth') {
      return copy.sort(function (a, b) {
        var av = typeof a.change_7d === 'number' ? a.change_7d : -Infinity;
        var bv = typeof b.change_7d === 'number' ? b.change_7d : -Infinity;
        return bv - av || a.name.localeCompare(b.name);
      });
    }
    if (state.sort === 'age') {
      if (state.view !== 'radar') return copy.sort(byTvl);
      return copy.sort(function (a, b) {
        var av = a.age_days === null || a.age_days === undefined ? Infinity : a.age_days;
        var bv = b.age_days === null || b.age_days === undefined ? Infinity : b.age_days;
        return av - bv || a.rank - b.rank;
      });
    }
    return copy;
  }

  /* ---- shell ---------------------------------------------------------------------------------- */
  var categories = (function () {
    var counts = {};
    [].concat(DATA.rows || [], DATA.live || [], DATA.excluded || []).forEach(function (r) {
      var c = r.category || 'Uncategorised';
      counts[c] = (counts[c] || 0) + 1;
    });
    return Object.keys(counts).sort().map(function (c) { return { name: c, count: counts[c] }; });
  })();
  var chains = (function () {
    var counts = {};
    [].concat(DATA.rows || [], DATA.live || [], DATA.excluded || []).forEach(function (r) {
      (r.chains || []).forEach(function (c) { counts[c] = (counts[c] || 0) + 1; });
    });
    return Object.keys(counts).sort().map(function (c) { return { name: c, count: counts[c] }; });
  })();
  var imputed = (DATA.rows || []).filter(function (r) { return r.age_source === 'peer-median'; }).length;

  function options(items, allLabel) {
    return '<option value="all">' + esc(allLabel) + '</option>' + items.map(function (i) {
      return '<option value="' + esc(i.name) + '">' + esc(i.name) + '</option>';
    }).join('');
  }

  function shellHTML() {
    return (
      '<div class="shell">' +
        '<header class="topbar">' +
          '<div class="brand"><span class="radar-mark" aria-hidden="true"></span><div class="brand-text">' +
            '<span class="brand-name">Token Radar</span><span class="brand-sub">Pre-token launch intelligence</span>' +
          '</div></div>' +
          '<div class="top-meta">' +
            '<span class="meta-pill"><span class="dot"></span> sealed snapshot</span>' +
            '<span class="meta-pill">as of <b>' + esc(DATA.as_of) + '</b></span>' +
            '<span class="meta-pill">floor <b>' + fmtUsd(DATA.floor_usd) + '</b></span>' +
            '<span class="meta-pill">model <b>' + esc(DATA.model_version) + '</b></span>' +
          '</div>' +
        '</header>' +
        '<section class="hero">' +
          '<div>' +
            '<div class="kicker">Token Radar / ' + DATA.board_size + ' candidates</div>' +
            '<h1>The pre-token market, ranked by what a launch could be worth.</h1>' +
            '<p class="lede">A radar for the part of the market that has not priced yet. The board scores <b>' + DATA.board_size + ' pre-token protocols</b> from one sealed snapshot: <b>' + DATA.watchlist_size + ' on the watchlist</b> and <b>' + DATA.early_size + ' below the ' + fmtUsd(DATA.floor_usd) + ' floor</b>. Each row carries an implied value, the arithmetic behind it, and a farm plan you can run before a token exists.</p>' +
          '</div>' +
          '<div class="hero-side">' +
            '<div class="line"><span>Protocols scanned</span><b>' + DATA.scanned + '</b></div>' +
            '<div class="line"><span>Watchlist</span><b>' + DATA.watchlist_size + '</b></div>' +
            '<div class="line"><span>Ranked pre-token</span><b>' + DATA.board_size + '</b></div>' +
            '<div class="line"><span>Live tokens set aside</span><b>' + DATA.live_size + '</b></div>' +
            '<div class="line"><span>Rule-excluded</span><b>' + DATA.excluded_size + '</b></div>' +
          '</div>' +
        '</section>' +
        '<section class="stats" aria-label="Radar totals">' +
          stat('Pre-token rows', String(DATA.board_size), DATA.watchlist_size + ' watchlist + ' + DATA.early_size + ' early', 'cyan') +
          stat('Combined implied value', fmtUsd(DATA.total_implied_usd), 'sum of the model, not a market cap', 'gold') +
          stat('Median age, no token', fmtAge(DATA.median_age_days), imputed + ' ages imputed from peers', '') +
          stat('Live tokens set aside', String(DATA.live_size), 'already trades, never ranked', '') +
          stat('Rule-excluded', String(DATA.excluded_size), 'above-floor products and exchanges', '') +
        '</section>' +
        '<div class="controls">' +
          '<div class="field grow"><label for="q">Search</label><input id="q" class="input" type="search" autocomplete="off" spellcheck="false" placeholder="Protocol, category or chain"></div>' +
          '<div class="field"><label for="cat">Category</label><select id="cat" class="select">' + options(categories, 'All categories') + '</select></div>' +
          '<div class="field"><label for="chain">Chain</label><select id="chain" class="select">' + options(chains, 'All chains') + '</select></div>' +
          '<div class="field"><label for="sort">Sort</label><select id="sort" class="select">' +
            '<option value="rank">Rank</option><option value="value">Implied value</option><option value="tvl">TVL</option><option value="growth">7d growth</option><option value="age">Age (youngest)</option>' +
          '</select></div>' +
          '<div class="field"><label>View</label><div class="seg" id="view">' +
            '<button type="button" data-view="radar">Radar ' + DATA.board_size + '</button>' +
            '<button type="button" data-view="live">Live ' + DATA.live_size + '</button>' +
            '<button type="button" data-view="excluded">Excluded ' + DATA.excluded_size + '</button>' +
          '</div></div>' +
          '<div class="field" id="tierField"><label>Tier</label><div class="seg" id="tier">' +
            '<button type="button" data-tier="all">All</button>' +
            '<button type="button" data-tier="watchlist">Watchlist</button>' +
            '<button type="button" data-tier="early">Early</button>' +
          '</div></div>' +
          '<span class="count" id="count"></span>' +
        '</div>' +
        '<div class="chips" id="chips"></div>' +
        '<div id="table"></div>' +
        modelHTML() +
        '<footer class="foot"><span>Built from the ' + esc(DATA.source) + ' snapshot dated ' + esc(DATA.as_of) + '. No network requests: the page reads one local data file. Implied value is a relative score, not a price forecast or investment advice.</span><span>' + DATA.board_size + ' rows · ' + esc(DATA.model_version) + '</span></footer>' +
      '</div>' +
      '<dialog class="drawer" id="detail" aria-label="Protocol detail"></dialog>'
    );
  }
  function stat(label, value, note, tone) {
    return '<div class="stat ' + (tone || '') + '"><div class="label">' + esc(label) + '</div><div class="value">' + value + '</div><div class="note">' + esc(note) + '</div></div>';
  }
  function modelHTML() {
    var cells = [
      ['growth clamp', M.growth_floor + '% to +' + M.growth_cap + '%'],
      ['growth weight', String(M.growth_weight)],
      ['maturity floor', String(M.maturity_floor)],
      ['maturity horizon', M.maturity_days.toLocaleString('en-US') + 'd'],
      ['unknown age', fmtAge(DATA.median_age_days) + ' (peer median)'],
      ['breadth step', '+' + (M.breadth_step * 100).toFixed(0) + '% per chain'],
      ['breadth cap', M.breadth_cap + ' chains'],
      ['default multiple', DEFAULT_MULTIPLE.toFixed(2)]
    ].map(function (c) {
      return '<div class="model-cell"><span>' + esc(c[0]) + '</span><b>' + esc(c[1]) + '</b></div>';
    }).join('');
    var cats = (DATA.category_multiples || []).map(function (c) {
      return '<div class="model-cell"><span>' + esc(c.category) + '</span><b>' + c.multiple.toFixed(2) + '</b></div>';
    }).join('');
    return (
      '<section class="panel model" aria-label="The model">' +
        '<div class="model-head"><div><h2>The model, in the open</h2><p>Every row uses the same function. No protocol name is special-cased. The only hand-set input is the category multiple.</p></div><span class="meta-pill">' + esc(DATA.model_version) + '</span></div>' +
        '<div class="formula">implied = <b>TVL</b> <span class="op">×</span> category multiple <span class="op">×</span> growth multiplier <span class="op">×</span> maturity multiplier <span class="op">×</span> breadth multiplier</div>' +
        '<div class="model-grid">' + cells + '</div>' +
        '<p><b>Why the multiples differ.</b> Chains and DEXs sit high because they capture fees directly. Curators and allocators sit lower because their TVL is other people\'s capital. Bridges and liquid staking sit lower still because their TVL is a wrapped, staked or bridged product. The multiple is the only hand-set input; the other three factors are computed from the snapshot.</p>' +
        '<p><b>The watchlist is a floor, never a ceiling.</b> The board carries all ' + DATA.watchlist_size + ' watchlist protocols and all ' + DATA.early_size + ' pre-token protocols below the ' + fmtUsd(DATA.floor_usd) + ' floor. The ' + DATA.excluded_size + ' above-floor records the house rule leaves out (wrapped, staked, bridged or exchange records) are kept in a separate tab, never ranked. Growth is the seven-day TVL change, damped and clamped; maturity is how long the protocol has run with no token; breadth is the number of chains. A missing listing date takes the peer median, and the row says so.</p>' +
        '<h3>Category multiple</h3>' +
        '<div class="model-grid">' + cats + '</div>' +
      '</section>'
    );
  }

  /* ---- table ---------------------------------------------------------------------------------- */
  function renderTable() {
    var host = document.getElementById('table');
    var rows = filteredRows();
    var max = 1;
    if (state.view === 'radar') rows.forEach(function (r) { max = Math.max(max, r.implied_value_usd); });
    if (rows.length === 0) {
      host.innerHTML = '<div class="panel"><div class="empty"><h2>No rows match this cut.</h2><p>Try a wider category, a different chain, or clear the search. The radar never hides a watchlist protocol because of a filter: clearing the filters brings all ' + DATA.board_size + ' rows back.</p><button class="button primary" type="button" data-reset>Clear filters</button></div></div>';
      host.querySelector('[data-reset]').addEventListener('click', resetFilters);
      return;
    }
    if (state.view === 'radar') host.innerHTML = radarTable(rows, max);
    else if (state.view === 'live') host.innerHTML = liveTable(rows);
    else host.innerHTML = excludedTable(rows);
    var reset = host.querySelector('[data-reset]');
    if (reset) reset.addEventListener('click', resetFilters);
  }
  function sortArrow(key) {
    return state.sort === key ? ' <span class="arrow" aria-hidden="true">▼</span>' : '';
  }
  function radarTable(rows, max) {
    var body = rows.map(function (r) {
      var v = compute(r);
      var w = Math.max(4, Math.round((v.value / max) * 100));
      var g = r.change_7d;
      var growth = typeof g === 'number' ? '<span class="' + (g >= 0 ? 'pos' : 'neg') + '">' + (g >= 0 ? '↑ ' : '↓ ') + fmtPct(g) + '</span>' : '<span style="color:var(--dim)">n/a</span>';
      var age = r.age_days === null || r.age_days === undefined ? '<span style="color:var(--dim)">n/a</span>' : fmtAge(r.age_days) + (r.age_source === 'peer-median' ? '<span title="imputed from the peer median">*</span>' : '');
      var tier = r.tier === 'watchlist' ? '<span class="tier watchlist">Watchlist</span>' : '<span class="tier early">Early</span>';
      return (
        '<tr data-slug="' + esc(r.slug) + '" data-selected="' + (state.p === r.slug) + '" tabindex="0" aria-label="' + esc(r.name) + ', rank ' + r.rank + '">' +
          '<td class="rank' + (r.rank <= 3 ? ' top' : '') + '">' + String(r.rank).padStart(2, '0') + '</td>' +
          '<td><div class="proto"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.category || 'Uncategorised') + ' · ' + esc(shortChains(r.chains)) + (r.structure === 'product-like' ? ' · product' : '') + '</span></div></td>' +
          '<td>' + tier + '</td>' +
          '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
          '<td class="num">' + growth + '</td>' +
          '<td class="num">' + age + '</td>' +
          '<td><div class="implied"><span class="amount">' + fmtUsd(v.value) + '</span><span class="bar"><i style="width:' + w + '%"></i></span></div></td>' +
          '<td><span class="multiple">' + (v.value / r.tvl_usd).toFixed(2) + '×</span></td>' +
        '</tr>'
      );
    }).join('');
    return (
      '<div class="panel"><div class="table-wrap"><table aria-label="Pre-token protocols ranked by implied value">' +
        '<thead><tr>' +
          '<th><button type="button" data-sort="rank">Rank' + sortArrow('rank') + '</button></th>' +
          '<th>Protocol</th><th>Tier</th>' +
          '<th><button type="button" data-sort="tvl">TVL' + sortArrow('tvl') + '</button></th>' +
          '<th><button type="button" data-sort="growth">7d' + sortArrow('growth') + '</button></th>' +
          '<th><button type="button" data-sort="age">Age' + sortArrow('age') + '</button></th>' +
          '<th><button type="button" data-sort="value">Implied value' + sortArrow('value') + '</button></th>' +
          '<th>×TVL</th>' +
        '</tr></thead><tbody>' + body + '</tbody></table></div>' +
        '<div class="caption">Click a row for the equation and a 7-step farm plan. <b>×TVL</b> is the implied value divided by current TVL. An asterisk marks an age imputed from the peer median. Implied value is a relative score from one snapshot, not a forecast.</div>' +
      '</div>'
    );
  }
  function liveTable(rows) {
    var body = rows.map(function (r, i) {
      var g = r.change_7d;
      var growth = typeof g === 'number' ? '<span class="' + (g >= 0 ? 'pos' : 'neg') + '">' + (g >= 0 ? '↑ ' : '↓ ') + fmtPct(g) + '</span>' : '<span style="color:var(--dim)">n/a</span>';
      return (
        '<tr>' +
          '<td class="rank">' + String(i + 1).padStart(2, '0') + '</td>' +
          '<td><div class="proto"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.symbol || 'token trades') + ' · ' + esc(shortChains(r.chains)) + '</span></div></td>' +
          '<td>' + esc(r.category || 'Uncategorised') + '</td>' +
          '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
          '<td class="num">' + fmtUsd(r.mcap_usd) + '</td>' +
          '<td class="num">' + growth + '</td>' +
        '</tr>'
      );
    }).join('');
    return (
      '<div class="panel"><div class="table-wrap"><table aria-label="Protocols whose token already trades">' +
        '<thead><tr><th>#</th><th>Protocol</th><th>Category</th><th>TVL</th><th>Market cap</th><th>7d</th></tr></thead>' +
        '<tbody>' + body + '</tbody></table></div>' +
        '<div class="caption">These protocols record a token, so they are not launch candidates. They sit here as a reference for what a live protocol in the same category is worth. Market cap is the snapshot figure, not a live quote.</div>' +
      '</div>'
    );
  }
  function excludedTable(rows) {
    var body = rows.map(function (r, i) {
      var g = r.change_7d;
      var growth = typeof g === 'number' ? '<span class="' + (g >= 0 ? 'pos' : 'neg') + '">' + (g >= 0 ? '↑ ' : '↓ ') + fmtPct(g) + '</span>' : '<span style="color:var(--dim)">n/a</span>';
      return (
        '<tr>' +
          '<td class="rank">' + String(i + 1).padStart(2, '0') + '</td>' +
          '<td><div class="proto"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.category || 'Uncategorised') + ' · ' + esc(shortChains(r.chains)) + '</span></div></td>' +
          '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
          '<td class="num">' + growth + '</td>' +
          '<td style="color:var(--muted);font-size:12px">' + esc(r.reason) + '</td>' +
        '</tr>'
      );
    }).join('');
    return (
      '<div class="panel"><div class="table-wrap"><table aria-label="Above-floor records the watchlist rule leaves out">' +
        '<thead><tr><th>#</th><th>Protocol</th><th>TVL</th><th>7d</th><th>Why it is set aside</th></tr></thead>' +
        '<tbody>' + body + '</tbody></table></div>' +
        '<div class="caption">These records have no token but sit above the floor and outside the watchlist: mostly wrapped, staked or bridged products whose value belongs to a token that already trades. They are shown for completeness, never ranked. A blank token field is not proof that no token exists; it is the snapshot saying it records none.</div>' +
      '</div>'
    );
  }

  /* ---- chips and controls --------------------------------------------------------------------- */
  function renderChips() {
    var host = document.getElementById('chips');
    var chips = [];
    function chip(text, key) {
      return '<span class="chip">' + esc(text) + ' <button type="button" data-clear="' + key + '" aria-label="Clear ' + esc(text) + '">×</button></span>';
    }
    if (state.q) chips.push(chip('Search: ' + state.q, 'q'));
    if (state.category !== 'all') chips.push(chip('Category: ' + state.category, 'category'));
    if (state.chain !== 'all') chips.push(chip('Chain: ' + state.chain, 'chain'));
    if (state.view === 'radar' && state.tier !== 'all') chips.push(chip('Tier: ' + state.tier, 'tier'));
    if (state.sort !== 'rank') chips.push('<span class="chip neutral">Sort: ' + esc(sortLabel(state.sort)) + '</span>');
    if (chips.length > 0) chips.push('<button type="button" class="chip neutral" data-clear="all">Clear all</button>');
    host.innerHTML = chips.join('');
  }
  function resetFilters() {
    state.q = '';
    state.category = 'all';
    state.chain = 'all';
    state.tier = 'all';
    state.sort = 'rank';
    syncHash();
    updateControls();
    renderTable();
    renderChips();
  }
  function updateControls() {
    var q = document.getElementById('q');
    if (q && document.activeElement !== q) q.value = state.q;
    var cat = document.getElementById('cat');
    if (cat) cat.value = state.category;
    var chain = document.getElementById('chain');
    if (chain) chain.value = state.chain;
    var sort = document.getElementById('sort');
    if (sort) sort.value = state.sort;
    var tierField = document.getElementById('tierField');
    if (tierField) tierField.style.display = state.view === 'radar' ? '' : 'none';
    document.querySelectorAll('#view button[data-view]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-view') === state.view));
    });
    document.querySelectorAll('#tier button[data-tier]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-tier') === state.tier));
    });
    var count = document.getElementById('count');
    if (count) {
      var noun = state.view === 'radar' ? 'rows' : state.view === 'live' ? 'tokens' : 'records';
      count.textContent = filteredRows().length + ' of ' + baseRows().length + ' ' + noun;
    }
  }

  /* ---- detail drawer -------------------------------------------------------------------------- */
  function detailHTML(r) {
    var v = compute(r);
    var capital = capitalFor(r.tvl_usd);
    var hold = holdDaysFor(r.age_days);
    var targetGrowth = clamp(v.growthPct + 20, M.growth_floor, M.growth_cap);
    if (targetGrowth === v.growthPct) targetGrowth = clamp(v.growthPct - 20, M.growth_floor, M.growth_cap);
    var altGrowth = valueAt(v.tvl, v.cat, targetGrowth, v.maturity, v.breadth);
    var altBreadth = valueAt(v.tvl, v.cat, v.growthPct, v.maturity, 1 + M.breadth_step * Math.min(Math.max((r.chains || []).length, 0), M.breadth_cap));
    var altMaturity = valueAt(v.tvl, v.cat, v.growthPct, M.maturity_floor + (Math.min(v.age + 365, M.maturity_days) / M.maturity_days) * M.maturity_range, v.breadth);
    var altCat = valueAt(v.tvl, v.cat + 0.05, v.growthPct, v.maturity, v.breadth);
    var equation = [
      ['TVL', fmtUsd(v.tvl), 'the snapshot figure'],
      ['× category (' + esc(r.category || 'Uncategorised') + ')', v.cat.toFixed(2), 'hand-set multiple for the category'],
      ['× growth (' + fmtPct(v.growthPct) + ' 7d)', v.growth.toFixed(3), 'clamped to ' + M.growth_floor + '%..+' + M.growth_cap + '%'],
      ['× maturity (' + fmtAge(v.age) + ')', v.maturity.toFixed(3), r.age_source === 'peer-median' ? 'age imputed from the peer median' : 'listed ' + esc(r.listed_at || '')],
      ['× breadth (' + (r.chains || []).length + ' chain' + ((r.chains || []).length === 1 ? '' : 's') + ')', v.breadth.toFixed(3), 'up to +' + (M.breadth_step * M.breadth_cap * 100).toFixed(0) + '%'],
      ['= implied value', fmtUsd(v.value), 'relative score, not a forecast']
    ].map(function (row, i) {
      return '<div class="row' + (i === 5 ? ' total' : '') + '"><span>' + row[0] + '</span><b title="' + esc(row[2]) + '">' + row[1] + '</b></div>';
    }).join('');
    var moves = [
      ['TVL +10%', fmtUsd(v.value * 0.1)],
      ['7d growth to ' + fmtPct(targetGrowth), signedUsd(altGrowth - v.value)],
      ['One more chain', signedUsd(altBreadth - v.value)],
      ['Age +1 year', signedUsd(altMaturity - v.value)],
      ['Category multiple +0.05', signedUsd(altCat - v.value)]
    ].map(function (row) {
      return '<div class="row"><span>' + esc(row[0]) + '</span><b>' + row[1] + '</b></div>';
    }).join('');
    var steps = (r.farm_steps || []).map(function (s, i) {
      var m = s.match(/^(.*?) Cost: (.*?)\. Time: (.*?)\.$/);
      var text = m ? m[1] : s;
      var meta = m ? '<div class="meta"><span>Cost: ' + esc(m[2]) + '</span><span>Time: ' + esc(m[3]) + '</span></div>' : '';
      return '<li class="step"><span class="n">' + (i + 1) + '</span><div class="text"><b>' + esc(text) + '</b>' + meta + '</div></li>';
    }).join('');
    var productNote = r.structure === 'product-like'
      ? '<div class="risk"><b>Product-like category.</b> The snapshot records no token here, but ' + esc(r.name) + ' sits in a category that is often a wrapped, staked or bridged product of a token that already trades. It carries a lower category multiple and ranks below direct protocols. Treat the plan as a way to use the product, not as evidence of a token.</div>'
      : '';
    return (
      '<div class="drawer-inner">' +
        '<div class="drawer-head"><div><div class="rankline">#' + r.rank + ' of ' + DATA.board_size + ' · ' + esc(r.tier) + ' · ' + esc(r.structure) + '</div><h2>' + esc(r.name) + '</h2><div class="sub">' + esc(r.category || 'Uncategorised') + ' · ' + esc((r.chains || []).join(' · ') || 'chain unknown') + '</div></div><button type="button" class="close" data-close>Close</button></div>' +
        '<div class="big-value"><div class="label">Implied launch value</div><div class="amount">' + fmtUsd(v.value) + '</div><div class="note">' + ((v.value / v.tvl) * 100).toFixed(1) + '% of TVL · model ' + esc(DATA.model_version) + '</div></div>' +
        '<section class="section"><h3>The equation</h3><div class="equation">' + equation + '</div></section>' +
        '<section class="section"><h3>What moves it</h3><p>Each line is a one-step sensitivity on the same formula, so a reader can see which input matters most for this protocol.</p><div class="equation">' + moves + '</div></section>' +
        '<section class="section"><h3>Farm plan</h3><p><b>Budget ' + fmtUsd(capital) + '</b> · hold at least <b>' + hold + ' days</b> · ' + (r.farm_steps || []).length + ' steps. Capital is a suggested clip, not a minimum; never bridge more than you can leave for the full hold.</p><ol class="steps">' + steps + '</ol></section>' +
        productNote +
        '<div class="risk"><b>Read this first.</b> The snapshot records no token; that is not a claim that none exists. A farm plan is not an endorsement: check the contract address on the protocol\'s own site, keep the position small, and never pay anyone to claim a token. Tax and legal treatment depends on where you live.</div>' +
        '<section class="section"><h3>Snapshot fields</h3><div class="equation">' +
          '<div class="row"><span>slug</span><b>' + esc(r.slug) + '</b></div>' +
          '<div class="row"><span>TVL</span><b>' + fmtUsd(r.tvl_usd) + '</b></div>' +
          '<div class="row"><span>7d change</span><b>' + (typeof r.change_7d === 'number' ? fmtPct(r.change_7d) : 'null') + '</b></div>' +
          '<div class="row"><span>listed at</span><b>' + esc(r.listed_at || 'null') + '</b></div>' +
          '<div class="row"><span>chains</span><b>' + esc((r.chains || []).join(', ') || 'none recorded') + '</b></div>' +
          '<div class="row"><span>token fields</span><b>mcap, gecko id and symbol all null</b></div>' +
        '</div></section>' +
      '</div>'
    );
  }
  function openDetail(slug, sync) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.p = slug;
    if (sync !== false) syncHash();
    var dlg = document.getElementById('detail');
    dlg.innerHTML = detailHTML(row);
    if (!dlg.open) dlg.showModal();
    document.body.classList.add('drawer-open');
    document.querySelectorAll('#table tr[data-slug]').forEach(function (tr) {
      tr.setAttribute('data-selected', String(tr.getAttribute('data-slug') === slug));
    });
  }
  function closeDetail(sync) {
    state.p = '';
    var dlg = document.getElementById('detail');
    if (dlg && dlg.open) dlg.close();
    document.body.classList.remove('drawer-open');
    document.querySelectorAll('#table tr[data-slug]').forEach(function (tr) { tr.setAttribute('data-selected', 'false'); });
    if (sync !== false) syncHash();
  }

  /* ---- bind ----------------------------------------------------------------------------------- */
  function bind() {
    var q = document.getElementById('q');
    q.addEventListener('input', function (e) {
      state.q = e.target.value;
      syncHash();
      renderTable();
      renderChips();
      updateControls();
    });
    document.getElementById('cat').addEventListener('change', function (e) {
      state.category = e.target.value;
      syncHash();
      renderTable();
      renderChips();
      updateControls();
    });
    document.getElementById('chain').addEventListener('change', function (e) {
      state.chain = e.target.value;
      syncHash();
      renderTable();
      renderChips();
      updateControls();
    });
    document.getElementById('sort').addEventListener('change', function (e) {
      state.sort = e.target.value;
      syncHash();
      renderTable();
      renderChips();
      updateControls();
    });
    document.getElementById('view').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-view]');
      if (!b) return;
      state.view = b.getAttribute('data-view');
      if (state.view !== 'radar') state.tier = 'all';
      syncHash();
      renderTable();
      renderChips();
      updateControls();
    });
    document.getElementById('tier').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-tier]');
      if (!b) return;
      state.tier = b.getAttribute('data-tier');
      syncHash();
      renderTable();
      renderChips();
      updateControls();
    });
    document.getElementById('chips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-clear]');
      if (!b) return;
      var key = b.getAttribute('data-clear');
      if (key === 'all') {
        resetFilters();
        return;
      }
      state[key] = DEFAULTS[key];
      syncHash();
      updateControls();
      renderTable();
      renderChips();
    });
    document.getElementById('table').addEventListener('click', function (e) {
      var sort = e.target.closest('[data-sort]');
      if (sort) {
        state.sort = sort.getAttribute('data-sort');
        syncHash();
        renderTable();
        renderChips();
        updateControls();
        return;
      }
      var tr = e.target.closest('tr[data-slug]');
      if (tr) openDetail(tr.getAttribute('data-slug'));
    });
    document.getElementById('table').addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var tr = e.target.closest('tr[data-slug]');
      if (!tr) return;
      e.preventDefault();
      openDetail(tr.getAttribute('data-slug'));
    });
    var dlg = document.getElementById('detail');
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg || e.target.closest('[data-close]')) closeDetail();
    });
    dlg.addEventListener('close', function () {
      state.p = '';
      syncHash();
      document.body.classList.remove('drawer-open');
      document.querySelectorAll('#table tr[data-slug]').forEach(function (tr) { tr.setAttribute('data-selected', 'false'); });
    });
    window.addEventListener('hashchange', function () {
      readHash();
      updateControls();
      renderTable();
      renderChips();
      if (state.p) openDetail(state.p, false);
      else {
        var open = document.getElementById('detail');
        if (open && open.open) open.close();
      }
    });
  }

  /* ---- start ---------------------------------------------------------------------------------- */
  readHash();
  main.innerHTML = shellHTML();
  bind();
  renderTable();
  renderChips();
  updateControls();
  if (state.p) openDetail(state.p, false);
  main.removeAttribute('aria-busy');
  window.__RADAR_READY__ = true;
})();
