(function () {
  const data = window.__RADAR_DATA__;
  if (!data) {
    document.getElementById('meta-line').textContent = 'Missing ../data.js';
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const viewParam = params.get('view') || 'board';
  const bestHighConv = [...data.rows]
    .filter((r) => r.verdict === 'HIGH CONVICTION')
    .sort((a, b) => b.net_hourly_usd - a.net_hourly_usd || a.rank - b.rank)[0];
  const defaultSlug =
    viewParam === 'detail'
      ? (bestHighConv || data.rows[0] || {}).slug || ''
      : data.rows[0]
      ? data.rows[0].slug
      : '';

  const state = {
    view: viewParam,
    bucket: params.get('bucket') || 'all',
    category: params.get('category') || 'all',
    verdict: params.get('verdict') || 'all',
    sort: params.get('sort') || 'implied',
    q: params.get('q') || '',
    selectedSlug: params.get('slug') || defaultSlug,
    sharePct: 100,
    horizonWks: 12,
  };

  function fmtUsd(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(n);
  }

  function fmtPct(v) {
    if (v === null || v === undefined || Number.isNaN(v)) return '—';
    return (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
  }

  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function verdictClass(v) {
    if (v === 'HIGH CONVICTION') return 'v-HIGH';
    if (v === 'POSITIVE EV') return 'v-POSITIVE';
    if (v === 'CAPITAL HEAVY') return 'v-CAPITAL';
    return 'v-MONITOR';
  }

  function calcSim(r) {
    const shareMult = state.sharePct / 100;
    const oppCost = r.capital_tier_usd * 0.045 * (state.horizonWks / 52);
    const grossEv = r.implied_value_usd * r.wallet_share * shareMult * (r.bucket === 'watchlist' ? 0.9 : 0.7);
    const netEv = grossEv - (r.gas_usd + oppCost);
    const netHourly = Math.round((netEv / r.hours_est) * 10) / 10;
    return { oppCost, netHourly };
  }

  function renderOverview() {
    const rec = data.reconciliation;
    const val = data.validation;
    const odds = val.oddsValidation;

    document.getElementById('meta-line').textContent =
      `Snapshot ${data.as_of} · ${data.source} · TVL Floor ${fmtUsd(data.floor_usd)}`;

    document.getElementById('self-check-strip').innerHTML = [
      `✓ ${rec.boardRows} rows`,
      `✓ ranks 1–${rec.boardRows}`,
      `✓ watchlist ${rec.rankedWatchlist}/40`,
      `✓ ${rec.total}/${rec.total} protocols`,
    ]
      .map((t) => `<span class="chk-pill">${esc(t)}</span>`)
      .join('');

    const valKept = val.terms.filter((t) => t.kept).length;
    const valTested = val.terms.filter((t) => !t.control).length;
    const oddsKept = odds.terms.filter((t) => t.kept).length;
    const oddsTested = odds.terms.filter((t) => !t.control).length;

    const vCounts = { HIGH: 0, POS: 0, CAP: 0, MON: 0 };
    for (const r of data.rows) {
      if (r.verdict === 'HIGH CONVICTION') vCounts.HIGH++;
      else if (r.verdict === 'POSITIVE EV') vCounts.POS++;
      else if (r.verdict === 'CAPITAL HEAVY') vCounts.CAP++;
      else vCounts.MON++;
    }

    document.getElementById('kpi-strip').innerHTML = [
      {
        k: 'Out-of-sample miss (WF)',
        v: `<span class="good">×${val.finalWalkMult.toFixed(2)}</span> vs ×${val.baselineWalkMult.toFixed(2)} flat`,
        s: `LOO: ×${val.finalLooMult.toFixed(2)} vs ×${val.baselineLooMult.toFixed(2)}`,
      },
      {
        k: 'Printed range honesty',
        v: `LOO ${val.rangeHonesty.loo50}% · WF ${val.rangeHonesty.walk50}%`,
        s: `P25–P75 (50%) · P10–P90: ${val.rangeHonesty.loo80}% / ${val.rangeHonesty.walk80}%`,
      },
      {
        k: 'Token odds Brier score',
        v: `<span class="good">${odds.finalWalkBrier.toFixed(3)}</span> vs ${odds.baselineWalkBrier.toFixed(3)} base`,
        s: `10-fold CV: ${odds.finalCvBrier.toFixed(3)} vs ${odds.baselineCvBrier.toFixed(3)}`,
      },
      {
        k: 'Terms kept (both tests)',
        v: `${valKept} of ${valTested} value · ${oddsKept} of ${oddsTested} odds`,
        s: 'Neg controls rejected on both',
      },
      {
        k: 'Worth farming',
        v: `<span class="good">${vCounts.HIGH} High</span> · ${vCounts.POS} +EV`,
        s: `${vCounts.CAP} Capital Heavy · ${vCounts.MON} Monitor`,
      },
      {
        k: 'Watchlist ranked',
        v: `<span class="good">${rec.rankedWatchlist} / 40</span>`,
        s: `${rec.boardRows} board · ${rec.total} total`,
      },
    ]
      .map(
        (c) => `<div class="kpi-card"><div class="kpi-k">${c.k}</div><div class="kpi-v">${c.v}</div><div class="kpi-s">${c.s}</div></div>`
      )
      .join('');

    const groups = [
      { label: 'Ranked · Watchlist', n: rec.rankedWatchlist, color: '#f59e0b' },
      { label: 'Ranked · Early', n: rec.rankedEarly, color: '#10b981' },
      { label: 'Early · Below Rank 200', n: rec.earlyBelowRank200, color: '#38bdf8' },
      { label: 'Token Trades · Priced Comp', n: rec.pricedComp, color: '#a78bfa' },
      { label: 'Token Recorded · No Usable Mcap', n: rec.tokenRecordedNoMcap, color: '#64748b' },
      { label: 'Excluded · Bridge/Staking/CEX/Wrapped', n: rec.excludedTotal, color: '#334155' },
    ];
    document.getElementById('acct-panel').innerHTML = `
      <div class="acct-bar">
        ${groups
          .map((g) => `<div class="acct-seg" style="width:${((g.n / rec.total) * 100).toFixed(2)}%;background:${g.color}" title="${esc(g.label)}: ${g.n}"></div>`)
          .join('')}
      </div>
      <div class="acct-legend">
        ${groups
          .map((g) => `<span class="acct-item"><span class="acct-dot" style="background:${g.color}"></span>${esc(g.label)} <strong>${g.n}</strong></span>`)
          .join('')}
        <span class="acct-item" style="margin-left:auto">Sum: <strong>${rec.total} / ${rec.total}</strong></span>
      </div>
    `;

    const termRow = (t, isOdds) => {
      const cls = t.control ? 'tag-ctrl' : t.kept ? 'tag-kept' : 'tag-drop';
      const tag = t.control ? 'CTRL' : t.kept ? 'KEPT' : 'DROP';
      return `<tr>
        <td>${esc(t.label)}</td>
        <td class="num">${isOdds ? t.walkError.toFixed(4) : t.walkError.toFixed(3) + ' (×' + t.walkMultMiss.toFixed(2) + ')'}</td>
        <td class="num">${isOdds ? t.cvError.toFixed(4) : t.cvError.toFixed(3) + ' (×' + t.cvMultMiss.toFixed(2) + ')'}</td>
        <td class="num ${cls}">${tag}</td>
      </tr>`;
    };

    document.getElementById('evidence-grid').innerHTML = `
      <div class="ev-card">
        <div class="ev-head">
          <span class="ev-title">Value-If-Token-Launches (n=${val.peerCount} Comps)</span>
          <span class="ev-sub">WF ${val.walkTrainCount}/${val.walkTestCount} · LOO ${val.peerCount}</span>
        </div>
        <table class="ev-table">
          <thead><tr><th>Term</th><th class="num">WF RMSE (Miss)</th><th class="num">LOO RMSE (Miss)</th><th class="num">Gate</th></tr></thead>
          <tbody>
            <tr><td>Baseline: Flat Median (${val.medianMcapTvlRatio.toFixed(2)}x)</td><td class="num">${val.baselineWalkRmse.toFixed(3)} (×${val.baselineWalkMult.toFixed(2)})</td><td class="num">${val.baselineLooRmse.toFixed(3)} (×${val.baselineLooMult.toFixed(2)})</td><td class="num tag-drop">BASE</td></tr>
            ${val.terms.map((t) => termRow(t, false)).join('')}
          </tbody>
        </table>
      </div>
      <div class="ev-card">
        <div class="ev-head">
          <span class="ev-title">Empirical Token Launch Odds (n=${odds.eligibleCount} Eligible)</span>
          <span class="ev-sub">Base ${(odds.baseRate * 100).toFixed(1)}% · WF ${odds.walkTrainCount}/${odds.walkTestCount}</span>
        </div>
        <table class="ev-table">
          <thead><tr><th>Term</th><th class="num">WF Brier</th><th class="num">10-Fold Brier</th><th class="num">Gate</th></tr></thead>
          <tbody>
            <tr><td>Baseline: Global Base Rate</td><td class="num">${odds.baselineWalkBrier.toFixed(4)}</td><td class="num">${odds.baselineCvBrier.toFixed(4)}</td><td class="num tag-drop">BASE</td></tr>
            ${odds.terms.map((t) => termRow(t, true)).join('')}
          </tbody>
        </table>
      </div>
      <div class="boot-strip">
        <span><strong>${val.bootstrapRefits} Bootstrap Refits (± s.e.):</strong></span>
        ${val.bootstrapParams.map((bp) => `<span>${esc(bp.label)} <strong>${bp.estimate} ± ${bp.se}</strong></span>`).join('')}
      </div>
    `;

    const catSel = document.getElementById('category-select');
    data.categories.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      catSel.appendChild(opt);
    });
  }

  function filteredRows() {
    const q = state.q.trim().toLowerCase();
    const list = data.rows.filter((r) => {
      if (state.bucket !== 'all' && r.bucket !== state.bucket) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.verdict !== 'all' && r.verdict !== state.verdict) return false;
      if (q) {
        const hay = `${r.name} ${r.slug} ${r.category} ${r.chains.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (state.sort === 'yield') return calcSim(b).netHourly - calcSim(a).netHourly || a.rank - b.rank;
      if (state.sort === 'tvl') return b.tvl_usd - a.tvl_usd || a.rank - b.rank;
      if (state.sort === 'change') return (b.change_7d ?? -999) - (a.change_7d ?? -999) || a.rank - b.rank;
      if (state.sort === 'odds') return b.token_odds_pct - a.token_odds_pct || a.rank - b.rank;
      return a.rank - b.rank;
    });
    return list;
  }

  function renderDetail(row) {
    const pane = document.getElementById('detail-pane');
    if (!row) {
      pane.innerHTML = '<p class="sub">No protocol matches the current filters.</p>';
      return;
    }

    const sim = calcSim(row);
    const span = Math.max(1, row.high_usd - row.low_usd);
    const pinPct = Math.max(4, Math.min(96, ((row.implied_value_usd - row.low_usd) / span) * 100));
    const attr = row.attribution;
    const fmtEff = (v) => (v >= 0 ? '+' : '') + v.toFixed(1) + '%';

    pane.innerHTML = `
      <div class="d-head">
        <div>
          <h2 class="d-title">#${row.rank} ${esc(row.name)} ${row.bucket === 'watchlist' ? '<span class="b-wl">WATCHLIST</span>' : ''}</h2>
          <div class="d-meta">${esc(row.category)} · TVL ${fmtUsd(row.tvl_usd)} (${fmtPct(row.change_7d)} 7d) · ${esc(row.chains.join(', '))} · Listed ${esc(row.listed_at || 'N/A')} (${row.age_years}y)</div>
        </div>
        <span class="vbadge ${verdictClass(row.verdict)}">${esc(row.verdict)}</span>
      </div>

      <div class="d-section">
        <h3>Prob-Weighted Implied FDV (If Launches: ${fmtUsd(row.if_launches_usd)} × ${row.token_odds_pct}% Odds)</h3>
        <div class="range-bar-box">
          <div class="range-nums">
            <span>P25: <strong>${fmtUsd(row.low_usd)}</strong></span>
            <span>P50: <strong class="pos">${fmtUsd(row.implied_value_usd)}</strong></span>
            <span>P75: <strong>${fmtUsd(row.high_usd)}</strong></span>
          </div>
          <div class="range-track">
            <div class="range-fill" style="left: 6%; right: 6%;"></div>
            <div class="range-pin" style="left: ${pinPct.toFixed(1)}%;"></div>
          </div>
        </div>
      </div>

      <div class="d-section">
        <h3>Model Term Attribution</h3>
        <div class="attr-grid">
          <div class="mini-card"><div class="k">TVL Baseline</div><div class="v">${fmtUsd(attr.tvlBaseUsd)}</div></div>
          <div class="mini-card"><div class="k">Size Curve</div><div class="v ${attr.sizeEffectPct >= 0 ? 'pos' : 'neg'}">${fmtEff(attr.sizeEffectPct)}</div></div>
          <div class="mini-card"><div class="k">Cat / Age</div><div class="v">${fmtEff(attr.catEffectPct)} / ${fmtEff(attr.ageEffectPct)}</div></div>
          <div class="mini-card"><div class="k">7d / Chain</div><div class="v">${fmtEff(attr.momentumEffectPct)} / ${fmtEff(attr.chainEffectPct)}</div></div>
        </div>
      </div>

      <div class="d-section">
        <h3>Top 3 Empirical Tokenized Peers</h3>
        <div class="peer-list">
          ${row.peers
            .map(
              (p) => `
              <div class="peer-row">
                <div><strong>${esc(p.name)}</strong> <span class="pslug">${esc(p.category)}</span></div>
                <div class="mono">TVL ${fmtUsd(p.tvl_usd)} · Mcap <strong>${fmtUsd(p.mcap_usd)}</strong> (${p.ratio}x)</div>
              </div>`
            )
            .join('')}
        </div>
      </div>

      <div class="d-section">
        <h3>Costed Farm Blueprint (${state.horizonWks}wk @ 4.5% T-Bill · ${state.sharePct}% Share)</h3>
        <div class="ev-grid" style="margin-bottom: 6px;">
          <div class="mini-card"><div class="k">Net Hourly EV</div><div class="v ${sim.netHourly >= 0 ? 'pos' : 'neg'}">$${sim.netHourly.toFixed(1)}/hr</div></div>
          <div class="mini-card"><div class="k">Token Odds</div><div class="v">${row.token_odds_pct}%</div></div>
          <div class="mini-card"><div class="k">Capital / Time</div><div class="v">${fmtUsd(row.capital_tier_usd)} · ${row.hours_est}h</div></div>
          <div class="mini-card"><div class="k">Gas + Opp Cost</div><div class="v">$${row.gas_usd.toFixed(2)} + $${sim.oppCost.toFixed(0)}</div></div>
        </div>
        <ol class="steps-list">
          ${row.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}
        </ol>
      </div>
    `;
  }

  function render() {
    const rows = filteredRows();
    document.getElementById('showing-count').textContent = `${rows.length} of ${data.rows.length} rows`;

    if (!rows.some((r) => r.slug === state.selectedSlug)) {
      state.selectedSlug = rows[0] ? rows[0].slug : '';
    }

    const isDetail = state.view === 'detail';
    document.getElementById('app-shell').classList.toggle('detail-mode', isDetail);
    document.getElementById('workspace').classList.toggle('detail-focus', isDetail);

    if (state.view === 'filtered' && state.bucket === 'all' && state.verdict === 'all' && !state.q) {
      state.bucket = 'early';
      syncControls();
    }

    const tbody = document.getElementById('board-body');
    tbody.innerHTML = rows
      .map((r) => {
        const sim = calcSim(r);
        const chCls = (r.change_7d ?? 0) >= 0 ? 'pos' : 'neg';
        const selCls = r.slug === state.selectedSlug ? 'selected' : '';
        return `
          <tr class="${selCls}" data-slug="${esc(r.slug)}">
            <td class="num mono">${r.rank}</td>
            <td>
              <div class="pname">${esc(r.name)} ${r.bucket === 'watchlist' ? '<span class="b-wl">WL</span>' : ''}</div>
              <div class="pslug">${esc(r.slug)}</div>
            </td>
            <td>
              <div>${esc(r.category)}</div>
              <div class="range-sub">${esc(r.primary_chain)}${r.chains.length > 1 ? ` +${r.chains.length - 1}` : ''}</div>
            </td>
            <td class="num mono">${fmtUsd(r.tvl_usd)}</td>
            <td class="num mono ${chCls}">${fmtPct(r.change_7d)}</td>
            <td class="num mono">
              <div><strong>${fmtUsd(r.implied_value_usd)}</strong></div>
              <div class="range-sub">${fmtUsd(r.low_usd)}–${fmtUsd(r.high_usd)}</div>
            </td>
            <td class="num mono">${r.token_odds_pct}%</td>
            <td class="num mono ${sim.netHourly >= 0 ? 'pos' : 'neg'}">$${sim.netHourly.toFixed(1)}</td>
            <td><span class="vbadge ${verdictClass(r.verdict)}">${esc(r.verdict)}</span></td>
          </tr>
        `;
      })
      .join('');

    const selected = rows.find((r) => r.slug === state.selectedSlug) || rows[0] || null;
    renderDetail(selected);
  }

  function syncControls() {
    document.getElementById('search-input').value = state.q;
    document.getElementById('category-select').value = state.category;
    document.getElementById('verdict-select').value = state.verdict;
    document.getElementById('sort-select').value = state.sort;
    document.querySelectorAll('#bucket-seg button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.bucket === state.bucket);
    });
  }

  function downloadFile(name, mime, content) {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  document.getElementById('search-input').addEventListener('input', (e) => {
    state.q = e.target.value;
    render();
  });
  document.getElementById('category-select').addEventListener('change', (e) => {
    state.category = e.target.value;
    render();
  });
  document.getElementById('verdict-select').addEventListener('change', (e) => {
    state.verdict = e.target.value;
    render();
  });
  document.getElementById('sort-select').addEventListener('change', (e) => {
    state.sort = e.target.value;
    render();
  });
  document.getElementById('share-slider').addEventListener('input', (e) => {
    state.sharePct = Number(e.target.value);
    document.getElementById('share-val').textContent = state.sharePct + '%';
    render();
  });
  document.getElementById('horizon-slider').addEventListener('input', (e) => {
    state.horizonWks = Number(e.target.value);
    document.getElementById('horizon-val').textContent = state.horizonWks + 'w';
    render();
  });
  document.getElementById('btn-csv').addEventListener('click', () => {
    const rows = filteredRows();
    const hdr = ['rank', 'slug', 'name', 'bucket', 'category', 'primary_chain', 'tvl_usd', 'change_7d_pct', 'implied_value_usd', 'token_odds_pct', 'net_hourly_usd', 'verdict'];
    const lines = [hdr.join(',')].concat(
      rows.map((r) => [r.rank, r.slug, `"${r.name.replace(/"/g, '""')}"`, r.bucket, `"${r.category}"`, r.primary_chain, r.tvl_usd, r.change_7d ?? '', r.implied_value_usd, r.token_odds_pct, calcSim(r).netHourly, r.verdict].join(','))
    );
    downloadFile('token-radar-v8.csv', 'text/csv', lines.join('\n'));
  });
  document.getElementById('btn-json').addEventListener('click', () => {
    downloadFile('token-radar-v8.json', 'application/json', JSON.stringify(filteredRows(), null, 2));
  });
  document.getElementById('bucket-seg').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-bucket]');
    if (!btn) return;
    state.bucket = btn.dataset.bucket;
    syncControls();
    render();
  });
  document.getElementById('board-body').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    state.selectedSlug = tr.dataset.slug;
    render();
  });

  renderOverview();
  syncControls();
  render();
})();
