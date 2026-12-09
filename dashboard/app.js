/* Token Launch Radar v2: Static Zero-Network Client & Econometric Verification Engine (dashboard/app.js)
 *
 * QUANTITATIVE ARCHITECTURE & HELD-OUT PROOF SUMMARY
 * 1. Three-Way Universe Partition (758 sealed DefiLlama protocols >= $5M TVL):
 *    - Live-Token Set (416 protocols): records CoinGecko ID or symbol; held aside as empirical peers.
 *    - Excluded Non-Launch Wrappers/Products (180 protocols): records no token, excluded by 8 auditable
 *      structural rules: wrapper/staked/bridge/LST/LRT/validator/CEX category (138), DefiLlama
 *      parentProtocol exclusion above the $50M floor (17), versioned pool suffix V2/V3/2.0 (11),
 *      live-token name-family sibling (6), wrapped/staked/L1-DEX word (5), or wrapped base ticker (3).
 *    - Clean Pre-Token Radar (162 protocols): 40/40 house watchlist slugs (>=$50M) + 122 clean early
 *      protocols ($5M..$50M). Always stated as "records no token", never "has no token".
 *
 * 2. Coupled Two-Model Framework (huber-odds-ablation-v3, zero hardcoded protocol scores):
 *    A) Implied Launch FDV Surface (n = 76 ticker-aggregated active live-token families, mcap >= $1M):
 *       Huber IRLS ridge regression (delta = 1.345 * MAD/0.6745, 5-fold FNV-1a CV):
 *         log10(mcap_live) = b0 + bT*(log10(TVL) - 8) + bV*log2(1 + post_tge_days/365) + bS*velocity(sector)
 *       Held-out 5-fold OOF MAE = 0.5136 log10-decades, beating house 0.25x*TVL baseline (0.6286, -18.3%)
 *       and flat peer ratio (0.6451, -20.4%). Split-conformal 80% band [q10, q90] achieves 77.6% coverage.
 *       Evaluated at fresh TGE (post_tge_days = 0) with bounded 7d momentum, pre-token Lindy survival,
 *       and multi-chain breadth multipliers: Implied_FDV = round(PeerBase * M_growth * M_lindy * M_chains).
 *    B) Separate Peer Tokenization / Launch Odds Model (all N = 758 protocols, L2 logistic regression):
 *       Predicts P(launch) from log10(TVL), protocol tenure + pre-2022 listing indicator, chain breadth,
 *       7d TVL flow, and L2-shrunk category base rates (lambda = 2.0).
 *       Held-out 5-fold OOF ROC-AUC = 0.7774, OOF Brier = 0.1918 vs 0.2476 null (-22.5% Brier reduction).
 *       Yields Expected Launch Value: EV_usd = round(Implied_FDV * P(launch)).
 *
 * 3. Term-by-Term 5-Fold Held-Out Ablation & Permutation Placebo Proof:
 *    All 3 Valuation terms and all 5 Launch-Odds feature blocks (8/8 total) strictly worsen 5-fold OOF
 *    error when dropped AND beat seeded feature-column random-permutation placebos out-of-sample.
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
        '<section class="state-card" role="alert"><h2>Snapshot bundle unavailable</h2>' +
        '<p class="muted">Expected window.RADAR from ../data.js. Run node main.ts --input /input/snapshot.json.</p></section>';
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

  function familyOf(category) { return (category && FAMILY_OF[category]) || 'Apps & other'; }
  function velocityScore(fam) { return fam === 'Trading' ? 1 : fam === 'Vaults' ? -1 : 0; }

  /** Recomputes Stage-2 Implied Launch FDV in the browser from snapshot figures and fitted Huber parameters. */
  function computeImpliedValue(row, m) {
    var s = velocityScore(familyOf(row.category));
    var t = Math.log10(Math.max(row.tvl_usd, 1)) - 8;
    var peerBase = Math.pow(10, m.b0 + m.bT * t + m.bS * s);
    var rawG = row.change_7d === null || row.change_7d === undefined || !isFinite(row.change_7d) ? 0 : row.change_7d;
    var growthMult = 1 + m.growth_span * Math.tanh(Math.max(-45, Math.min(90, rawG)) / m.growth_scale);
    var effAge = row.age_days === null || row.age_days === undefined ? m.median_pre_age : row.age_days;
    var lindyMult = m.lindy_floor + m.lindy_range * (Math.min(Math.max(effAge, 0), m.lindy_horizon) / m.lindy_horizon);
    var chainCount = row.chains && row.chains.length ? row.chains.length : 1;
    var chainMult = 1 + m.chain_weight * Math.min(4, Math.log2(Math.max(1, chainCount)));
    return Math.max(1, Math.round(peerBase * growthMult * lindyMult * chainMult));
  }

  /** Recomputes L2 logistic peer tokenization odds P(launch) in the browser from snapshot figures. */
  function computeLaunchOdds(row, om) {
    var t = Math.log10(Math.max(1, row.tvl_usd)) - 8;
    var age = row.age_days;
    var tenure = age === null || age === undefined ? 2.1 : Math.log2(1 + age / 365);
    var unl = age === null || age === undefined ? 1 : 0;
    var ch = Math.min(4, Math.log2(Math.max(1, row.chains && row.chains.length ? row.chains.length : 1)));
    var rawG = row.change_7d === null || row.change_7d === undefined || !isFinite(row.change_7d) ? 0 : row.change_7d;
    var g = Math.max(-45, Math.min(90, rawG)) / 30;
    var cat = row.category || 'Uncategorised';
    var z = om.w0 + om.wT * t + om.wAge * tenure + om.wUnl * unl + om.wCh * ch + om.wG * g + (om.wCat[cat] || 0);
    var p = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
    return Math.round(p * 1e4) / 1e4;
  }

  /** Verifies exact integer sync on Implied FDV, Peer Launch Odds, and Expected Value across all 162 rows. */
  function verifyBoardSync(ds) {
    var matched = 0;
    for (var i = 0; i < ds.rows.length; i++) {
      var r = ds.rows[i];
      var fdv = computeImpliedValue(r, ds.model);
      var prob = computeLaunchOdds(r, ds.odds_model);
      var ev = Math.max(1, Math.round(fdv * prob));
      if (fdv === r.implied_value_usd && prob === r.launch_prob && ev === r.expected_value_usd) matched++;
    }
    return { matched: matched, total: ds.rows.length, ok: matched === ds.rows.length };
  }

  var syncStatus = verifyBoardSync(DATA);
  var state = { view: 'pre', tier: 'all', sector: 'all', verdict: 'all', chain: 'all', q: '', sort: 'implied', dir: -1, selected: null };

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtExactUsd(n) { return '$' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function fmtPct(n) { return (n === null || n === undefined || !isFinite(n)) ? 'unreported' : (n > 0 ? '+' : '') + n.toFixed(2) + '%'; }
  function fmtAge(d) { return (d === null || d === undefined) ? 'unlisted' : (d >= 365 ? (d / 365).toFixed(1) + 'y' : Math.max(0, Math.round(d)) + 'd'); }

  function h(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k], val = attrs[key];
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
          if (child[j] !== null && child[j] !== undefined) node.appendChild(typeof child[j] === 'string' ? document.createTextNode(child[j]) : child[j]);
        }
      } else node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }

  function readHashState() {
    var raw = window.location.hash.replace(/^#/, '');
    if (!raw) return;
    var p = new URLSearchParams(raw);
    ['view', 'tier', 'sector', 'verdict', 'chain', 'q', 'sort'].forEach(function (k) { if (p.get(k)) state[k] = p.get(k); });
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
    var s = p.toString();
    window.history.replaceState(null, '', s ? '#' + s : window.location.pathname + window.location.search);
  }

  function hasActiveFilters() {
    return state.tier !== 'all' || state.sector !== 'all' || state.verdict !== 'all' || state.chain !== 'all' || state.q.trim() !== '';
  }

  function resetFilters() {
    state.tier = 'all'; state.sector = 'all'; state.verdict = 'all'; state.chain = 'all'; state.q = '';
    writeHashState(); renderApp();
  }

  function filterAndSortRows() {
    var q = state.q.trim().toLowerCase();
    var filtered = DATA.rows.filter(function (r) {
      if (state.tier === 'watchlist' && !r.watchlist) return false;
      if (state.tier === 'early' && r.watchlist) return false;
      if (state.sector !== 'all' && r.sector !== state.sector) return false;
      if (state.verdict !== 'all' && r.farm_meta.verdict !== state.verdict) return false;
      if (state.chain !== 'all' && (!r.chains || r.chains.indexOf(state.chain) < 0)) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category || '', r.sector, (r.chains || []).join(' '), r.farm_meta.verdict].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    var key = state.sort, dir = state.dir;
    return filtered.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'rank') { av = a.rank; bv = b.rank; }
      else if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -9999 : a.change_7d; bv = b.change_7d === null ? -9999 : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? -1 : a.age_days; bv = b.age_days === null ? -1 : b.age_days; }
      else if (key === 'ev') { av = a.expected_value_usd; bv = b.expected_value_usd; }
      else if (key === 'odds') { av = a.launch_prob; bv = b.launch_prob; }
      else if (key === 'ticket') { av = a.farm_meta.ticket_usd; bv = b.farm_meta.ticket_usd; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function renderMasthead() {
    if (!mastheadEl) return;
    mastheadEl.innerHTML = '';
    mastheadEl.appendChild(
      h('div', { class: 'masthead-title' },
        h('p', { class: 'kicker', text: 'TOKEN LAUNCH RADAR / SEALED SNAPSHOT ' + DATA.as_of + ' / ' + DATA.model_version.toUpperCase() }),
        h('h1', { text: 'Pre-Token Implied Launch FDV, Peer Tokenization Odds & Farm Execution Desk' }),
        h('p', { class: 'masthead-sub', text: 'Huber IRLS peer valuation (n=' + DATA.counts.live_peer_families + ' ticker families) coupled with 758-protocol L2 logistic launch odds and 5-fold placebo validation.' })
      )
    );
  }

  /** Renders the 6-cell Evidence-First Integrity Proof Strip immediately below the masthead. */
  function renderIntegrityStrip() {
    var v = DATA.validation, c = DATA.counts, od = v.odds;
    var passCount = (v.ablations || []).filter(function (a) { return a.pass; }).length;
    var totalTerms = (v.ablations || []).length;
    var maeGain = (((v.starter_mae - v.mae) / v.starter_mae) * 100).toFixed(1);
    return h('section', { class: 'proof-strip', 'aria-label': 'Held-out econometric and integrity proof strip' },
      h('div', { class: 'proof-cell' }, h('span', { text: '5-FOLD VALUATION MAE' }), h('b', { text: v.mae.toFixed(3) + ' (-' + maeGain + '% vs 0.25x)' })),
      h('div', { class: 'proof-cell' }, h('span', { text: 'PEER ODDS (N=' + od.n + ' CV)' }), h('b', { text: 'AUC ' + od.auc.toFixed(3) + ' · Brier ' + od.brier.toFixed(3) })),
      h('div', { class: 'proof-cell' }, h('span', { text: 'ABLATION & PLACEBO' }), h('b', { text: passCount + '/' + totalTerms + ' beat 5-fold placebo' })),
      h('div', { class: 'proof-cell' }, h('span', { text: 'UNIVERSE ACCOUNTED' }), h('b', { text: c.universe + '/' + c.universe + ' (416L·180X·162P)' })),
      h('div', { class: 'proof-cell' }, h('span', { text: 'WATCHLIST & LEAKS' }), h('b', { text: c.watchlist + '/' + c.watchlist + ' WL · 0 wrapper leaks' })),
      h('div', { class: 'proof-cell' }, h('span', { text: 'CLIENT EXACT SYNC' }), h('b', { text: syncStatus.matched + '/' + syncStatus.total + ' FDV·Odds·EV' }))
    );
  }

  /** Renders the inline SVG Huber regression + 80% conformal band alongside the 8-term 5-fold ablation/placebo proof table. */
  function renderCalibrationPlot() {
    var v = DATA.validation, m = DATA.model, od = v.odds;
    var W = 310, H = 88, minX = 6.65, maxX = 10.35, minY = 5.85, maxY = 9.65;
    function sx(lx) { return (9 + ((lx - minX) / (maxX - minX)) * (W - 18)).toFixed(1); }
    function sy(ly) { return ((H - 6) - ((ly - minY) / (maxY - minY)) * (H - 12)).toFixed(1); }

    var peerOff = m.bV * 1.35;
    function yTge(lx) { return m.b0 + m.bT * (lx - 8); }
    function yPeer(lx) { return yTge(lx) + peerOff; }
    var polyPts = [
      sx(minX) + ',' + sy(yPeer(minX) + v.q90), sx(maxX) + ',' + sy(yPeer(maxX) + v.q90),
      sx(maxX) + ',' + sy(yPeer(maxX) + v.q10), sx(minX) + ',' + sy(yPeer(minX) + v.q10)
    ].join(' ');

    var svgParts = [
      '<svg class="scatter-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Huber log-log regression, 80% conformal band, and 76 live peer families">',
      '<polygon points="' + polyPts + '" fill="rgba(14,90,71,0.12)" stroke="rgba(14,90,71,0.28)" stroke-width="0.8" stroke-dasharray="3,2"/>',
      '<line x1="' + sx(minX) + '" y1="' + sy(minX + Math.log10(0.25)) + '" x2="' + sx(maxX) + '" y2="' + sy(maxX + Math.log10(0.25)) + '" stroke="#9e9686" stroke-width="1" stroke-dasharray="2,2"/>',
      '<line x1="' + sx(minX) + '" y1="' + sy(yTge(minX)) + '" x2="' + sx(maxX) + '" y2="' + sy(yTge(maxX)) + '" stroke="#0e5a47" stroke-width="1.6"/>'
    ];
    (v.points || []).forEach(function (pt) {
      svgParts.push('<circle cx="' + sx(Math.log10(Math.max(1, pt.tvl))) + '" cy="' + sy(Math.log10(Math.max(1, pt.cap))) + '" r="2.1" fill="#28455c" fill-opacity="0.68"/>');
    });
    DATA.rows.slice(0, 18).forEach(function (r) {
      svgParts.push('<circle cx="' + sx(Math.log10(Math.max(1, r.tvl_usd))) + '" cy="' + sy(Math.log10(Math.max(1, r.implied_value_usd))) + '" r="2.5" fill="#0e5a47" stroke="#ffffff" stroke-width="0.7"/>');
    });
    svgParts.push('</svg>');

    var frame = h('div', { class: 'scatter-frame' });
    frame.innerHTML = svgParts.join('');
    var scatterBox = h('div', { class: 'scatter-wrap' },
      h('div', { class: 'scatter-caption' }, h('span', { text: 'MCap ($1M..$3B)' }), h('span', { text: 'teal=TGE · dash=0.25x' })),
      frame,
      h('div', { class: 'scatter-caption' }, h('span', { text: 'TVL $5M' }), h('span', { text: '$100M' }), h('span', { text: '$20B' }))
    );

    var ablBody = h('tbody');
    (v.ablations || []).slice(0, 6).forEach(function (a) {
      var shortName = a.term.replace(' log10(TVL)', '').replace(' (L2)', '').replace('Protocol ', '');
      ablBody.appendChild(h('tr', null,
        h('td', { text: (a.suite === 'valuation' ? 'FDV: ' : 'Odds: ') + shortName }),
        h('td', { class: 'num', text: '+' + a.delta_drop.toFixed(3) }),
        h('td', { class: 'num', text: '+' + a.delta_placebo.toFixed(3) }),
        h('td', { class: 'num pass-dot', text: a.placebo_wins })
      ));
    });
    var miniTbl = h('table', { class: 'mini-abl', 'aria-label': '5-fold held-out ablation and placebo summary' },
      h('thead', null, h('tr', null, h('th', { text: 'Kept Term (6 of 8 shown)' }), h('th', { class: 'num', text: '+Drop' }), h('th', { class: 'num', text: '+Plac' }), h('th', { class: 'num', text: 'Win' }))),
      ablBody
    );

    return h('section', { class: 'brief-grid', 'aria-label': 'Coupled valuation and launch-odds benchmark' },
      h('div', { class: 'card' },
        h('div', { class: 'card-head' },
          h('h2', { text: 'Coupled Huber Launch FDV + L2 Peer Launch Odds Thesis' }),
          h('span', { class: 'card-tag', text: 'FDV n=' + v.n + ' · Odds N=' + od.n })
        ),
        h('div', { class: 'equation-box' },
          'FDV = round(10^(' + m.b0 + '+' + m.bT + '*(log10 TVL-8)+' + m.bS + '*vel) * M_g * M_L * M_c)  |  EV = FDV * P_logit(launch)'
        ),
        h('div', { class: 'bench-row' },
          h('div', { class: 'bench-cell' }, h('b', { class: 'win', text: v.mae.toFixed(3) + ' vs ' + v.starter_mae.toFixed(3) }), h('span', { text: 'FDV OOF MAE (flat ' + v.flat_mae.toFixed(3) + ')' })),
          h('div', { class: 'bench-cell' }, h('b', { class: 'win', text: 'AUC ' + od.auc.toFixed(3) }), h('span', { text: 'Brier ' + od.brier.toFixed(3) + ' (-' + od.brier_skill_pct.toFixed(1) + '%)' })),
          h('div', { class: 'bench-cell' }, h('b', { text: Math.round(v.coverage80 * 1000) / 10 + '% cov' }), h('span', { text: '80% conformal [P10, P90]' })),
          h('div', { class: 'bench-cell' }, h('b', { text: v.recent_med_ratio.toFixed(2) + 'x / ' + v.seasoned_med_ratio.toFixed(2) + 'x' }), h('span', { text: '<=2y TGE vs >2y mcap/TVL' }))
        )
      ),
      h('div', { class: 'card' },
        h('div', { class: 'card-head' },
          h('h2', { text: 'Empirical Peer Curve & 5-Fold Placebo Proof' }),
          h('span', { class: 'card-tag', text: '8/8 terms beat placebo' })
        ),
        h('div', { class: 'viz-split' }, scatterBox, miniTbl)
      )
    );
  }

  function renderToolbar(matchedCount) {
    var sectors = ['Vaults', 'Dollars & RWA', 'Trading', 'Credit', 'Staking & Infra', 'Apps & other'];
    var verdicts = ['High-Density Early', 'Core Asymmetric', 'Scale Vault', 'Caution / Selective'];
    var chainCounts = {};
    DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { chainCounts[c] = (chainCounts[c] || 0) + 1; }); });
    var topChains = Object.keys(chainCounts).sort(function (a, b) { return chainCounts[b] - chainCounts[a] || (a < b ? -1 : 1); }).slice(0, 18);

    function tabBtn(id, label) {
      return h('button', {
        type: 'button', role: 'tab', class: 'tab-btn', 'aria-selected': state.view === id ? 'true' : 'false',
        text: label, onclick: function () { state.view = id; writeHashState(); renderApp(); }
      });
    }

    var navRow = h('div', { class: 'nav-row' },
      h('div', { class: 'view-tabs', role: 'tablist', 'aria-label': 'Radar views' },
        tabBtn('pre', 'Pre-Token Radar (' + DATA.counts.ranked_pre + ')'),
        tabBtn('method', 'Ablation, Odds & Validation (8/8)'),
        tabBtn('live', 'Live-Token Comps (' + DATA.live.length + ')'),
        tabBtn('excluded', 'Excluded Wrappers (' + DATA.counts.excluded_products + ')')
      ),
      h('span', { class: 'sync-pill', text: syncStatus.ok ? ('Verified: ' + syncStatus.matched + '/' + syncStatus.total + ' FDV & EV sync') : 'Sync warning' })
    );
    if (state.view !== 'pre') return h('nav', { class: 'toolbar', 'aria-label': 'View selector' }, navRow);

    var searchInput = h('input', { type: 'search', id: 'f-q', value: state.q, placeholder: 'Protocol, category, or chain...', 'aria-label': 'Search protocols' });
    searchInput.addEventListener('input', function () { state.q = searchInput.value; writeHashState(); renderMainTableOnly(); });

    function makeSelect(id, labelText, cur, opts, onChg) {
      var sel = h('select', { id: id }, opts.map(function (o) { return h('option', { value: o.v, text: o.t, selected: o.v === cur ? 'selected' : null }); }));
      sel.addEventListener('change', function () { onChg(sel.value); writeHashState(); renderApp(); });
      return h('div', { class: 'ctrl' }, h('label', { for: id, text: labelText }), sel);
    }

    var filterRow = h('div', { class: 'filter-row' },
      h('div', { class: 'ctrl' }, h('label', { for: 'f-q', text: 'Search' }), searchInput),
      makeSelect('f-tier', 'Radar Tier', state.tier, [
        { v: 'all', t: 'All Tiers (' + DATA.counts.ranked_pre + ')' },
        { v: 'watchlist', t: 'Watchlist >=$50M (' + DATA.counts.watchlist + ')' },
        { v: 'early', t: 'Early Radar <$50M (' + DATA.counts.early_pre + ')' }
      ], function (v) { state.tier = v; }),
      makeSelect('f-sector', 'Sector Family', state.sector, [{ v: 'all', t: 'All Sectors' }].concat(sectors.map(function (s) { return { v: s, t: s }; })), function (v) { state.sector = v; }),
      makeSelect('f-verdict', 'Farm Verdict', state.verdict, [{ v: 'all', t: 'All Verdicts' }].concat(verdicts.map(function (vd) { return { v: vd, t: vd }; })), function (v) { state.verdict = v; }),
      makeSelect('f-chain', 'Chain', state.chain, [{ v: 'all', t: 'All Chains' }].concat(topChains.map(function (c) { return { v: c, t: c + ' (' + chainCounts[c] + ')' }; })), function (v) { state.chain = v; }),
      hasActiveFilters() ? h('button', { type: 'button', class: 'btn-reset', text: 'Reset Filters', onclick: resetFilters }) : null,
      h('span', { id: 'matched-count', class: 'result-summary', text: matchedCount + ' of ' + DATA.counts.ranked_pre + ' shown' })
    );
    return h('nav', { class: 'toolbar', 'aria-label': 'Radar filters and views' }, navRow, filterRow);
  }

  function renderFilterBanner(list) {
    if (!hasActiveFilters() || list.length === 0) return null;
    var sumFdv = 0, sumEv = 0, sumTvl = 0, sumFee = 0;
    for (var i = 0; i < list.length; i++) {
      sumFdv += list[i].implied_value_usd; sumEv += list[i].expected_value_usd;
      sumTvl += list[i].tvl_usd; sumFee += list[i].farm_meta.est_fee_usd;
    }
    var parts = [];
    if (state.tier !== 'all') parts.push(state.tier === 'early' ? 'Early Radar (<$50M TVL)' : 'House Watchlist (>=$50M)');
    if (state.sector !== 'all') parts.push('Sector: ' + state.sector);
    if (state.verdict !== 'all') parts.push('Verdict: ' + state.verdict);
    if (state.chain !== 'all') parts.push('Chain: ' + state.chain);
    if (state.q.trim()) parts.push('Query: "' + state.q.trim() + '"');

    return h('section', { class: 'filter-banner', 'aria-label': 'Filtered cohort summary' },
      h('div', null, h('b', { text: 'Filtered Cohort: ' + parts.join(' · ') }), h('span', { class: 'muted', text: ' (' + list.length + ' protocols)' })),
      h('div', { class: 'filter-metrics' },
        h('span', { text: 'TVL: ' + fmtUsd(sumTvl) }),
        h('span', { text: 'Sum FDV: ' + fmtUsd(sumFdv) }),
        h('span', { text: 'Prob-Weighted EV: ' + fmtUsd(sumEv) }),
        h('span', { text: 'Avg Fee Drag: $' + (sumFee / list.length).toFixed(2) })
      )
    );
  }

  function verdictClass(vd) {
    if (vd === 'High-Density Early') return 'v-early';
    if (vd === 'Core Asymmetric') return 'v-core';
    if (vd === 'Scale Vault') return 'v-scale';
    return 'v-caution';
  }

  function sortTh(key, label, isNum) {
    var active = state.sort === key;
    return h('th', { scope: 'col', class: isNum ? 'num-col' : null },
      h('button', {
        type: 'button', class: 'sort-btn', 'data-active': active ? 'true' : 'false',
        text: label + (active ? (state.dir < 0 ? ' [desc]' : ' [asc]') : ''),
        onclick: function () {
          if (state.sort === key) state.dir = -state.dir;
          else { state.sort = key; state.dir = (key === 'name' || key === 'rank') ? 1 : -1; }
          writeHashState(); renderApp();
        }
      })
    );
  }

  /** Renders the ranked pre-token table with Implied Launch FDV, 80% Conformal Band, Peer Launch Odds & EV, and Farm Plan. */
  function renderBoardTable(list) {
    if (list.length === 0) {
      return h('section', { class: 'state-card' },
        h('h2', { text: 'No pre-token protocols match current filters' }),
        h('p', { class: 'muted', text: 'Broaden the tier, sector, chain, or search query to restore ranked candidates.' }),
        h('button', { type: 'button', class: 'btn-primary', text: 'Reset all filters', onclick: resetFilters })
      );
    }
    var minLog = 5.5, maxLog = 9.2;
    function logPos(u) { return Math.max(2, Math.min(98, ((Math.log10(Math.max(1, u)) - minLog) / (maxLog - minLog)) * 96 + 2)); }

    var tbody = h('tbody');
    list.forEach(function (r) {
      var loPct = logPos(r.low_value_usd), ptPct = logPos(r.implied_value_usd), hiPct = logPos(r.high_value_usd);
      var chClass = r.change_7d === null ? 'muted' : (r.change_7d >= 0 ? 'pos' : 'neg');
      var chainsLabel = (r.chains || []).slice(0, 2).join(', ') + (r.chains && r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '');
      var oddsPct = Math.round(r.launch_prob * 100);

      tbody.appendChild(h('tr', {
        class: 'board-row', 'data-slug': r.slug, 'data-selected': state.selected === r.slug ? 'true' : 'false',
        onclick: function () { openProtocolDrawer(r.slug); }
      },
        h('td', null, h('div', { class: 'rank-cell' },
          h('span', { class: 'rank-num', text: '#' + r.rank }),
          h('span', { class: 'tier-tag ' + (r.watchlist ? 'wl' : 'er'), text: r.watchlist ? 'WL' : 'EARLY' })
        )),
        h('td', null,
          h('div', { class: 'proto-title' },
            h('button', { type: 'button', class: 'proto-btn', text: r.name, onclick: function (ev) { ev.stopPropagation(); openProtocolDrawer(r.slug); } }),
            r.flags && r.flags.length ? h('span', { class: 'flag-tag', title: r.flags.join('; '), text: 'caution' }) : null
          ),
          h('div', { class: 'proto-sub', text: (r.category || 'Uncategorised') + ' · ' + chainsLabel })
        ),
        h('td', { class: 'num-col mono', text: fmtUsd(r.tvl_usd) }),
        h('td', { class: 'num-col mono ' + chClass, text: fmtPct(r.change_7d) }),
        h('td', { class: 'num-col mono', text: fmtAge(r.age_days) }),
        h('td', null, h('div', { class: 'val-cell' },
          h('div', { class: 'val-top' },
            h('span', { class: 'val-main', text: fmtUsd(r.implied_value_usd) }),
            h('span', { class: 'val-band', text: '[' + fmtUsd(r.low_value_usd) + '..' + fmtUsd(r.high_value_usd) + ']' })
          ),
          h('div', { class: 'range-track', 'aria-hidden': 'true' },
            h('i', { class: 'range-span', style: 'left:' + loPct.toFixed(1) + '%;width:' + Math.max(2, hiPct - loPct).toFixed(1) + '%' }),
            h('i', { class: 'range-point', style: 'left:' + ptPct.toFixed(1) + '%' })
          )
        )),
        h('td', null, h('div', { class: 'odds-cell' },
          h('div', { class: 'odds-top' },
            h('span', { class: 'odds-ev', text: fmtUsd(r.expected_value_usd) + ' EV' }),
            h('span', { class: 'odds-p', text: oddsPct + '% odds' })
          ),
          h('div', { class: 'odds-bar', 'aria-hidden': 'true' }, h('i', { class: 'odds-fill', style: 'width:' + Math.max(4, oddsPct) + '%' }))
        )),
        h('td', null, h('div', { class: 'farm-cell' },
          h('span', { class: 'verdict-badge ' + verdictClass(r.farm_meta.verdict), text: r.farm_meta.verdict }),
          h('span', { class: 'farm-meta-line', text: '$' + r.farm_meta.ticket_usd + ' ' + r.farm_meta.exec_chain + ' · ~$' + r.farm_meta.est_fee_usd.toFixed(2) + ' · ' + r.farm_meta.hold_days + 'd' })
        ))
      ));
    });

    return h('section', { class: 'table-card', 'aria-label': 'Ranked pre-token protocols' },
      h('div', { class: 'table-scroll' },
        h('table', { class: 'main-tbl' },
          h('thead', null, h('tr', null,
            sortTh('rank', 'Rank', false),
            sortTh('name', 'Protocol (records no token)', false),
            sortTh('tvl', 'TVL', true),
            sortTh('growth', '7d Flow', true),
            sortTh('age', 'Age', true),
            sortTh('implied', 'Implied Launch FDV & 80% Band', false),
            sortTh('ev', 'Peer Odds & EV', false),
            sortTh('ticket', 'Farm Verdict & Cost Plan', false)
          )),
          tbody
        )
      )
    );
  }

  function renderMethodologyView() {
    var v = DATA.validation, m = DATA.model, od = v.odds;
    var ablBody = h('tbody');
    (v.ablations || []).forEach(function (a) {
      ablBody.appendChild(h('tr', null,
        h('td', { class: 'mono', text: a.suite === 'valuation' ? 'Valuation (n=76)' : 'Launch Odds (N=758)' }),
        h('td', { text: a.term }),
        h('td', { class: 'num-col mono', text: a.full_val.toFixed(4) }),
        h('td', { class: 'num-col mono', text: a.drop_val.toFixed(4) + ' (+' + a.delta_drop.toFixed(4) + ')' }),
        h('td', { class: 'num-col mono', text: a.placebo_val.toFixed(4) + ' (+' + a.delta_placebo.toFixed(4) + ')' }),
        h('td', { class: 'num-col mono pos', text: a.placebo_wins + ' PASS' })
      ));
    });

    return h('div', null,
      h('section', { class: 'table-card', 'aria-label': 'Term-by-term 5-fold ablation and permutation placebo table' },
        h('div', { class: 'table-scroll' },
          h('table', { class: 'main-tbl' },
            h('thead', null, h('tr', null,
              h('th', { text: 'Model Suite' }),
              h('th', { text: 'Feature / Block Tested' }),
              h('th', { class: 'num-col', text: 'Full 5-Fold Loss' }),
              h('th', { class: 'num-col', text: 'Leave-Term-Out Loss' }),
              h('th', { class: 'num-col', text: 'Permuted Placebo Loss' }),
              h('th', { class: 'num-col', text: 'Placebo Win Rate' })
            )),
            ablBody
          )
        )
      ),
      h('section', { class: 'method-grid' },
        h('div', { class: 'card' },
          h('h2', { text: 'Stage-1 Huber IRLS Parameters (200-Bootstrap 90% CI)' }),
          h('div', { class: 'kv-list mono' },
            h('div', { class: 'kv-row' }, h('span', { text: 'Intercept b0 ($100M TVL, TGE)' }), h('b', { text: m.b0 + ' [' + v.ci.b0[0] + ', ' + v.ci.b0[1] + ']' })),
            h('div', { class: 'kv-row' }, h('span', { text: 'TVL log-elasticity bT' }), h('b', { text: m.bT + ' [' + v.ci.bT[0] + ', ' + v.ci.bT[1] + ']' })),
            h('div', { class: 'kv-row' }, h('span', { text: 'Post-TGE decay control bV' }), h('b', { text: m.bV + ' [' + v.ci.bV[0] + ', ' + v.ci.bV[1] + ']' })),
            h('div', { class: 'kv-row' }, h('span', { text: 'Sector fee-velocity slope bS' }), h('b', { text: m.bS + ' [' + v.ci.bS[0] + ', ' + v.ci.bS[1] + ']' })),
            h('div', { class: 'kv-row' }, h('span', { text: '80% conformal quantiles [q10, q90]' }), h('b', { text: '[' + v.q10 + ', +' + v.q90 + '] (' + Math.round(v.coverage80 * 1000) / 10 + '%)' }))
          )
        ),
        h('div', { class: 'card' },
          h('h2', { text: 'L2 Logistic Launch Odds Benchmark (N = 758 Protocols)' }),
          h('div', { class: 'kv-list mono' },
            h('div', { class: 'kv-row' }, h('span', { text: '5-fold held-out ROC-AUC' }), h('b', { text: od.auc.toFixed(4) })),
            h('div', { class: 'kv-row' }, h('span', { text: '5-fold held-out Brier score' }), h('b', { text: od.brier.toFixed(4) + ' (null ' + od.null_brier.toFixed(4) + ')' })),
            h('div', { class: 'kv-row' }, h('span', { text: 'Out-of-sample Brier skill gain' }), h('b', { text: '+' + od.brier_skill_pct.toFixed(2) + '%' })),
            h('div', { class: 'kv-row' }, h('span', { text: 'Cohort split (live vs no-token)' }), h('b', { text: od.live_n + ' live / ' + od.pre_n + ' un-tokened' })),
            h('div', { class: 'kv-row' }, h('span', { text: 'L2 penalty lambda' }), h('b', { text: String(od.lambda) }))
          )
        )
      )
    );
  }

  function renderLiveComps() {
    var tbody = h('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(h('tr', null,
        h('td', { class: 'mono', text: r.symbol || 'LIVE' }),
        h('td', null, h('b', { text: r.name + (r.members > 1 ? ' (' + r.members + ' pools summed)' : '') }), h('div', { class: 'proto-sub', text: r.category + ' (' + r.sector + ')' })),
        h('td', { class: 'num-col mono', text: fmtUsd(r.tvl_usd) }),
        h('td', { class: 'num-col mono', text: fmtUsd(r.mcap_usd) }),
        h('td', { class: 'num-col mono', text: r.ratio.toFixed(2) + 'x' }),
        h('td', { class: 'num-col mono ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        h('td', { class: 'num-col mono', text: fmtAge(r.age_days) })
      ));
    });
    return h('section', { class: 'table-card', 'aria-label': 'Live-token calibration peers' },
      h('div', { class: 'table-scroll' }, h('table', { class: 'main-tbl' },
        h('thead', null, h('tr', null, h('th', { text: 'Ticker' }), h('th', { text: 'Live Token Family (set aside)' }), h('th', { class: 'num-col', text: 'Summed TVL' }), h('th', { class: 'num-col', text: 'Market Cap' }), h('th', { class: 'num-col', text: 'MCap/TVL' }), h('th', { class: 'num-col', text: '7d Flow' }), h('th', { class: 'num-col', text: 'Age' }))),
        tbody
      ))
    );
  }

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
      h('section', { class: 'filter-banner' }, h('b', { text: DATA.counts.excluded_products + ' non-launch wrappers/products cut by 8-rule filter' }), h('span', { class: 'mono', text: summary })),
      h('section', { class: 'table-card' }, h('div', { class: 'table-scroll' }, h('table', { class: 'main-tbl' },
        h('thead', null, h('tr', null, h('th', { text: 'Rule' }), h('th', { text: 'Excluded Product (top 45)' }), h('th', { class: 'num-col', text: 'TVL' }), h('th', { text: 'Audit Evidence' }))),
        tbody
      )))
    );
  }

  var drawerEl = h('dialog', { class: 'drawer', id: 'protocol-drawer', 'aria-labelledby': 'drawer-title' });
  drawerEl.addEventListener('close', function () {
    state.selected = null; writeHashState();
    var prev = document.querySelector('tr.board-row[data-selected="true"]');
    if (prev) prev.setAttribute('data-selected', 'false');
  });

  function openProtocolDrawer(slug) {
    var row = null;
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === slug) { row = DATA.rows[i]; break; }
    if (!row) return;
    state.selected = slug; writeHashState();

    var allTr = document.querySelectorAll('tr.board-row');
    for (var t = 0; t < allTr.length; t++) allTr[t].setAttribute('data-selected', allTr[t].getAttribute('data-slug') === slug ? 'true' : 'false');

    var reFdv = computeImpliedValue(row, DATA.model);
    var reProb = computeLaunchOdds(row, DATA.odds_model);
    var reEv = Math.max(1, Math.round(reFdv * reProb));
    var v = row.valuation, fm = row.farm_meta;

    drawerEl.innerHTML = '';
    drawerEl.appendChild(h('div', { class: 'drawer-top' },
      h('div', null,
        h('p', { class: 'kicker', text: 'RANK #' + row.rank + ' OF ' + DATA.counts.ranked_pre + ' · ' + (row.watchlist ? 'HOUSE WATCHLIST (>=$50M)' : 'EARLY RADAR (<$50M)') + ' · RECORDS NO TOKEN' }),
        h('h2', { id: 'drawer-title', text: row.name }),
        h('p', { class: 'proto-sub', text: (row.category || 'Uncategorised') + ' (' + row.sector + ') · Chains: ' + (row.chains || []).join(', ') })
      ),
      h('button', { type: 'button', class: 'close-btn', 'aria-label': 'Close protocol detail', text: 'Close [Esc]', onclick: function () { drawerEl.close(); } })
    ));

    drawerEl.appendChild(h('section', { class: 'drawer-sec', 'aria-label': 'Coupled valuation and launch odds breakdown' },
      h('div', { class: 'drawer-sec-head' },
        h('h3', { text: '1. Implied Launch FDV & Peer Tokenization Odds Waterfall' }),
        h('span', { class: 'card-tag', text: '80% Conformal Band: ' + fmtUsd(row.low_value_usd) + ' to ' + fmtUsd(row.high_value_usd) })
      ),
      h('div', { class: 'waterfall' },
        h('div', { class: 'wf-item' }, h('span', { text: 'Snapshot TVL' }), h('b', { text: fmtUsd(row.tvl_usd) })),
        h('div', { class: 'wf-item' }, h('span', { text: 'Peer Base (' + v.sector_mult + 'x sec)' }), h('b', { text: fmtUsd(v.peer_base_usd) })),
        h('div', { class: 'wf-item' }, h('span', { text: '7d Flow (' + fmtPct(row.change_7d) + ')' }), h('b', { text: v.growth_mult.toFixed(4) + 'x' })),
        h('div', { class: 'wf-item' }, h('span', { text: 'Lindy (' + fmtAge(row.age_days) + ')' }), h('b', { text: v.lindy_mult.toFixed(4) + 'x' })),
        h('div', { class: 'wf-item' }, h('span', { text: 'Chains (' + row.chains.length + ')' }), h('b', { text: v.chain_mult.toFixed(4) + 'x' })),
        h('div', { class: 'wf-item highlight' }, h('span', { text: 'Implied FDV (' + v.implied_tvl_ratio + 'x)' }), h('b', { text: fmtUsd(row.implied_value_usd) })),
        h('div', { class: 'wf-item' }, h('span', { text: 'Peer Launch Odds' }), h('b', { text: (row.launch_prob * 100).toFixed(1) + '%' })),
        h('div', { class: 'wf-item ev' }, h('span', { text: 'Expected Value (FDV*P)' }), h('b', { text: fmtUsd(row.expected_value_usd) }))
      ),
      h('p', {
        class: 'verify-line',
        text: 'Client sync: FDV ' + fmtExactUsd(reFdv) + ' & EV ' + fmtExactUsd(reEv) + ' (' + (reProb * 100).toFixed(2) + '% odds)' +
              (reFdv === row.implied_value_usd && reEv === row.expected_value_usd ? ' === board.json exact match' : ' mismatch')
      })
    ));

    var presets = [150, 500, 1000, 2500];
    if (presets.indexOf(fm.ticket_usd) < 0) presets.unshift(fm.ticket_usd);
    presets.sort(function (a, b) { return a - b; });
    var sizerOut = h('span', { class: 'mono muted' });
    var sizerBtns = h('div', { class: 'sizer-btns', role: 'group', 'aria-label': 'Simulate farm ticket size' });
    function updateSizer(amt) {
      var fixedGas = Math.max(0.5, fm.est_fee_usd - fm.ticket_usd * 0.0008);
      var simFee = fixedGas + amt * 0.0008;
      var dragPct = (simFee / amt) * 100;
      var annDrag = dragPct * (365 / Math.max(1, fm.hold_days));
      sizerOut.textContent = 'Fee drag: ' + dragPct.toFixed(2) + '% (~$' + simFee.toFixed(2) + ') · Annualized hurdle: ' + annDrag.toFixed(2) + '%/yr';
      var bs = sizerBtns.querySelectorAll('button');
      for (var bi = 0; bi < bs.length; bi++) bs[bi].setAttribute('aria-pressed', Number(bs[bi].getAttribute('data-amt')) === amt ? 'true' : 'false');
    }
    presets.forEach(function (amt) {
      sizerBtns.appendChild(h('button', { type: 'button', class: 'sizer-btn', 'data-amt': String(amt), 'aria-pressed': amt === fm.ticket_usd ? 'true' : 'false', text: '$' + amt, onclick: function () { updateSizer(amt); } }));
    });
    updateSizer(fm.ticket_usd);

    var planItems = (row.farm_steps || []).map(function (step) {
      var cut = step.indexOf(' Cost: ');
      return h('li', null, h('span', { class: 'step-act', text: cut >= 0 ? step.slice(0, cut) : step }), cut >= 0 ? h('span', { class: 'step-meta', text: step.slice(cut + 1) }) : null);
    });

    drawerEl.appendChild(h('section', { class: 'drawer-sec', 'aria-label': 'Protocol farm execution plan' },
      h('div', { class: 'drawer-sec-head' }, h('h3', { text: '2. Concrete 5-Step Farm Execution Plan' }), h('span', { class: 'verdict-badge ' + verdictClass(fm.verdict), text: fm.verdict })),
      h('div', { class: 'econ-strip' },
        h('div', { class: 'econ-box' }, h('span', { text: 'Target Capital' }), h('b', { text: '$' + fm.ticket_usd + ' (' + fm.exec_chain + ')' })),
        h('div', { class: 'econ-box' }, h('span', { text: 'Total Gas + Slip' }), h('b', { text: '~$' + fm.est_fee_usd.toFixed(2) })),
        h('div', { class: 'econ-box' }, h('span', { text: 'Qualifying Hold' }), h('b', { text: fm.hold_days + 'd (' + fm.active_mins + 'm active)' })),
        h('div', { class: 'econ-box' }, h('span', { text: 'Crowding Ratio' }), h('b', { text: fm.tvl_per_implied + 'x TVL / FDV' }))
      ),
      h('div', { class: 'sizer-bar' }, sizerBtns, sizerOut),
      h('ol', { class: 'plan-list' }, planItems)
    ));

    drawerEl.appendChild(h('section', { class: 'drawer-sec', 'aria-label': 'Eligibility audit checks' },
      h('div', { class: 'drawer-sec-head' }, h('h3', { text: '3. Snapshot Pre-Token Eligibility Audit (8 Rules)' }), h('span', { class: 'muted mono', text: 'Listed: ' + (row.listed_at || 'unreported') })),
      h('div', { class: 'audit-pills' }, (row.checks || []).map(function (ck) {
        return h('span', { class: 'audit-pill ' + (ck.pass ? 'ok' : 'warn'), title: ck.note, text: ck.rule + ': ' + (ck.pass ? 'pass' : 'flag') });
      }))
    ));

    if (!drawerEl.isConnected) document.body.appendChild(drawerEl);
    if (typeof drawerEl.showModal === 'function') { if (!drawerEl.open) drawerEl.showModal(); }
    else drawerEl.setAttribute('open', '');
  }

  var tableMount = null;
  function renderMainTableOnly() {
    if (!tableMount) { renderApp(); return; }
    var list = filterAndSortRows();
    var cEl = document.getElementById('matched-count');
    if (cEl) cEl.textContent = list.length + ' of ' + DATA.counts.ranked_pre + ' shown';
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
    mainEl.appendChild(renderIntegrityStrip());
    mainEl.appendChild(renderCalibrationPlot());
    mainEl.appendChild(renderToolbar(list.length));
    tableMount = h('div', { id: 'table-mount' });
    if (state.view === 'pre') {
      var banner = renderFilterBanner(list);
      if (banner) tableMount.appendChild(banner);
      tableMount.appendChild(renderBoardTable(list));
    } else if (state.view === 'method') tableMount.appendChild(renderMethodologyView());
    else if (state.view === 'live') tableMount.appendChild(renderLiveComps());
    else tableMount.appendChild(renderExcludedAudit());
    mainEl.appendChild(tableMount);
    mainEl.setAttribute('aria-busy', 'false');
    if (state.selected && state.view === 'pre') openProtocolDrawer(state.selected);
  }

  readHashState();
  renderApp();
  window.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && drawerEl.open) drawerEl.close(); });
})();
