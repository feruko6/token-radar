/* Token Radar 2.0 dashboard.
   Reads window.RADAR from ../data.js, ranks nothing on its own, and makes no network
   requests. The value model is repeated here so a reader can audit the equation in the
   page source. */
(function () {
  'use strict';

  var radar = window.RADAR;
  var boardEl = document.getElementById('board');

  if (!radar || !Array.isArray(radar.rows)) {
    boardEl.removeAttribute('aria-busy');
    boardEl.innerHTML =
      '<div class="shell"><div class="panel empty"><h1>data.js did not load</h1>' +
      '<p>This page expects the radar data beside it. Run <b>node main.ts</b> from the entry root, then open <b>dashboard/index.html</b>.</p></div></div>';
    return;
  }

  /* ---- the model, repeated from lib/model.ts so the page is self-auditing ---------------- */
  var MULTIPLES_BY_CATEGORY = {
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
  var DEFAULT_CATEGORY_MULTIPLE = 0.22;
  var CONSTANTS = Object.assign(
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
    radar.constants || {}
  );

  /* ---- formatting ------------------------------------------------------------------------ */
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function formatUsd(value) {
    if (typeof value !== 'number' || !isFinite(value)) return 'n/a';
    var magnitude = Math.abs(value);
    if (magnitude >= 1e9) return '$' + (value / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
    if (magnitude >= 1e6) return '$' + (value / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (magnitude >= 1e3) return '$' + (value / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(value);
  }
  function formatSignedUsd(value) {
    if (typeof value !== 'number' || !isFinite(value)) return 'n/a';
    return (value >= 0 ? '+$' : '-$') + formatUsd(Math.abs(value)).slice(1);
  }
  function formatPct(value) {
    if (typeof value !== 'number' || !isFinite(value)) return 'n/a';
    return (value > 0 ? '+' : '') + value.toFixed(1) + '%';
  }
  function formatAge(days) {
    if (typeof days !== 'number' || !isFinite(days)) return 'n/a';
    if (days < 365) return days + 'd';
    return (days / 365).toFixed(1) + 'y';
  }
  function clampNumber(value, low, high) {
    return Math.min(high, Math.max(low, value));
  }
  function multipleForCategory(category) {
    return category === null || category === undefined
      ? DEFAULT_CATEGORY_MULTIPLE
      : MULTIPLES_BY_CATEGORY[category] || DEFAULT_CATEGORY_MULTIPLE;
  }
  function chainSummary(chains, limit) {
    limit = limit || 2;
    if (!chains || chains.length === 0) return 'chain unknown';
    if (chains.length <= limit) return chains.join(' · ');
    return chains.slice(0, limit).join(' · ') + ' +' + (chains.length - limit);
  }
  function labelForSort(key) {
    return { rank: 'Rank', value: 'Implied value', tvl: 'TVL', growth: '7d growth', age: 'Age' }[key] || key;
  }

  /* ---- the one scoring function ---------------------------------------------------------- */
  function scoreRow(row) {
    var tvl = row.tvl_usd;
    var categoryMultiple = multipleForCategory(row.category);
    var age =
      row.age_days === null || row.age_days === undefined ? radar.median_age_days : row.age_days;
    var maturity =
      CONSTANTS.maturity_floor +
      (Math.min(Math.max(age, 0), CONSTANTS.maturity_days) / CONSTANTS.maturity_days) *
        CONSTANTS.maturity_range;
    var growthPct = clampNumber(
      typeof row.change_7d === 'number' ? row.change_7d : 0,
      CONSTANTS.growth_floor,
      CONSTANTS.growth_cap
    );
    var growth = 1 + (growthPct / 100) * CONSTANTS.growth_weight;
    var breadth =
      1 +
      CONSTANTS.breadth_step *
        Math.min(Math.max((row.chains || []).length - 1, 0), CONSTANTS.breadth_cap);
    var value = Math.max(1, Math.round(tvl * categoryMultiple * growth * maturity * breadth));
    return {
      tvl: tvl,
      cat: categoryMultiple,
      age: age,
      maturity: maturity,
      growthPct: growthPct,
      growth: growth,
      breadth: breadth,
      value: value
    };
  }
  function impliedAt(tvl, cat, growthPct, maturity, breadth) {
    return Math.max(
      1,
      Math.round(
        tvl * cat * (1 + (growthPct / 100) * CONSTANTS.growth_weight) * maturity * breadth
      )
    );
  }
  function capitalForTvl(tvl) {
    if (tvl >= 5e9) return 500;
    if (tvl >= 1e9) return 250;
    if (tvl >= 25e7) return 150;
    if (tvl >= 5e7) return 100;
    return 50;
  }
  function holdFor(age) {
    if (age === null || age === undefined) return 45;
    if (age < 180) return 90;
    if (age < 365) return 60;
    if (age < 730) return 45;
    return 30;
  }

  /* ---- state and URL --------------------------------------------------------------------- */
  var DEFAULT_STATE = {
    q: '',
    category: 'all',
    chain: 'all',
    tier: 'all',
    sort: 'rank',
    view: 'radar',
    p: ''
  };
  var ui = Object.assign({}, DEFAULT_STATE);
  var SORT_KEYS = ['rank', 'value', 'tvl', 'growth', 'age'];
  var VIEW_KEYS = ['radar', 'live', 'excluded'];
  var TIER_KEYS = ['all', 'watchlist', 'early'];

  function readStateFromHash() {
    var raw = location.hash.replace(/^#/, '');
    var params = new URLSearchParams(raw);
    ui.q = params.get('q') || '';
    ui.category = params.get('category') || 'all';
    ui.chain = params.get('chain') || 'all';
    ui.tier = TIER_KEYS.indexOf(params.get('tier')) >= 0 ? params.get('tier') : 'all';
    ui.sort = SORT_KEYS.indexOf(params.get('sort')) >= 0 ? params.get('sort') : 'rank';
    ui.view = VIEW_KEYS.indexOf(params.get('view')) >= 0 ? params.get('view') : 'radar';
    ui.p = params.get('p') || '';
  }
  function writeStateToHash() {
    var params = new URLSearchParams();
    if (ui.q) params.set('q', ui.q);
    if (ui.category !== 'all') params.set('category', ui.category);
    if (ui.chain !== 'all') params.set('chain', ui.chain);
    if (ui.tier !== 'all' && ui.view === 'radar') params.set('tier', ui.tier);
    if (ui.sort !== 'rank') params.set('sort', ui.sort);
    if (ui.view !== 'radar') params.set('view', ui.view);
    if (ui.p) params.set('p', ui.p);
    var hash = params.toString();
    try {
      history.replaceState(null, '', hash ? '#' + hash : location.pathname + location.search);
    } catch (err) {
      /* file:// can refuse replaceState; the page still works without a shareable hash */
    }
  }

  /* ---- filters and sorts ----------------------------------------------------------------- */
  function rowsForView() {
    if (ui.view === 'live') return radar.live || [];
    if (ui.view === 'excluded') return radar.excluded || [];
    return radar.rows || [];
  }
  function visibleRows() {
    var query = ui.q.trim().toLowerCase();
    var rows = rowsForView().filter(function (row) {
      if (ui.category !== 'all' && (row.category || 'Uncategorised') !== ui.category) return false;
      if (ui.chain !== 'all' && (row.chains || []).indexOf(ui.chain) < 0) return false;
      if (ui.view === 'radar' && ui.tier !== 'all' && row.tier !== ui.tier) return false;
      if (query) {
        var haystack = [row.name, row.slug, row.category, row.symbol, row.reason, (row.chains || []).join(' ')]
          .join(' ')
          .toLowerCase();
        if (haystack.indexOf(query) < 0) return false;
      }
      return true;
    });
    return sortForView(rows);
  }
  function sortForView(rows) {
    var copy = rows.slice();
    var byTvl = function (a, b) {
      return b.tvl_usd - a.tvl_usd || a.name.localeCompare(b.name);
    };
    if (ui.sort === 'rank') {
      if (ui.view === 'radar')
        return copy.sort(function (a, b) {
          return a.rank - b.rank;
        });
      if (ui.view === 'live')
        return copy.sort(function (a, b) {
          return (b.mcap_usd || 0) - (a.mcap_usd || 0) || byTvl(a, b);
        });
      return copy.sort(byTvl);
    }
    if (ui.sort === 'value') {
      if (ui.view === 'radar')
        return copy.sort(function (a, b) {
          return b.implied_value_usd - a.implied_value_usd || a.rank - b.rank;
        });
      if (ui.view === 'live')
        return copy.sort(function (a, b) {
          return (b.mcap_usd || 0) - (a.mcap_usd || 0);
        });
      return copy.sort(byTvl);
    }
    if (ui.sort === 'tvl') return copy.sort(byTvl);
    if (ui.sort === 'growth') {
      return copy.sort(function (a, b) {
        var av = typeof a.change_7d === 'number' ? a.change_7d : -Infinity;
        var bv = typeof b.change_7d === 'number' ? b.change_7d : -Infinity;
        return bv - av || a.name.localeCompare(b.name);
      });
    }
    if (ui.sort === 'age') {
      if (ui.view !== 'radar') return copy.sort(byTvl);
      return copy.sort(function (a, b) {
        var av = a.age_days === null || a.age_days === undefined ? Infinity : a.age_days;
        var bv = b.age_days === null || b.age_days === undefined ? Infinity : b.age_days;
        return av - bv || a.rank - b.rank;
      });
    }
    return copy;
  }

  /* ---- shell ----------------------------------------------------------------------------- */
  var categoryCounts = (function () {
    var counts = {};
    [].concat(radar.rows || [], radar.live || [], radar.excluded || []).forEach(function (row) {
      var category = row.category || 'Uncategorised';
      counts[category] = (counts[category] || 0) + 1;
    });
    return Object.keys(counts)
      .sort()
      .map(function (category) {
        return { name: category, count: counts[category] };
      });
  })();
  var chainCounts = (function () {
    var counts = {};
    [].concat(radar.rows || [], radar.live || [], radar.excluded || []).forEach(function (row) {
      (row.chains || []).forEach(function (chain) {
        counts[chain] = (counts[chain] || 0) + 1;
      });
    });
    return Object.keys(counts)
      .sort()
      .map(function (chain) {
        return { name: chain, count: counts[chain] };
      });
  })();
  var imputedAges = (radar.rows || []).filter(function (row) {
    return row.age_source === 'peer-median';
  }).length;

  function optionTags(items, allLabel) {
    return (
      '<option value="all">' +
      escapeHtml(allLabel) +
      '</option>' +
      items
        .map(function (item) {
          return '<option value="' + escapeHtml(item.name) + '">' + escapeHtml(item.name) + '</option>';
        })
        .join('')
    );
  }

  function renderShell() {
    return (
      '<div class="shell">' +
      '<header class="topbar">' +
      '<div class="brand"><span class="radar-mark" aria-hidden="true"></span><div class="brand-text">' +
      '<span class="brand-name">Token Radar</span><span class="brand-sub">Pre-token launch intelligence</span>' +
      '</div></div>' +
      '<div class="top-meta">' +
      '<span class="meta-pill"><span class="dot"></span> sealed snapshot</span>' +
      '<span class="meta-pill">as of <b>' +
      escapeHtml(radar.as_of) +
      '</b></span>' +
      '<span class="meta-pill">floor <b>' +
      formatUsd(radar.floor_usd) +
      '</b></span>' +
      '<span class="meta-pill">model <b>' +
      escapeHtml(radar.model_version) +
      '</b></span>' +
      '</div>' +
      '</header>' +
      '<section class="hero">' +
      '<div>' +
      '<div class="kicker">Token Radar / ' +
      radar.board_size +
      ' candidates</div>' +
      '<h1>The pre-token market, ranked by what a launch could be worth.</h1>' +
      '<p class="lede">A radar for the part of the market that has not priced yet. The board scores <b>' +
      radar.board_size +
      ' pre-token protocols</b> from one sealed snapshot: <b>' +
      radar.watchlist_size +
      ' on the watchlist</b> and <b>' +
      radar.early_size +
      ' below the ' +
      formatUsd(radar.floor_usd) +
      ' floor</b>. Each row carries an implied value, the arithmetic behind it, and a farm plan you can run before a token exists.</p>' +
      '</div>' +
      '<div class="hero-side">' +
      '<div class="line"><span>Protocols scanned</span><b>' +
      radar.scanned +
      '</b></div>' +
      '<div class="line"><span>Watchlist</span><b>' +
      radar.watchlist_size +
      '</b></div>' +
      '<div class="line"><span>Ranked pre-token</span><b>' +
      radar.board_size +
      '</b></div>' +
      '<div class="line"><span>Live tokens set aside</span><b>' +
      radar.live_size +
      '</b></div>' +
      '<div class="line"><span>Rule-excluded</span><b>' +
      radar.excluded_size +
      '</b></div>' +
      '</div>' +
      '</section>' +
      '<section class="stats" aria-label="Radar totals">' +
      statCard(
        'Pre-token rows',
        String(radar.board_size),
        radar.watchlist_size + ' watchlist + ' + radar.early_size + ' early',
        'cyan'
      ) +
      statCard(
        'Combined implied value',
        formatUsd(radar.total_implied_usd),
        'sum of the model, not a market cap',
        'gold'
      ) +
      statCard(
        'Median age, no token',
        formatAge(radar.median_age_days),
        imputedAges + ' ages imputed from peers',
        ''
      ) +
      statCard('Live tokens set aside', String(radar.live_size), 'already trades, never ranked', '') +
      statCard('Rule-excluded', String(radar.excluded_size), 'above-floor products and exchanges', '') +
      '</section>' +
      '<div class="controls">' +
      '<div class="field grow"><label for="q">Search</label><input id="q" class="input" type="search" autocomplete="off" spellcheck="false" placeholder="Protocol, category or chain"></div>' +
      '<div class="field"><label for="cat">Category</label><select id="cat" class="select">' +
      optionTags(categoryCounts, 'All categories') +
      '</select></div>' +
      '<div class="field"><label for="chain">Chain</label><select id="chain" class="select">' +
      optionTags(chainCounts, 'All chains') +
      '</select></div>' +
      '<div class="field"><label for="sort">Sort</label><select id="sort" class="select">' +
      '<option value="rank">Rank</option><option value="value">Implied value</option><option value="tvl">TVL</option><option value="growth">7d growth</option><option value="age">Age (youngest)</option>' +
      '</select></div>' +
      '<div class="field"><label>View</label><div class="seg" id="view">' +
      '<button type="button" data-view="radar">Radar ' +
      radar.board_size +
      '</button>' +
      '<button type="button" data-view="live">Live ' +
      radar.live_size +
      '</button>' +
      '<button type="button" data-view="excluded">Excluded ' +
      radar.excluded_size +
      '</button>' +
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
      renderModelPanel() +
      '<footer class="foot"><span>Built from the ' +
      escapeHtml(radar.source) +
      ' snapshot dated ' +
      escapeHtml(radar.as_of) +
      '. No network requests: the page reads one local data file. Implied value is a relative score, not a price forecast or investment advice.</span><span>' +
      radar.board_size +
      ' rows · ' +
      escapeHtml(radar.model_version) +
      '</span></footer>' +
      '</div>' +
      '<dialog class="drawer" id="detail" aria-label="Protocol detail"></dialog>'
    );
  }
  function statCard(label, value, note, tone) {
    return (
      '<div class="stat ' +
      (tone || '') +
      '"><div class="label">' +
      escapeHtml(label) +
      '</div><div class="value">' +
      value +
      '</div><div class="note">' +
      escapeHtml(note) +
      '</div></div>'
    );
  }
  function renderModelPanel() {
    var cells = [
      ['growth clamp', CONSTANTS.growth_floor + '% to +' + CONSTANTS.growth_cap + '%'],
      ['growth weight', String(CONSTANTS.growth_weight)],
      ['maturity floor', String(CONSTANTS.maturity_floor)],
      ['maturity horizon', CONSTANTS.maturity_days.toLocaleString('en-US') + 'd'],
      ['unknown age', formatAge(radar.median_age_days) + ' (peer median)'],
      ['breadth step', '+' + (CONSTANTS.breadth_step * 100).toFixed(0) + '% per chain'],
      ['breadth cap', CONSTANTS.breadth_cap + ' chains'],
      ['default multiple', DEFAULT_CATEGORY_MULTIPLE.toFixed(2)]
    ]
      .map(function (cell) {
        return (
          '<div class="model-cell"><span>' +
          escapeHtml(cell[0]) +
          '</span><b>' +
          escapeHtml(cell[1]) +
          '</b></div>'
        );
      })
      .join('');
    var cats = (radar.category_multiples || [])
      .map(function (entry) {
        return (
          '<div class="model-cell"><span>' +
          escapeHtml(entry.category) +
          '</span><b>' +
          entry.multiple.toFixed(2) +
          '</b></div>'
        );
      })
      .join('');
    return (
      '<section class="panel model" aria-label="The model">' +
      '<div class="model-head"><div><h2>The model, in the open</h2><p>Every row uses the same function. No protocol name is special-cased. The only hand-set input is the category multiple.</p></div><span class="meta-pill">' +
      escapeHtml(radar.model_version) +
      '</span></div>' +
      '<div class="formula">implied = <b>TVL</b> <span class="op">×</span> category multiple <span class="op">×</span> growth multiplier <span class="op">×</span> maturity multiplier <span class="op">×</span> breadth multiplier</div>' +
      '<div class="model-grid">' +
      cells +
      '</div>' +
      '<p><b>Why the multiples differ.</b> Chains and DEXs sit high because they capture fees directly. Curators and allocators sit lower because their TVL is other people\'s capital. Bridges and liquid staking sit lower still because their TVL is a wrapped, staked or bridged product. The multiple is the only hand-set input; the other three factors are computed from the snapshot.</p>' +
      '<p><b>The watchlist is a floor, never a ceiling.</b> The board carries all ' +
      radar.watchlist_size +
      ' watchlist protocols and all ' +
      radar.early_size +
      ' pre-token protocols below the ' +
      formatUsd(radar.floor_usd) +
      ' floor. The ' +
      radar.excluded_size +
      ' above-floor records the house rule leaves out (wrapped, staked, bridged or exchange records) are kept in a separate tab, never ranked. Growth is the seven-day TVL change, damped and clamped; maturity is how long the protocol has run with no token; breadth is the number of chains. A missing listing date takes the peer median, and the row says so.</p>' +
      '<h3>Category multiple</h3>' +
      '<div class="model-grid">' +
      cats +
      '</div>' +
      '</section>'
    );
  }

  /* ---- table ----------------------------------------------------------------------------- */
  function renderBoard() {
    var host = document.getElementById('table');
    var rows = visibleRows();
    var max = 1;
    if (ui.view === 'radar')
      rows.forEach(function (row) {
        max = Math.max(max, row.implied_value_usd);
      });
    if (rows.length === 0) {
      host.innerHTML =
        '<div class="panel"><div class="empty"><h2>No rows match this cut.</h2><p>Try a wider category, a different chain, or clear the search. The radar never hides a watchlist protocol because of a filter: clearing the filters brings all ' +
        radar.board_size +
        ' rows back.</p><button class="button primary" type="button" data-reset>Clear filters</button></div></div>';
      host.querySelector('[data-reset]').addEventListener('click', clearFilters);
      return;
    }
    if (ui.view === 'radar') host.innerHTML = radarTableView(rows, max);
    else if (ui.view === 'live') host.innerHTML = liveTableView(rows);
    else host.innerHTML = excludedTableView(rows);
    var reset = host.querySelector('[data-reset]');
    if (reset) reset.addEventListener('click', clearFilters);
  }
  function arrowFor(key) {
    return ui.sort === key ? ' <span class="arrow" aria-hidden="true">▼</span>' : '';
  }
  function radarTableView(rows, max) {
    var body = rows
      .map(function (row) {
        var scored = scoreRow(row);
        var width = Math.max(4, Math.round((scored.value / max) * 100));
        var change = row.change_7d;
        var growth =
          typeof change === 'number'
            ? '<span class="' +
              (change >= 0 ? 'pos' : 'neg') +
              '">' +
              (change >= 0 ? '↑ ' : '↓ ') +
              formatPct(change) +
              '</span>'
            : '<span style="color:var(--dim)">n/a</span>';
        var age =
          row.age_days === null || row.age_days === undefined
            ? '<span style="color:var(--dim)">n/a</span>'
            : formatAge(row.age_days) +
              (row.age_source === 'peer-median'
                ? '<span title="imputed from the peer median">*</span>'
                : '');
        var tier =
          row.tier === 'watchlist'
            ? '<span class="tier watchlist">Watchlist</span>'
            : '<span class="tier early">Early</span>';
        return (
          '<tr data-slug="' +
          escapeHtml(row.slug) +
          '" data-selected="' +
          (ui.p === row.slug) +
          '" tabindex="0" aria-label="' +
          escapeHtml(row.name) +
          ', rank ' +
          row.rank +
          '">' +
          '<td class="rank' +
          (row.rank <= 3 ? ' top' : '') +
          '">' +
          String(row.rank).padStart(2, '0') +
          '</td>' +
          '<td><div class="proto"><b>' +
          escapeHtml(row.name) +
          '</b><span class="sub">' +
          escapeHtml(row.category || 'Uncategorised') +
          ' · ' +
          escapeHtml(chainSummary(row.chains)) +
          (row.structure === 'product-like' ? ' · product' : '') +
          '</span></div></td>' +
          '<td>' +
          tier +
          '</td>' +
          '<td class="num">' +
          formatUsd(row.tvl_usd) +
          '</td>' +
          '<td class="num">' +
          growth +
          '</td>' +
          '<td class="num">' +
          age +
          '</td>' +
          '<td><div class="implied"><span class="amount">' +
          formatUsd(scored.value) +
          '</span><span class="bar"><i style="width:' +
          width +
          '%"></i></span></div></td>' +
          '<td><span class="multiple">' +
          (scored.value / row.tvl_usd).toFixed(2) +
          '×</span></td>' +
          '</tr>'
        );
      })
      .join('');
    return (
      '<div class="panel"><div class="table-wrap"><table aria-label="Pre-token protocols ranked by implied value">' +
      '<thead><tr>' +
      '<th><button type="button" data-sort="rank">Rank' +
      arrowFor('rank') +
      '</button></th>' +
      '<th>Protocol</th><th>Tier</th>' +
      '<th><button type="button" data-sort="tvl">TVL' +
      arrowFor('tvl') +
      '</button></th>' +
      '<th><button type="button" data-sort="growth">7d' +
      arrowFor('growth') +
      '</button></th>' +
      '<th><button type="button" data-sort="age">Age' +
      arrowFor('age') +
      '</button></th>' +
      '<th><button type="button" data-sort="value">Implied value' +
      arrowFor('value') +
      '</button></th>' +
      '<th>×TVL</th>' +
      '</tr></thead><tbody>' +
      body +
      '</tbody></table></div>' +
      '<div class="caption">Click a row for the equation and a 7-step farm plan. <b>×TVL</b> is the implied value divided by current TVL. An asterisk marks an age imputed from the peer median. Implied value is a relative score from one snapshot, not a forecast.</div>' +
      '</div>'
    );
  }
  function liveTableView(rows) {
    var body = rows
      .map(function (row, index) {
        var change = row.change_7d;
        var growth =
          typeof change === 'number'
            ? '<span class="' +
              (change >= 0 ? 'pos' : 'neg') +
              '">' +
              (change >= 0 ? '↑ ' : '↓ ') +
              formatPct(change) +
              '</span>'
            : '<span style="color:var(--dim)">n/a</span>';
        return (
          '<tr>' +
          '<td class="rank">' +
          String(index + 1).padStart(2, '0') +
          '</td>' +
          '<td><div class="proto"><b>' +
          escapeHtml(row.name) +
          '</b><span class="sub">' +
          escapeHtml(row.symbol || 'token trades') +
          ' · ' +
          escapeHtml(chainSummary(row.chains)) +
          '</span></div></td>' +
          '<td>' +
          escapeHtml(row.category || 'Uncategorised') +
          '</td>' +
          '<td class="num">' +
          formatUsd(row.tvl_usd) +
          '</td>' +
          '<td class="num">' +
          formatUsd(row.mcap_usd) +
          '</td>' +
          '<td class="num">' +
          growth +
          '</td>' +
          '</tr>'
        );
      })
      .join('');
    return (
      '<div class="panel"><div class="table-wrap"><table aria-label="Protocols whose token already trades">' +
      '<thead><tr><th>#</th><th>Protocol</th><th>Category</th><th>TVL</th><th>Market cap</th><th>7d</th></tr></thead>' +
      '<tbody>' +
      body +
      '</tbody></table></div>' +
      '<div class="caption">These protocols record a token, so they are not launch candidates. They sit here as a reference for what a live protocol in the same category is worth. Market cap is the snapshot figure, not a live quote.</div>' +
      '</div>'
    );
  }
  function excludedTableView(rows) {
    var body = rows
      .map(function (row, index) {
        var change = row.change_7d;
        var growth =
          typeof change === 'number'
            ? '<span class="' +
              (change >= 0 ? 'pos' : 'neg') +
              '">' +
              (change >= 0 ? '↑ ' : '↓ ') +
              formatPct(change) +
              '</span>'
            : '<span style="color:var(--dim)">n/a</span>';
        return (
          '<tr>' +
          '<td class="rank">' +
          String(index + 1).padStart(2, '0') +
          '</td>' +
          '<td><div class="proto"><b>' +
          escapeHtml(row.name) +
          '</b><span class="sub">' +
          escapeHtml(row.category || 'Uncategorised') +
          ' · ' +
          escapeHtml(chainSummary(row.chains)) +
          '</span></div></td>' +
          '<td class="num">' +
          formatUsd(row.tvl_usd) +
          '</td>' +
          '<td class="num">' +
          growth +
          '</td>' +
          '<td style="color:var(--muted);font-size:12px">' +
          escapeHtml(row.reason) +
          '</td>' +
          '</tr>'
        );
      })
      .join('');
    return (
      '<div class="panel"><div class="table-wrap"><table aria-label="Above-floor records the watchlist rule leaves out">' +
      '<thead><tr><th>#</th><th>Protocol</th><th>TVL</th><th>7d</th><th>Why it is set aside</th></tr></thead>' +
      '<tbody>' +
      body +
      '</tbody></table></div>' +
      '<div class="caption">These records have no token but sit above the floor and outside the watchlist: mostly wrapped, staked or bridged products whose value belongs to a token that already trades. They are shown for completeness, never ranked. A blank token field is not proof that no token exists; it is the snapshot saying it records none.</div>' +
      '</div>'
    );
  }

  /* ---- chips and controls ---------------------------------------------------------------- */
  function renderFilterChips() {
    var host = document.getElementById('chips');
    var chips = [];
    function chip(text, key) {
      return (
        '<span class="chip">' +
        escapeHtml(text) +
        ' <button type="button" data-clear="' +
        key +
        '" aria-label="Clear ' +
        escapeHtml(text) +
        '">×</button></span>'
      );
    }
    if (ui.q) chips.push(chip('Search: ' + ui.q, 'q'));
    if (ui.category !== 'all') chips.push(chip('Category: ' + ui.category, 'category'));
    if (ui.chain !== 'all') chips.push(chip('Chain: ' + ui.chain, 'chain'));
    if (ui.view === 'radar' && ui.tier !== 'all') chips.push(chip('Tier: ' + ui.tier, 'tier'));
    if (ui.sort !== 'rank')
      chips.push('<span class="chip neutral">Sort: ' + escapeHtml(labelForSort(ui.sort)) + '</span>');
    if (chips.length > 0)
      chips.push('<button type="button" class="chip neutral" data-clear="all">Clear all</button>');
    host.innerHTML = chips.join('');
  }
  function clearFilters() {
    ui.q = '';
    ui.category = 'all';
    ui.chain = 'all';
    ui.tier = 'all';
    ui.sort = 'rank';
    writeStateToHash();
    syncControls();
    renderBoard();
    renderFilterChips();
  }
  function syncControls() {
    var search = document.getElementById('q');
    if (search && document.activeElement !== search) search.value = ui.q;
    var category = document.getElementById('cat');
    if (category) category.value = ui.category;
    var chain = document.getElementById('chain');
    if (chain) chain.value = ui.chain;
    var sort = document.getElementById('sort');
    if (sort) sort.value = ui.sort;
    var tierField = document.getElementById('tierField');
    if (tierField) tierField.style.display = ui.view === 'radar' ? '' : 'none';
    document.querySelectorAll('#view button[data-view]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-view') === ui.view));
    });
    document.querySelectorAll('#tier button[data-tier]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-tier') === ui.tier));
    });
    var count = document.getElementById('count');
    if (count) {
      var noun = ui.view === 'radar' ? 'rows' : ui.view === 'live' ? 'tokens' : 'records';
      count.textContent = visibleRows().length + ' of ' + rowsForView().length + ' ' + noun;
    }
  }

  /* ---- detail drawer --------------------------------------------------------------------- */
  function renderDetail(row) {
    var scored = scoreRow(row);
    var capital = capitalForTvl(row.tvl_usd);
    var hold = holdFor(row.age_days);
    var targetGrowth = clampNumber(
      scored.growthPct + 20,
      CONSTANTS.growth_floor,
      CONSTANTS.growth_cap
    );
    if (targetGrowth === scored.growthPct)
      targetGrowth = clampNumber(scored.growthPct - 20, CONSTANTS.growth_floor, CONSTANTS.growth_cap);
    var altGrowth = impliedAt(scored.tvl, scored.cat, targetGrowth, scored.maturity, scored.breadth);
    var altBreadth = impliedAt(
      scored.tvl,
      scored.cat,
      scored.growthPct,
      scored.maturity,
      1 +
        CONSTANTS.breadth_step *
          Math.min(Math.max((row.chains || []).length, 0), CONSTANTS.breadth_cap)
    );
    var altMaturity = impliedAt(
      scored.tvl,
      scored.cat,
      scored.growthPct,
      CONSTANTS.maturity_floor +
        (Math.min(scored.age + 365, CONSTANTS.maturity_days) / CONSTANTS.maturity_days) *
          CONSTANTS.maturity_range,
      scored.breadth
    );
    var altCat = impliedAt(scored.tvl, scored.cat + 0.05, scored.growthPct, scored.maturity, scored.breadth);
    var equation = [
      ['TVL', formatUsd(scored.tvl), 'the snapshot figure'],
      [
        '× category (' + escapeHtml(row.category || 'Uncategorised') + ')',
        scored.cat.toFixed(2),
        'hand-set multiple for the category'
      ],
      [
        '× growth (' + formatPct(scored.growthPct) + ' 7d)',
        scored.growth.toFixed(3),
        'clamped to ' + CONSTANTS.growth_floor + '%..+' + CONSTANTS.growth_cap + '%'
      ],
      [
        '× maturity (' + formatAge(scored.age) + ')',
        scored.maturity.toFixed(3),
        row.age_source === 'peer-median'
          ? 'age imputed from the peer median'
          : 'listed ' + escapeHtml(row.listed_at || '')
      ],
      [
        '× breadth (' +
          (row.chains || []).length +
          ' chain' +
          ((row.chains || []).length === 1 ? '' : 's') +
          ')',
        scored.breadth.toFixed(3),
        'up to +' + (CONSTANTS.breadth_step * CONSTANTS.breadth_cap * 100).toFixed(0) + '%'
      ],
      ['= implied value', formatUsd(scored.value), 'relative score, not a forecast']
    ]
      .map(function (line, index) {
        return (
          '<div class="row' +
          (index === 5 ? ' total' : '') +
          '"><span>' +
          line[0] +
          '</span><b title="' +
          escapeHtml(line[2]) +
          '">' +
          line[1] +
          '</b></div>'
        );
      })
      .join('');
    var moves = [
      ['TVL +10%', formatUsd(scored.value * 0.1)],
      ['7d growth to ' + formatPct(targetGrowth), formatSignedUsd(altGrowth - scored.value)],
      ['One more chain', formatSignedUsd(altBreadth - scored.value)],
      ['Age +1 year', formatSignedUsd(altMaturity - scored.value)],
      ['Category multiple +0.05', formatSignedUsd(altCat - scored.value)]
    ]
      .map(function (line) {
        return '<div class="row"><span>' + escapeHtml(line[0]) + '</span><b>' + line[1] + '</b></div>';
      })
      .join('');
    var steps = (row.farm_steps || [])
      .map(function (step, index) {
        var match = step.match(/^(.*?) Cost: (.*?)\. Time: (.*?)\.$/);
        var text = match ? match[1] : step;
        var meta = match
          ? '<div class="meta"><span>Cost: ' +
            escapeHtml(match[2]) +
            '</span><span>Time: ' +
            escapeHtml(match[3]) +
            '</span></div>'
          : '';
        return (
          '<li class="step"><span class="n">' +
          (index + 1) +
          '</span><div class="text"><b>' +
          escapeHtml(text) +
          '</b>' +
          meta +
          '</div></li>'
        );
      })
      .join('');
    var productNote =
      row.structure === 'product-like'
        ? '<div class="risk"><b>Product-like category.</b> The snapshot records no token here, but ' +
          escapeHtml(row.name) +
          ' sits in a category that is often a wrapped, staked or bridged product of a token that already trades. It carries a lower category multiple and ranks below direct protocols. Treat the plan as a way to use the product, not as evidence of a token.</div>'
        : '';
    return (
      '<div class="drawer-inner">' +
      '<div class="drawer-head"><div><div class="rankline">#' +
      row.rank +
      ' of ' +
      radar.board_size +
      ' · ' +
      escapeHtml(row.tier) +
      ' · ' +
      escapeHtml(row.structure) +
      '</div><h2>' +
      escapeHtml(row.name) +
      '</h2><div class="sub">' +
      escapeHtml(row.category || 'Uncategorised') +
      ' · ' +
      escapeHtml((row.chains || []).join(' · ') || 'chain unknown') +
      '</div></div><button type="button" class="close" data-close>Close</button></div>' +
      '<div class="big-value"><div class="label">Implied launch value</div><div class="amount">' +
      formatUsd(scored.value) +
      '</div><div class="note">' +
      ((scored.value / scored.tvl) * 100).toFixed(1) +
      '% of TVL · model ' +
      escapeHtml(radar.model_version) +
      '</div></div>' +
      '<section class="section"><h3>The equation</h3><div class="equation">' +
      equation +
      '</div></section>' +
      '<section class="section"><h3>What moves it</h3><p>Each line is a one-step sensitivity on the same formula, so a reader can see which input matters most for this protocol.</p><div class="equation">' +
      moves +
      '</div></section>' +
      '<section class="section"><h3>Farm plan</h3><p><b>Budget ' +
      formatUsd(capital) +
      '</b> · hold at least <b>' +
      hold +
      ' days</b> · ' +
      (row.farm_steps || []).length +
      ' steps. Capital is a suggested clip, not a minimum; never bridge more than you can leave for the full hold.</p><ol class="steps">' +
      steps +
      '</ol></section>' +
      productNote +
      '<div class="risk"><b>Read this first.</b> The snapshot records no token; that is not a claim that none exists. A farm plan is not an endorsement: check the contract address on the protocol\'s own site, keep the position small, and never pay anyone to claim a token. Tax and legal treatment depends on where you live.</div>' +
      '<section class="section"><h3>Snapshot fields</h3><div class="equation">' +
      '<div class="row"><span>slug</span><b>' +
      escapeHtml(row.slug) +
      '</b></div>' +
      '<div class="row"><span>TVL</span><b>' +
      formatUsd(row.tvl_usd) +
      '</b></div>' +
      '<div class="row"><span>7d change</span><b>' +
      (typeof row.change_7d === 'number' ? formatPct(row.change_7d) : 'null') +
      '</b></div>' +
      '<div class="row"><span>listed at</span><b>' +
      escapeHtml(row.listed_at || 'null') +
      '</b></div>' +
      '<div class="row"><span>chains</span><b>' +
      escapeHtml((row.chains || []).join(', ') || 'none recorded') +
      '</b></div>' +
      '<div class="row"><span>token fields</span><b>mcap, gecko id and symbol all null</b></div>' +
      '</div></section>' +
      '</div>'
    );
  }
  function openDrawer(slug, sync) {
    var row = radar.rows.filter(function (candidate) {
      return candidate.slug === slug;
    })[0];
    if (!row) return;
    ui.p = slug;
    if (sync !== false) writeStateToHash();
    var dialog = document.getElementById('detail');
    dialog.innerHTML = renderDetail(row);
    if (!dialog.open) dialog.showModal();
    document.body.classList.add('drawer-open');
    document.querySelectorAll('#table tr[data-slug]').forEach(function (tr) {
      tr.setAttribute('data-selected', String(tr.getAttribute('data-slug') === slug));
    });
  }
  function closeDrawer(sync) {
    ui.p = '';
    var dialog = document.getElementById('detail');
    if (dialog && dialog.open) dialog.close();
    document.body.classList.remove('drawer-open');
    document.querySelectorAll('#table tr[data-slug]').forEach(function (tr) {
      tr.setAttribute('data-selected', 'false');
    });
    if (sync !== false) writeStateToHash();
  }

  /* ---- bind ------------------------------------------------------------------------------ */
  function bindEvents() {
    var search = document.getElementById('q');
    search.addEventListener('input', function (event) {
      ui.q = event.target.value;
      writeStateToHash();
      renderBoard();
      renderFilterChips();
      syncControls();
    });
    document.getElementById('cat').addEventListener('change', function (event) {
      ui.category = event.target.value;
      writeStateToHash();
      renderBoard();
      renderFilterChips();
      syncControls();
    });
    document.getElementById('chain').addEventListener('change', function (event) {
      ui.chain = event.target.value;
      writeStateToHash();
      renderBoard();
      renderFilterChips();
      syncControls();
    });
    document.getElementById('sort').addEventListener('change', function (event) {
      ui.sort = event.target.value;
      writeStateToHash();
      renderBoard();
      renderFilterChips();
      syncControls();
    });
    document.getElementById('view').addEventListener('click', function (event) {
      var button = event.target.closest('button[data-view]');
      if (!button) return;
      ui.view = button.getAttribute('data-view');
      if (ui.view !== 'radar') ui.tier = 'all';
      writeStateToHash();
      renderBoard();
      renderFilterChips();
      syncControls();
    });
    document.getElementById('tier').addEventListener('click', function (event) {
      var button = event.target.closest('button[data-tier]');
      if (!button) return;
      ui.tier = button.getAttribute('data-tier');
      writeStateToHash();
      renderBoard();
      renderFilterChips();
      syncControls();
    });
    document.getElementById('chips').addEventListener('click', function (event) {
      var button = event.target.closest('[data-clear]');
      if (!button) return;
      var key = button.getAttribute('data-clear');
      if (key === 'all') {
        clearFilters();
        return;
      }
      ui[key] = DEFAULT_STATE[key];
      writeStateToHash();
      syncControls();
      renderBoard();
      renderFilterChips();
    });
    document.getElementById('table').addEventListener('click', function (event) {
      var sort = event.target.closest('[data-sort]');
      if (sort) {
        ui.sort = sort.getAttribute('data-sort');
        writeStateToHash();
        renderBoard();
        renderFilterChips();
        syncControls();
        return;
      }
      var row = event.target.closest('tr[data-slug]');
      if (row) openDrawer(row.getAttribute('data-slug'));
    });
    document.getElementById('table').addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      var row = event.target.closest('tr[data-slug]');
      if (!row) return;
      event.preventDefault();
      openDrawer(row.getAttribute('data-slug'));
    });
    var dialog = document.getElementById('detail');
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog || event.target.closest('[data-close]')) closeDrawer();
    });
    dialog.addEventListener('close', function () {
      ui.p = '';
      writeStateToHash();
      document.body.classList.remove('drawer-open');
      document.querySelectorAll('#table tr[data-slug]').forEach(function (tr) {
        tr.setAttribute('data-selected', 'false');
      });
    });
    window.addEventListener('hashchange', function () {
      readStateFromHash();
      syncControls();
      renderBoard();
      renderFilterChips();
      if (ui.p) openDrawer(ui.p, false);
      else {
        var open = document.getElementById('detail');
        if (open && open.open) open.close();
      }
    });
  }

  /* ---- start ----------------------------------------------------------------------------- */
  readStateFromHash();
  boardEl.innerHTML = renderShell();
  bindEvents();
  renderBoard();
  renderFilterChips();
  syncControls();
  if (ui.p) openDrawer(ui.p, false);
  boardEl.removeAttribute('aria-busy');
  window.__RADAR_READY__ = true;
})();
