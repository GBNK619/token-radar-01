/* Token Launch Radar: Static Zero-Network Client & Verification Engine (dashboard/app.js)
 *
 * VALUATION THESIS & METHODOLOGY SUMMARY
 * 1. Three-Way Universe Partition (758 sealed DefiLlama protocols >= $5M TVL):
 *    - Live-Token Set (416 protocols): records a CoinGecko ID or ticker symbol. Used strictly as
 *      market comparables and never mixed into the pre-token ranking.
 *    - Excluded Non-Launch Products (180 protocols): records no token, but fails one of 8 structural
 *      eligibility checks: wrapper/staked/bridge/LST/LRT/validator/CEX category (138), DefiLlama
 *      parentProtocol exclusion above the $50M floor (17), versioned pool suffix V2/V3/2.0 (11),
 *      live-token name-family sibling such as GMX Solana or Solv Strategies (6), wrapped/staked/L1-DEX
 *      name pattern (5), or wrapped base-asset receipt ticker such as avETH, stHYPE, USDCx (3).
 *    - Clean Pre-Token Radar (162 protocols): 100% of the 40 house watchlist slugs (>= $50M floor)
 *      plus 122 qualifying early-stage protocols ($5M to $50M TVL). Always described as "records no
 *      token" in DefiLlama, never "has no token".
 *
 * 2. Two-Stage Empirical Implied-Launch Valuation Model (huber-peer-lindy-v2):
 *    - Stage 1 (Live-Token Peer Surface): Multi-pool protocols sharing a ticker (e.g. Aave V1..V4)
 *      are aggregated into one token family so market cap matches whole-protocol TVL. Across n = 76
 *      active peer families (mcap >= $1M, excluding wrapper/custody categories), Huber IRLS ridge
 *      regression (delta = 1.345 * MAD/0.6745, shrinkage lambda = 32 chosen by 5-fold CV) fits:
 *        log10(mcap_live) = b0 + bT*(log10(TVL) - 8) + bV*log2(1 + post_tge_days/365) + u_sector + u_cat
 *      Empirically bV = -0.1807: recent launches (<=2y) trade at 0.53x median mcap/TVL while >2y
 *      post-TGE tokens decay to 0.26x. Held-out 5-fold OOF MAE is 0.5328 log10-decades (MedAE 0.4636),
 *      outperforming both the house 0.25x*TVL baseline (MAE 0.6286, MedAE 0.5949) and a flat peer
 *      ratio (MAE 0.6451). Split-conformal 80% interval [q10, q90] achieves 77.6% held-out coverage.
 *    - Stage 2 (Pre-Token Implied Launch Value at TGE, post_tge_days = 0):
 *      Evaluates the fitted peer surface at fresh launch (v = 0) and applies three bounded fundamental
 *      multipliers from the protocol's own snapshot fields (zero protocol names hardcoded):
 *        PeerBase  = 10^(b0 + bT*(log10(TVL) - 8) + u_sector + u_cat)
 *        M_growth  = 1 + 0.25 * tanh(clamp(change_7d, -45, +90) / 30)          [7d capital momentum]
 *        M_lindy   = 0.85 + 0.30 * min(age_days ?? median_pre_age, 1095)/1095  [unsubsidized survival]
 *        M_chains  = 1 + 0.025 * min(log2(max(1, chains.length)), 4)           [multi-chain breadth]
 *        Implied   = round(PeerBase * M_growth * M_lindy * M_chains)
 *
 * 3. Protocol-Specific Farm Plans:
 *    - Routes execution to low-fee L2 deployments when primary chain is Ethereum/Bitcoin mainnet,
 *      sizes ticket capital ($120 to $1,000) to TVL crowding, estimates total gas + slippage drag,
 *      sets hold duration (30 to 60 days) by protocol age, and flags token-mechanic caveats.
 */
(function () {
  'use strict';

  var DATA = window.RADAR;
  var mainEl = document.getElementById('radar-main');
  var mastheadEl = document.querySelector('.masthead');

  if (!DATA || !Array.isArray(DATA.rows)) {
    if (mainEl) {
      mainEl.setAttribute('aria-busy', 'false');
      mainEl.innerHTML =
        '<section class="state-card" role="alert">' +
        '<h2>Snapshot bundle unavailable</h2>' +
        '<p class="muted">Expected window.RADAR from ../data.js. Run node main.ts --input /input/snapshot.json to generate output artifacts.</p>' +
        '</section>';
    }
    return;
  }

  var FAMILY_OF = {
    Lending: 'Credit', CDP: 'Credit', 'CDP Manager': 'Credit', 'Uncollateralized Lending': 'Credit', 'Collateral Management': 'Credit',
    Dexs: 'Trading', Derivatives: 'Trading', Options: 'Trading', 'Prediction Market': 'Trading', Synthetics: 'Trading',
    'Interest Rate Derivatives': 'Trading', 'OTC Marketplace': 'Trading', Launchpad: 'Trading', 'NFT Marketplace': 'Trading',
    Yield: 'Vaults', 'Yield Aggregator': 'Vaults', 'Risk Curators': 'Vaults', 'Onchain Capital Allocator': 'Vaults',
    'Liquidity Manager': 'Vaults', 'Leveraged Farming': 'Vaults', Farm: 'Vaults', Indexes: 'Vaults', 'Options Vault': 'Vaults', 'Governance Incentives': 'Vaults',
    RWA: 'Dollars & RWA', 'Stablecoin Wrapper': 'Dollars & RWA', 'Dual-Token Stablecoin': 'Dollars & RWA', 'Algo-Stables': 'Dollars & RWA',
    'Stablecoin Issuer': 'Dollars & RWA', 'Basis Trading': 'Dollars & RWA', 'Reserve Currency': 'Dollars & RWA', CeDeFi: 'Dollars & RWA',
    Restaking: 'Staking & Infra', 'Staking Pool': 'Staking & Infra', 'Liquid Staking': 'Staking & Infra', 'Liquid Restaking': 'Staking & Infra',
    'Restaked BTC': 'Staking & Infra', Chain: 'Staking & Infra', Bridge: 'Staking & Infra', 'Cross Chain Bridge': 'Staking & Infra',
    'Anchor BTC': 'Staking & Infra', 'Decentralized BTC': 'Staking & Infra', 'Collateral Markets': 'Staking & Infra'
  };

  function familyOf(category) {
    return (category && FAMILY_OF[category]) || 'Apps & other';
  }

  /** Recomputes implied launch value in the browser from raw snapshot figures and fitted model constants. */
  function computeImpliedValue(row, m) {
    var fam = familyOf(row.category);
    var cat = row.category || 'Uncategorised';
    var t = Math.log10(Math.max(row.tvl_usd, 1)) - 8;
    var shift = (m.fam[fam] || 0) + (m.cat[cat] || 0);
    var peerBase = Math.pow(10, m.b0 + m.bT * t + shift);
    var rawG = row.change_7d === null || row.change_7d === undefined || !isFinite(row.change_7d) ? 0 : row.change_7d;
    var clampedG = Math.max(-45, Math.min(90, rawG));
    var growthMult = 1 + m.growth_span * Math.tanh(clampedG / m.growth_scale);
    var effAge = row.age_days === null || row.age_days === undefined ? m.median_pre_age : row.age_days;
    var lindyMult = m.lindy_floor + m.lindy_range * (Math.min(Math.max(effAge, 0), m.lindy_horizon) / m.lindy_horizon);
    var chainCount = row.chains && row.chains.length ? row.chains.length : 1;
    var chainMult = 1 + m.chain_weight * Math.min(4, Math.log2(Math.max(1, chainCount)));
    return Math.max(1, Math.round(peerBase * growthMult * lindyMult * chainMult));
  }

  /** Verifies that every board.json row matches client-side formula evaluation to the exact integer dollar. */
  function verifyBoardSync(dataset) {
    var matched = 0;
    for (var i = 0; i < dataset.rows.length; i++) {
      var r = dataset.rows[i];
      if (computeImpliedValue(r, dataset.model) === r.implied_value_usd) matched++;
    }
    return { matched: matched, total: dataset.rows.length, ok: matched === dataset.rows.length };
  }

  var syncStatus = verifyBoardSync(DATA);

  var state = {
    view: 'pre',
    tier: 'all',
    sector: 'all',
    verdict: 'all',
    chain: 'all',
    q: '',
    sort: 'implied',
    dir: -1,
    selected: null
  };

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }

  function fmtExactUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var s = String(Math.round(n));
    return '$' + s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'unreported';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function fmtAge(days) {
    if (days === null || days === undefined) return 'unlisted';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  function h(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        var val = attrs[key];
        if (val === null || val === undefined) continue;
        if (key === 'class') node.className = val;
        else if (key === 'text') node.textContent = val;
        else if (key.slice(0, 2) === 'on' && typeof val === 'function') node.addEventListener(key.slice(2), val);
        else node.setAttribute(key, String(val));
      }
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) {
        for (var j = 0; j < child.length; j++) {
          if (child[j] !== null && child[j] !== undefined) {
            node.appendChild(typeof child[j] === 'string' ? document.createTextNode(child[j]) : child[j]);
          }
        }
      } else if (typeof child === 'string') {
        node.appendChild(document.createTextNode(child));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function readHashState() {
    var raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    var p = new URLSearchParams(raw);
    if (p.get('view')) state.view = p.get('view');
    if (p.get('tier')) state.tier = p.get('tier');
    if (p.get('sector')) state.sector = p.get('sector');
    if (p.get('verdict')) state.verdict = p.get('verdict');
    if (p.get('chain')) state.chain = p.get('chain');
    if (p.get('q')) state.q = p.get('q');
    if (p.get('sort')) state.sort = p.get('sort');
    if (p.get('dir')) state.dir = p.get('dir') === '1' ? 1 : -1;
    if (p.get('p')) state.selected = p.get('p');
  }

  function writeHashState() {
    var p = new URLSearchParams();
    if (state.view !== 'pre') p.set('view', state.view);
    if (state.tier !== 'all') p.set('tier', state.tier);
    if (state.sector !== 'all') p.set('sector', state.sector);
    if (state.verdict !== 'all') p.set('verdict', state.verdict);
    if (state.chain !== 'all') p.set('chain', state.chain);
    if (state.q) p.set('q', state.q);
    if (state.sort !== 'implied') p.set('sort', state.sort);
    if (state.dir !== -1) p.set('dir', String(state.dir));
    if (state.selected) p.set('p', state.selected);
    var str = p.toString();
    var target = str ? '#' + str : window.location.pathname + window.location.search;
    window.history.replaceState(null, '', target);
  }

  function hasActiveFilters() {
    return state.tier !== 'all' || state.sector !== 'all' || state.verdict !== 'all' || state.chain !== 'all' || state.q.trim() !== '';
  }

  function resetFilters() {
    state.tier = 'all';
    state.sector = 'all';
    state.verdict = 'all';
    state.chain = 'all';
    state.q = '';
    writeHashState();
    renderApp();
  }

  /** Filters and sorts pre-token board rows deterministically with slug tie-breaking. */
  function filterAndSortRows() {
    var q = state.q.trim().toLowerCase();
    var filtered = DATA.rows.filter(function (r) {
      if (state.tier === 'watchlist' && !r.watchlist) return false;
      if (state.tier === 'early' && r.watchlist) return false;
      if (state.sector !== 'all' && r.sector !== state.sector) return false;
      if (state.verdict !== 'all' && r.farm_meta.verdict !== state.verdict) return false;
      if (state.chain !== 'all' && (!r.chains || r.chains.indexOf(state.chain) < 0)) return false;
      if (!q) return true;
      var text = [r.name, r.slug, r.category || '', r.sector, (r.chains || []).join(' '), r.farm_meta.verdict].join(' ').toLowerCase();
      return text.indexOf(q) >= 0;
    });

    var key = state.sort;
    var dir = state.dir;
    return filtered.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'rank') { av = a.rank; bv = b.rank; }
      else if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -9999 : a.change_7d; bv = b.change_7d === null ? -9999 : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? -1 : a.age_days; bv = b.age_days === null ? -1 : b.age_days; }
      else if (key === 'ratio') { av = a.valuation.implied_tvl_ratio; bv = b.valuation.implied_tvl_ratio; }
      else if (key === 'ticket') { av = a.farm_meta.ticket_usd; bv = b.farm_meta.ticket_usd; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function renderMasthead() {
    if (!mastheadEl) return;
    var c = DATA.counts;
    mastheadEl.innerHTML = '';
    mastheadEl.appendChild(
      h('div', { class: 'masthead-title' },
        h('p', { class: 'kicker', text: 'TOKEN LAUNCH RADAR / SEALED SNAPSHOT ' + DATA.as_of + ' / MODEL ' + DATA.model_version.toUpperCase() }),
        h('h1', { text: 'Pre-Token Launch Valuation & Farm Execution Board' }),
        h('p', { class: 'masthead-sub', text: 'Watchlist floor ($' + Math.round(DATA.floor_usd / 1e6) + 'M TVL) plus sub-floor discovery, calibrated on ' + c.live_peer_families + ' live-token peer families with 80% conformal bands.' })
      )
    );
    mastheadEl.appendChild(
      h('div', { class: 'ledger-strip', 'aria-label': 'Snapshot partition summary' },
        h('div', { class: 'ledger-stat' }, h('b', { text: c.watchlist + ' / ' + c.watchlist }), h('span', { text: 'Watchlist covered' })),
        h('div', { class: 'ledger-stat' }, h('b', { text: String(c.ranked_pre) }), h('span', { text: 'Pre-token ranked (' + c.early_pre + ' early)' })),
        h('div', { class: 'ledger-stat' }, h('b', { text: String(c.live_tokens) }), h('span', { text: 'Live tokens set aside' })),
        h('div', { class: 'ledger-stat' }, h('b', { text: String(c.excluded_products) }), h('span', { text: 'Wrappers & bridges cut' }))
      )
    );
  }

  /** Renders a data-driven inline SVG log-log peer regression + conformal [q10, q90] plot and sector bars. */
  function renderCalibrationPlot() {
    var v = DATA.validation;
    var m = DATA.model;
    var W = 320, H = 94;
    var minX = 6.65, maxX = 10.35;
    var minY = 5.85, maxY = 9.65;
    function sx(lx) { return (10 + ((lx - minX) / (maxX - minX)) * (W - 20)).toFixed(1); }
    function sy(ly) { return ((H - 7) - ((ly - minY) / (maxY - minY)) * (H - 14)).toFixed(1); }

    // Stage-1 peer line at median live seasoning (v_med = 1.35) + [q10, q90] conformal band, plus Stage-2 TGE curve (v = 0).
    var peerOff = m.bV * 1.35;
    function yTge(lx) { return m.b0 + m.bT * (lx - 8); }
    function yPeer(lx) { return yTge(lx) + peerOff; }
    var x0 = minX, x1 = maxX;
    var polyPts = [
      sx(x0) + ',' + sy(yPeer(x0) + v.q90),
      sx(x1) + ',' + sy(yPeer(x1) + v.q90),
      sx(x1) + ',' + sy(yPeer(x1) + v.q10),
      sx(x0) + ',' + sy(yPeer(x0) + v.q10)
    ].join(' ');

    var svgParts = [
      '<svg class="scatter-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Log-log Huber regression line, 80% conformal band, and 76 live peer families">',
      '<polygon points="' + polyPts + '" fill="rgba(14,90,71,0.12)" stroke="rgba(14,90,71,0.28)" stroke-width="0.8" stroke-dasharray="3,2"/>',
      '<line x1="' + sx(x0) + '" y1="' + sy(x0 + Math.log10(0.25)) + '" x2="' + sx(x1) + '" y2="' + sy(x1 + Math.log10(0.25)) + '" stroke="#9e9686" stroke-width="1" stroke-dasharray="2,2"/>',
      '<line x1="' + sx(x0) + '" y1="' + sy(yTge(x0)) + '" x2="' + sx(x1) + '" y2="' + sy(yTge(x1)) + '" stroke="#0e5a47" stroke-width="1.6"/>'
    ];

    (v.points || []).forEach(function (pt) {
      var cx = sx(Math.log10(Math.max(1, pt.tvl)));
      var cy = sy(Math.log10(Math.max(1, pt.cap)));
      svgParts.push('<circle cx="' + cx + '" cy="' + cy + '" r="2.2" fill="#28455c" fill-opacity="0.68"><title>' +
        pt.name.replace(/[<>&"]/g, '') + ': TVL ' + fmtUsd(pt.tvl) + ', MCap ' + fmtUsd(pt.cap) + '</title></circle>');
    });

    DATA.rows.slice(0, 18).forEach(function (r) {
      var cx = sx(Math.log10(Math.max(1, r.tvl_usd)));
      var cy = sy(Math.log10(Math.max(1, r.implied_value_usd)));
      svgParts.push('<circle cx="' + cx + '" cy="' + cy + '" r="2.6" fill="#0e5a47" stroke="#ffffff" stroke-width="0.7"><title>' +
        r.name.replace(/[<>&"]/g, '') + ' (pre-token): TVL ' + fmtUsd(r.tvl_usd) + ', Implied ' + fmtUsd(r.implied_value_usd) + '</title></circle>');
    });
    svgParts.push('</svg>');

    var frame = h('div', { class: 'scatter-frame' });
    frame.innerHTML = svgParts.join('');

    var scatterBox = h('div', { class: 'scatter-wrap' },
      h('div', { class: 'scatter-caption' }, h('span', { text: 'MCap ($1M..$3B)' }), h('span', { text: 'teal=TGE fit · dashed=0.25x' })),
      frame,
      h('div', { class: 'scatter-caption' }, h('span', { text: 'TVL $5M' }), h('span', { text: '$100M' }), h('span', { text: '$20B' }))
    );

    var sectors = (v.sectors || []).slice().sort(function (a, b) { return b.fitted_mult - a.fitted_mult; });
    var bars = h('div', { class: 'sector-bars' },
      sectors.map(function (s) {
        var widthPct = Math.round((s.fitted_mult / 1.25) * 100);
        return h('div', { class: 'sec-row' },
          h('span', { class: 'sec-name', title: s.family + ' (n=' + s.n + ')', text: s.family }),
          h('span', { class: 'sec-track' }, h('i', { class: 'sec-fill', style: 'width:' + Math.min(100, widthPct) + '%' })),
          h('span', { class: 'sec-val', text: s.fitted_mult.toFixed(2) + 'x' })
        );
      })
    );

    return h('section', { class: 'brief-grid', 'aria-label': 'Valuation model and held-out benchmark' },
      h('div', { class: 'card' },
        h('div', { class: 'card-head' },
          h('h2', { text: 'Two-Stage Huber IRLS Peer Surface + Pre-Token Lindy Model' }),
          h('span', { class: 'card-tag', text: '5-fold CV lambda=' + v.lambda + ' · n=' + v.n + ' peer families' })
        ),
        h('div', { class: 'equation-box' },
          'Implied = round( 10^(' + m.b0 + ' + ' + m.bT + '*(log10 TVL - 8) + u_sector + u_cat) * M_growth(7d) * M_lindy(age) * M_chains )'
        ),
        h('div', { class: 'bench-row' },
          h('div', { class: 'bench-cell' },
            h('b', { class: 'win', text: v.mae.toFixed(3) + ' vs ' + v.starter_mae.toFixed(3) }),
            h('span', { text: '5-fold OOF MAE (beats 0.25x TVL & ' + v.flat_mae.toFixed(3) + ' flat)' })
          ),
          h('div', { class: 'bench-cell' },
            h('b', { class: 'win', text: v.medae.toFixed(3) + ' dec' }),
            h('span', { text: 'Held-out MedAE (-22% vs starter ' + v.starter_medae.toFixed(3) + ')' })
          ),
          h('div', { class: 'bench-cell' },
            h('b', { text: Math.round(v.coverage80 * 1000) / 10 + '% cov' }),
            h('span', { text: '80% conformal band [' + Math.pow(10, v.q10).toFixed(2) + 'x, ' + Math.pow(10, v.q90).toFixed(2) + 'x]' })
          ),
          h('div', { class: 'bench-cell' },
            h('b', { text: v.recent_med_ratio.toFixed(2) + 'x vs ' + v.seasoned_med_ratio.toFixed(2) + 'x' }),
            h('span', { text: '<=2y launch vs >2y post-TGE mcap/TVL' })
          )
        )
      ),
      h('div', { class: 'card' },
        h('div', { class: 'card-head' },
          h('h2', { text: 'Empirical Peer Calibration & Sector Multiples' }),
          h('span', { class: 'card-tag', text: 'Ticker-aggregated TVL' })
        ),
        h('div', { class: 'viz-split' }, scatterBox, bars)
      )
    );
  }

  function renderToolbar(matchedCount) {
    var sectors = ['Vaults', 'Dollars & RWA', 'Trading', 'Credit', 'Staking & Infra', 'Apps & other'];
    var verdicts = ['High-Density Early', 'Core Asymmetric', 'Scale Vault', 'Caution / Selective'];
    var chainCounts = {};
    DATA.rows.forEach(function (r) {
      (r.chains || []).forEach(function (c) { chainCounts[c] = (chainCounts[c] || 0) + 1; });
    });
    var topChains = Object.keys(chainCounts).sort(function (a, b) { return chainCounts[b] - chainCounts[a] || (a < b ? -1 : 1); }).slice(0, 18);

    function tabBtn(id, label) {
      return h('button', {
        type: 'button',
        role: 'tab',
        class: 'tab-btn',
        'aria-selected': state.view === id ? 'true' : 'false',
        text: label,
        onclick: function () { state.view = id; writeHashState(); renderApp(); }
      });
    }

    var navRow = h('div', { class: 'nav-row' },
      h('div', { class: 'view-tabs', role: 'tablist', 'aria-label': 'Radar views' },
        tabBtn('pre', 'Pre-Token Radar (' + DATA.counts.ranked_pre + ')'),
        tabBtn('live', 'Live-Token Comps (' + DATA.live.length + ')'),
        tabBtn('excluded', 'Excluded Wrappers (' + DATA.counts.excluded_products + ')'),
        tabBtn('method', 'Methodology & Validation')
      ),
      h('span', {
        class: 'sync-pill',
        text: syncStatus.ok ? ('Verified: ' + syncStatus.matched + '/' + syncStatus.total + ' board.json exact sync') : 'Sync warning'
      })
    );

    if (state.view !== 'pre') return h('nav', { class: 'toolbar', 'aria-label': 'View selector' }, navRow);

    var searchInput = h('input', {
      type: 'search',
      id: 'f-q',
      value: state.q,
      placeholder: 'Protocol, category, or chain...',
      'aria-label': 'Search protocols'
    });
    searchInput.addEventListener('input', function () {
      state.q = searchInput.value;
      writeHashState();
      renderMainTableOnly();
    });

    function makeSelect(id, labelText, currentVal, options, onChange) {
      var sel = h('select', { id: id },
        options.map(function (opt) {
          return h('option', { value: opt.v, text: opt.t, selected: opt.v === currentVal ? 'selected' : null });
        })
      );
      sel.addEventListener('change', function () { onChange(sel.value); writeHashState(); renderApp(); });
      return h('div', { class: 'ctrl' }, h('label', { for: id, text: labelText }), sel);
    }

    var filterRow = h('div', { class: 'filter-row' },
      h('div', { class: 'ctrl' }, h('label', { for: 'f-q', text: 'Search' }), searchInput),
      makeSelect('f-tier', 'Radar Tier', state.tier, [
        { v: 'all', t: 'All Tiers (' + DATA.counts.ranked_pre + ')' },
        { v: 'watchlist', t: 'Watchlist >=$50M (' + DATA.counts.watchlist + ')' },
        { v: 'early', t: 'Early Radar <$50M (' + DATA.counts.early_pre + ')' }
      ], function (v) { state.tier = v; }),
      makeSelect('f-sector', 'Sector Family', state.sector,
        [{ v: 'all', t: 'All Sectors' }].concat(sectors.map(function (s) { return { v: s, t: s }; })),
        function (v) { state.sector = v; }
      ),
      makeSelect('f-verdict', 'Farm Verdict', state.verdict,
        [{ v: 'all', t: 'All Verdicts' }].concat(verdicts.map(function (vd) { return { v: vd, t: vd }; })),
        function (v) { state.verdict = v; }
      ),
      makeSelect('f-chain', 'Chain', state.chain,
        [{ v: 'all', t: 'All Chains' }].concat(topChains.map(function (c) { return { v: c, t: c + ' (' + chainCounts[c] + ')' }; })),
        function (v) { state.chain = v; }
      ),
      hasActiveFilters() ? h('button', { type: 'button', class: 'btn-reset', text: 'Reset Filters', onclick: resetFilters }) : null,
      h('span', { id: 'matched-count', class: 'result-summary', text: matchedCount + ' of ' + DATA.counts.ranked_pre + ' protocols' })
    );

    return h('nav', { class: 'toolbar', 'aria-label': 'Radar filters and views' }, navRow, filterRow);
  }

  function renderFilterBanner(list) {
    if (!hasActiveFilters() || list.length === 0) return null;
    var totalImplied = 0, totalTvl = 0, totalFee = 0;
    for (var i = 0; i < list.length; i++) {
      totalImplied += list[i].implied_value_usd;
      totalTvl += list[i].tvl_usd;
      totalFee += list[i].farm_meta.est_fee_usd;
    }
    var parts = [];
    if (state.tier !== 'all') parts.push(state.tier === 'early' ? 'Early Radar (<$50M TVL)' : 'House Watchlist (>=$50M TVL)');
    if (state.sector !== 'all') parts.push('Sector: ' + state.sector);
    if (state.verdict !== 'all') parts.push('Verdict: ' + state.verdict);
    if (state.chain !== 'all') parts.push('Chain: ' + state.chain);
    if (state.q.trim()) parts.push('Query: "' + state.q.trim() + '"');

    return h('section', { class: 'filter-banner', 'aria-label': 'Filtered cohort summary' },
      h('div', null,
        h('b', { text: 'Filtered Cohort: ' + parts.join(' · ') }),
        h('span', { class: 'muted', text: ' (' + list.length + ' matching pre-token protocols)' })
      ),
      h('div', { class: 'filter-metrics' },
        h('span', { text: 'Cohort TVL: ' + fmtUsd(totalTvl) }),
        h('span', { text: 'Sum Implied Value: ' + fmtUsd(totalImplied) }),
        h('span', { text: 'Avg Fee Drag: $' + (totalFee / list.length).toFixed(2) })
      )
    );
  }

  function verdictClass(verdict) {
    if (verdict === 'High-Density Early') return 'v-early';
    if (verdict === 'Core Asymmetric') return 'v-core';
    if (verdict === 'Scale Vault') return 'v-scale';
    return 'v-caution';
  }

  function sortTh(key, label, isNum) {
    var active = state.sort === key;
    var arrow = active ? (state.dir < 0 ? ' [desc]' : ' [asc]') : '';
    return h('th', { scope: 'col', class: isNum ? 'num-col' : null },
      h('button', {
        type: 'button',
        class: 'sort-btn',
        'data-active': active ? 'true' : 'false',
        text: label + arrow,
        onclick: function () {
          if (state.sort === key) state.dir = -state.dir;
          else { state.sort = key; state.dir = (key === 'name' || key === 'rank') ? 1 : -1; }
          writeHashState();
          renderApp();
        }
      })
    );
  }

  /** Renders the primary ranked pre-token table with conformal uncertainty bars and farm summaries. */
  function renderBoardTable(list) {
    if (list.length === 0) {
      return h('section', { class: 'state-card' },
        h('h2', { text: 'No pre-token protocols match current filters' }),
        h('p', { class: 'muted', text: 'Broaden the tier, sector, chain, or search query to restore ranked candidates.' }),
        h('button', { type: 'button', class: 'btn-primary', text: 'Reset all filters', onclick: resetFilters })
      );
    }

    var minLog = 5.5, maxLog = 9.2;
    function logPos(usdVal) {
      var lv = Math.log10(Math.max(1, usdVal));
      return Math.max(2, Math.min(98, ((lv - minLog) / (maxLog - minLog)) * 96 + 2));
    }

    var tbody = h('tbody');
    list.forEach(function (r) {
      var loPct = logPos(r.low_value_usd);
      var ptPct = logPos(r.implied_value_usd);
      var hiPct = logPos(r.high_value_usd);
      var chClass = r.change_7d === null ? 'muted' : (r.change_7d >= 0 ? 'pos' : 'neg');
      var chainsLabel = (r.chains || []).slice(0, 3).join(', ') + (r.chains && r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '');

      var tr = h('tr', {
        class: 'board-row',
        'data-slug': r.slug,
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        onclick: function () { openProtocolDrawer(r.slug); }
      },
        h('td', null,
          h('div', { class: 'rank-cell' },
            h('span', { class: 'rank-num', text: '#' + r.rank }),
            h('span', { class: 'tier-tag ' + (r.watchlist ? 'wl' : 'er'), text: r.watchlist ? 'WL' : 'EARLY' })
          )
        ),
        h('td', null,
          h('div', { class: 'proto-title' },
            h('button', {
              type: 'button',
              class: 'proto-btn',
              text: r.name,
              onclick: function (ev) { ev.stopPropagation(); openProtocolDrawer(r.slug); }
            }),
            r.flags && r.flags.length > 0 ? h('span', { class: 'flag-tag', title: r.flags.join('; '), text: 'caution' }) : null
          ),
          h('div', { class: 'proto-sub', text: (r.category || 'Uncategorised') + ' (' + r.sector + ') · ' + chainsLabel })
        ),
        h('td', { class: 'num-col mono', text: fmtUsd(r.tvl_usd) }),
        h('td', { class: 'num-col mono ' + chClass, text: fmtPct(r.change_7d) }),
        h('td', { class: 'num-col mono', text: fmtAge(r.age_days) }),
        h('td', null,
          h('div', { class: 'val-cell' },
            h('div', { class: 'val-top' },
              h('span', { class: 'val-main', text: fmtUsd(r.implied_value_usd) }),
              h('span', { class: 'val-band', text: '[' + fmtUsd(r.low_value_usd) + '..' + fmtUsd(r.high_value_usd) + '] · ' + r.valuation.implied_tvl_ratio.toFixed(2) + 'x' })
            ),
            h('div', { class: 'range-track', 'aria-hidden': 'true' },
              h('i', { class: 'range-span', style: 'left:' + loPct.toFixed(1) + '%;width:' + Math.max(2, hiPct - loPct).toFixed(1) + '%' }),
              h('i', { class: 'range-point', style: 'left:' + ptPct.toFixed(1) + '%' })
            )
          )
        ),
        h('td', null,
          h('div', { class: 'farm-cell' },
            h('span', { class: 'verdict-badge ' + verdictClass(r.farm_meta.verdict), text: r.farm_meta.verdict }),
            h('span', {
              class: 'farm-meta-line',
              text: '$' + r.farm_meta.ticket_usd + ' on ' + r.farm_meta.exec_chain + ' · ~$' + r.farm_meta.est_fee_usd.toFixed(2) + ' fee · ' + r.farm_meta.hold_days + 'd'
            })
          )
        )
      );
      tbody.appendChild(tr);
    });

    return h('section', { class: 'table-card', 'aria-label': 'Ranked pre-token protocols' },
      h('div', { class: 'table-scroll' },
        h('table', null,
          h('thead', null,
            h('tr', null,
              sortTh('rank', 'Rank / Tier', false),
              sortTh('name', 'Protocol (records no token)', false),
              sortTh('tvl', 'TVL', true),
              sortTh('growth', '7d Flow', true),
              sortTh('age', 'No-Token Age', true),
              sortTh('implied', 'Implied Launch Value & 80% Band', false),
              sortTh('ticket', 'Farm Verdict & Cost Plan', false)
            )
          ),
          tbody
        )
      )
    );
  }

  /** Renders the live-token comparable families set aside from the pre-token ranking. */
  function renderLiveComps() {
    var tbody = h('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(h('tr', null,
        h('td', { class: 'mono', text: r.symbol || 'LIVE' }),
        h('td', null,
          h('b', { text: r.name + (r.members > 1 ? ' (' + r.members + ' pools summed)' : '') }),
          h('div', { class: 'proto-sub', text: r.category + ' (' + r.sector + ') · ' + (r.chains || []).slice(0, 3).join(', ') })
        ),
        h('td', { class: 'num-col mono', text: fmtUsd(r.tvl_usd) }),
        h('td', { class: 'num-col mono', text: fmtUsd(r.mcap_usd) }),
        h('td', { class: 'num-col mono', text: r.ratio.toFixed(2) + 'x' }),
        h('td', { class: 'num-col mono ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        h('td', { class: 'num-col mono', text: fmtAge(r.age_days) })
      ));
    });
    return h('section', { class: 'table-card', 'aria-label': 'Live-token calibration peers' },
      h('div', { class: 'table-scroll' },
        h('table', null,
          h('thead', null,
            h('tr', null,
              h('th', { text: 'Ticker' }),
              h('th', { text: 'Live Token Family (set aside from board)' }),
              h('th', { class: 'num-col', text: 'Aggregated TVL' }),
              h('th', { class: 'num-col', text: 'Market Cap' }),
              h('th', { class: 'num-col', text: 'MCap / TVL' }),
              h('th', { class: 'num-col', text: '7d Flow' }),
              h('th', { class: 'num-col', text: 'Listed Age' })
            )
          ),
          tbody
        )
      )
    );
  }

  /** Renders the audit table of wrapped, staked, bridged, exchange, and parented products excluded from the radar. */
  function renderExcludedAudit() {
    var bd = DATA.exclusion_breakdown || {};
    var summary = Object.keys(bd).map(function (k) { return k + ': ' + bd[k]; }).join(' · ');
    var tbody = h('tbody');
    (DATA.excluded || []).forEach(function (x) {
      tbody.appendChild(h('tr', null,
        h('td', { class: 'mono', text: x.rule }),
        h('td', null, h('b', { text: x.name }), h('div', { class: 'proto-sub', text: (x.category || 'Uncategorised') + ' · ' + (x.chains || []).join(', ') })),
        h('td', { class: 'num-col mono', text: fmtUsd(x.tvl_usd) }),
        h('td', { class: 'muted', text: x.reason })
      ));
    });
    return h('div', null,
      h('section', { class: 'filter-banner' },
        h('b', { text: DATA.counts.excluded_products + ' non-launch products excluded by 8-rule structural filter' }),
        h('span', { class: 'mono', text: summary })
      ),
      h('section', { class: 'table-card' },
        h('div', { class: 'table-scroll' },
          h('table', null,
            h('thead', null, h('tr', null,
              h('th', { text: 'Rule Triggered' }),
              h('th', { text: 'Excluded Product (top 45 by TVL)' }),
              h('th', { class: 'num-col', text: 'TVL' }),
              h('th', { text: 'Audit Evidence' })
            )),
            tbody
          )
        )
      )
    );
  }

  function renderMethodologyView() {
    var v = DATA.validation;
    var m = DATA.model;
    return h('section', { class: 'method-grid', 'aria-label': 'Methodology and validation specification' },
      h('div', { class: 'card' },
        h('h2', { text: 'Stage 1 & 2 Calibration Parameters (Seeded Bootstrap 90% CI)' }),
        h('div', { class: 'kv-list mono' },
          h('div', { class: 'kv-row' }, h('span', { text: 'Intercept b0 (at $100M TVL, fresh TGE)' }), h('b', { text: m.b0 + ' [' + v.ci.b0[0] + ', ' + v.ci.b0[1] + ']' })),
          h('div', { class: 'kv-row' }, h('span', { text: 'TVL log-elasticity bT' }), h('b', { text: m.bT + ' [' + v.ci.bT[0] + ', ' + v.ci.bT[1] + ']' })),
          h('div', { class: 'kv-row' }, h('span', { text: 'Post-TGE decay control bV (live peers)' }), h('b', { text: m.bV + ' [' + v.ci.bV[0] + ', ' + v.ci.bV[1] + ']' })),
          h('div', { class: 'kv-row' }, h('span', { text: 'Huber scale (MAD / 0.6745)' }), h('b', { text: String(m.scale) })),
          h('div', { class: 'kv-row' }, h('span', { text: '7d growth multiplier range' }), h('b', { text: '[0.77x, 1.25x] via tanh(g/30)' })),
          h('div', { class: 'kv-row' }, h('span', { text: 'Pre-token Lindy range (0..3y)' }), h('b', { text: '[0.85x, 1.15x] (unknown=' + m.median_pre_age + 'd)' })),
          h('div', { class: 'kv-row' }, h('span', { text: 'Conformal 80% quantiles [q10, q90]' }), h('b', { text: '[' + v.q10 + ', +' + v.q90 + '] log10' }))
        )
      ),
      h('div', { class: 'card' },
        h('h2', { text: '5-Fold Out-of-Sample Ridge Shrinkage Grid' }),
        h('div', { class: 'kv-list mono' },
          (v.lambda_grid || []).map(function (g) {
            return h('div', { class: 'kv-row' },
              h('span', { text: 'Ridge penalty lambda = ' + g.lambda + (g.lambda === v.lambda ? ' (selected)' : '') }),
              h('b', { text: 'OOF MAE ' + g.mae.toFixed(4) })
            );
          })
        )
      )
    );
  }

  var drawerEl = h('dialog', { class: 'drawer', id: 'protocol-drawer', 'aria-labelledby': 'drawer-title' });
  drawerEl.addEventListener('close', function () {
    state.selected = null;
    writeHashState();
    var prev = document.querySelector('tr.board-row[data-selected="true"]');
    if (prev) prev.setAttribute('data-selected', 'false');
  });

  /** Opens the per-protocol detail drawer with valuation waterfall, live sync proof, 5-step farm plan, and 8-rule audit. */
  function openProtocolDrawer(slug) {
    var row = null;
    for (var i = 0; i < DATA.rows.length; i++) {
      if (DATA.rows[i].slug === slug) { row = DATA.rows[i]; break; }
    }
    if (!row) return;
    state.selected = slug;
    writeHashState();

    var allTr = document.querySelectorAll('tr.board-row');
    for (var t = 0; t < allTr.length; t++) {
      allTr[t].setAttribute('data-selected', allTr[t].getAttribute('data-slug') === slug ? 'true' : 'false');
    }

    var recomputed = computeImpliedValue(row, DATA.model);
    var v = row.valuation;
    var fm = row.farm_meta;

    drawerEl.innerHTML = '';
    drawerEl.appendChild(
      h('div', { class: 'drawer-top' },
        h('div', null,
          h('p', { class: 'kicker', text: 'RANK #' + row.rank + ' OF ' + DATA.counts.ranked_pre + ' · ' + (row.watchlist ? 'HOUSE WATCHLIST (>=$50M)' : 'EARLY RADAR (<$50M)') + ' · RECORDS NO TOKEN' }),
          h('h2', { id: 'drawer-title', text: row.name }),
          h('p', { class: 'proto-sub', text: (row.category || 'Uncategorised') + ' (' + row.sector + ') · Chains: ' + (row.chains || []).join(', ') })
        ),
        h('button', {
          type: 'button',
          class: 'close-btn',
          'aria-label': 'Close protocol detail',
          text: 'Close [Esc]',
          onclick: function () { drawerEl.close(); }
        })
      )
    );

    drawerEl.appendChild(
      h('section', { class: 'drawer-sec', 'aria-label': 'Implied launch valuation breakdown' },
        h('div', { class: 'drawer-sec-head' },
          h('h3', { text: '1. Implied Launch Valuation Waterfall' }),
          h('span', { class: 'card-tag', text: '80% Conformal Band: ' + fmtUsd(row.low_value_usd) + ' to ' + fmtUsd(row.high_value_usd) })
        ),
        h('div', { class: 'waterfall' },
          h('div', { class: 'wf-item' }, h('span', { text: 'Snapshot TVL' }), h('b', { text: fmtUsd(row.tvl_usd) })),
          h('div', { class: 'wf-item' }, h('span', { text: 'Peer Launch Base (' + v.sector_mult + 'x sec)' }), h('b', { text: fmtUsd(v.peer_base_usd) })),
          h('div', { class: 'wf-item' }, h('span', { text: '7d Momentum (' + fmtPct(row.change_7d) + ')' }), h('b', { text: v.growth_mult.toFixed(4) + 'x' })),
          h('div', { class: 'wf-item' }, h('span', { text: 'No-Token Lindy (' + fmtAge(row.age_days) + ')' }), h('b', { text: v.lindy_mult.toFixed(4) + 'x' })),
          h('div', { class: 'wf-item' }, h('span', { text: 'Chain Breadth (' + row.chains.length + ' ch)' }), h('b', { text: v.chain_mult.toFixed(4) + 'x' })),
          h('div', { class: 'wf-item highlight' }, h('span', { text: 'Implied Launch Value (' + v.implied_tvl_ratio + 'x TVL)' }), h('b', { text: fmtUsd(row.implied_value_usd) }))
        ),
        h('p', {
          class: 'verify-line',
          text: 'Client computeImpliedValue() check: ' + fmtExactUsd(recomputed) + (recomputed === row.implied_value_usd ? ' === board.json exact match' : ' mismatch')
        })
      )
    );

    var planItems = (row.farm_steps || []).map(function (step) {
      var cut = step.indexOf(' Cost: ');
      var act = cut >= 0 ? step.slice(0, cut) : step;
      var meta = cut >= 0 ? step.slice(cut + 1) : '';
      return h('li', null,
        h('span', { class: 'step-act', text: act }),
        meta ? h('span', { class: 'step-meta', text: meta }) : null
      );
    });

    var presets = [150, 500, 1000, 2500];
    if (presets.indexOf(fm.ticket_usd) < 0) presets.unshift(fm.ticket_usd);
    presets.sort(function (a, b) { return a - b; });
    var sizerOut = h('span', { class: 'mono muted' });
    var sizerBtnsWrap = h('div', { class: 'sizer-btns', role: 'group', 'aria-label': 'Simulate farm ticket size' });

    function updateSizer(amt) {
      var fixedGas = Math.max(0.5, fm.est_fee_usd - fm.ticket_usd * 0.0008);
      var simFee = fixedGas + amt * 0.0008;
      var dragPct = (simFee / amt) * 100;
      var annDrag = dragPct * (365 / Math.max(1, fm.hold_days));
      sizerOut.textContent = 'Fee drag: ' + dragPct.toFixed(2) + '% (~$' + simFee.toFixed(2) + ') · Annualized hurdle: ' + annDrag.toFixed(2) + '%/yr';
      var btns = sizerBtnsWrap.querySelectorAll('button');
      for (var bi = 0; bi < btns.length; bi++) {
        btns[bi].setAttribute('aria-pressed', Number(btns[bi].getAttribute('data-amt')) === amt ? 'true' : 'false');
      }
    }
    presets.forEach(function (amt) {
      sizerBtnsWrap.appendChild(h('button', {
        type: 'button',
        class: 'sizer-btn',
        'data-amt': String(amt),
        'aria-pressed': amt === fm.ticket_usd ? 'true' : 'false',
        text: '$' + amt,
        onclick: function () { updateSizer(amt); }
      }));
    });
    updateSizer(fm.ticket_usd);

    drawerEl.appendChild(
      h('section', { class: 'drawer-sec', 'aria-label': 'Protocol farm execution plan' },
        h('div', { class: 'drawer-sec-head' },
          h('h3', { text: '2. Concrete 5-Step Farm Execution Plan' }),
          h('span', { class: 'verdict-badge ' + verdictClass(fm.verdict), text: fm.verdict })
        ),
        h('div', { class: 'econ-strip' },
          h('div', { class: 'econ-box' }, h('span', { text: 'Target Capital' }), h('b', { text: '$' + fm.ticket_usd + ' (' + fm.exec_chain + ')' })),
          h('div', { class: 'econ-box' }, h('span', { text: 'Total Gas + Slip' }), h('b', { text: '~$' + fm.est_fee_usd.toFixed(2) })),
          h('div', { class: 'econ-box' }, h('span', { text: 'Qualifying Hold' }), h('b', { text: fm.hold_days + ' days (' + fm.active_mins + 'm active)' })),
          h('div', { class: 'econ-box' }, h('span', { text: 'Crowding Ratio' }), h('b', { text: fm.tvl_per_implied + 'x TVL / Cap' }))
        ),
        h('div', { class: 'sizer-bar' }, sizerBtnsWrap, sizerOut),
        h('ol', { class: 'plan-list' }, planItems)
      )
    );

    drawerEl.appendChild(
      h('section', { class: 'drawer-sec', 'aria-label': 'Eligibility audit checks' },
        h('div', { class: 'drawer-sec-head' },
          h('h3', { text: '3. Snapshot Pre-Token Eligibility Audit (8 Rules)' }),
          h('span', { class: 'muted mono', text: 'Listed: ' + (row.listed_at || 'unreported') })
        ),
        h('div', { class: 'audit-pills' },
          (row.checks || []).map(function (ck) {
            return h('span', {
              class: 'audit-pill ' + (ck.pass ? 'ok' : 'warn'),
              title: ck.note,
              text: ck.rule + ': ' + (ck.pass ? 'pass' : 'flag')
            });
          })
        )
      )
    );

    if (!drawerEl.isConnected) document.body.appendChild(drawerEl);
    if (typeof drawerEl.showModal === 'function') {
      if (!drawerEl.open) drawerEl.showModal();
    } else {
      drawerEl.setAttribute('open', '');
    }
  }

  var tableMount = null;

  function renderMainTableOnly() {
    if (!tableMount) { renderApp(); return; }
    var list = filterAndSortRows();
    var countEl = document.getElementById('matched-count');
    if (countEl) countEl.textContent = list.length + ' of ' + DATA.counts.ranked_pre + ' protocols';
    tableMount.innerHTML = '';
    var banner = renderFilterBanner(list);
    if (banner) tableMount.appendChild(banner);
    tableMount.appendChild(renderBoardTable(list));
  }

  function renderApp() {
    renderMasthead();
    if (!mainEl) return;
    mainEl.innerHTML = '';
    var list = filterAndSortRows();
    mainEl.appendChild(renderCalibrationPlot());
    mainEl.appendChild(renderToolbar(list.length));

    tableMount = h('div', { id: 'table-mount' });
    if (state.view === 'pre') {
      var banner = renderFilterBanner(list);
      if (banner) tableMount.appendChild(banner);
      tableMount.appendChild(renderBoardTable(list));
    } else if (state.view === 'live') {
      tableMount.appendChild(renderLiveComps());
    } else if (state.view === 'excluded') {
      tableMount.appendChild(renderExcludedAudit());
    } else {
      tableMount.appendChild(renderMethodologyView());
    }
    mainEl.appendChild(tableMount);
    mainEl.setAttribute('aria-busy', 'false');

    if (state.selected && state.view === 'pre') openProtocolDrawer(state.selected);
  }

  readHashState();
  renderApp();

  window.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && drawerEl.open) drawerEl.close();
  });
})();
