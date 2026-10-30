// Viking MUD — Property relation graph for Wizard Dashboard
// "A sets B" means using A also sets B. Arrows point from the specific property
// to the more general one it sets, so the graph reads left (specific) → right (general).
(function () {
  'use strict';

  const DEEP_PREFIX = 'proptree';
  const TYPE_ORDER  = ['Objects', 'Rooms', 'Livings', 'Monsters', 'Players', 'Wizards'];
  const SVG_NS      = 'http://www.w3.org/2000/svg';

  // Layout metrics
  const NODE_H = 22, ROW = 32, COL_GAP = 90, PAD = 20, CHAR_W = 7.3, NODE_PAD = 30;

  let props    = {};   // name → property
  let children = {};   // name → [names that set it]
  let parents  = {};   // name → [names it sets]
  let comps    = [];   // [{id, names, label}] connected groups, largest first
  let compOf   = {};   // name → comp index

  let graph    = null; // layout of the shown component
  let compIdx  = 0;
  let zoom     = 1;
  let selected = null;

  let svgEl, wrapEl, detailEl, filterEl, chipsEl;

  function svg(tag, attrs, text) {
    const el = document.createElementNS(SVG_NS, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => el.setAttribute(k, v));
    if (text != null) el.textContent = text;
    return el;
  }

  // ── Data ────────────────────────────────────────────────────────────────────
  function buildData() {
    props = {};
    window.devdash.getAllProps().forEach(p => { props[p.name] = p; });

    const kids = {}, pars = {};
    const link = (child, parent) => {
      if (!props[child] || !props[parent] || child === parent) return;
      (kids[parent] = kids[parent] || new Set()).add(child);
      (pars[child]  = pars[child]  || new Set()).add(parent);
    };
    Object.values(props).forEach(p => {
      (p.sets   || []).forEach(s => link(p.name, s));
      (p.set_by || []).forEach(s => link(s, p.name));
    });
    children = {}; parents = {};
    Object.keys(kids).forEach(k => { children[k] = [...kids[k]].sort(); });
    Object.keys(pars).forEach(k => { parents[k]  = [...pars[k]].sort(); });

    // Connected components over the undirected relation graph
    const seen = new Set();
    comps = [];
    Object.keys(props).filter(hasRelations).sort().forEach(n => {
      if (seen.has(n)) return;
      const names = [], stack = [n];
      seen.add(n);
      while (stack.length) {
        const cur = stack.pop();
        names.push(cur);
        [...(children[cur] || []), ...(parents[cur] || [])].forEach(o => {
          if (!seen.has(o)) { seen.add(o); stack.push(o); }
        });
      }
      comps.push({ names });
    });
    comps.sort((a, b) => b.names.length - a.names.length);
    comps.forEach((c, i) => {
      const top = c.names.filter(n => !parents[n])
        .sort((a, b) => reach(b, children).size - reach(a, children).size || a.localeCompare(b))[0];
      c.label = top || c.names[0];
      c.names.forEach(n => { compOf[n] = i; });
    });
  }

  function hasRelations(name) {
    return !!(children[name] || parents[name]);
  }

  // All nodes reachable from `name` through `edges` (children = down, parents = up)
  function reach(name, edges) {
    const out = new Set(), stack = [name];
    while (stack.length) {
      (edges[stack.pop()] || []).forEach(n => {
        if (!out.has(n)) { out.add(n); stack.push(n); }
      });
    }
    return out;
  }

  // ── Layout: layered, longest path from the roots, barycenter ordering ────────
  function layout(comp) {
    const names = comp.names;
    const depth = {};
    const visiting = new Set();
    const depthOf = n => {
      if (depth[n] != null) return depth[n];
      if (visiting.has(n)) return 0;   // cycle guard
      visiting.add(n);
      depth[n] = Math.max(-1, ...(parents[n] || []).map(depthOf)) + 1;
      visiting.delete(n);
      return depth[n];
    };
    names.forEach(depthOf);

    const maxDepth = Math.max(...names.map(n => depth[n]));
    const layers = [];   // layers[0] is the left-most (most specific) column
    for (let i = 0; i <= maxDepth; i++) layers.push([]);
    names.slice().sort().forEach(n => layers[maxDepth - depth[n]].push(n));

    const nodes = {};
    names.forEach(n => {
      nodes[n] = { name: n, w: Math.ceil(n.length * CHAR_W + NODE_PAD), h: NODE_H, y: 0, x: 0 };
    });

    const assignY = () => layers.forEach(layer => {
      layer.forEach((n, i) => { nodes[n].y = (i - (layer.length - 1) / 2) * ROW; });
    });
    assignY();

    const bary = n => {
      const nb = [...(children[n] || []), ...(parents[n] || [])].filter(o => nodes[o]);
      return nb.length ? nb.reduce((s, o) => s + nodes[o].y, 0) / nb.length : nodes[n].y;
    };
    for (let it = 0; it < 8; it++) {
      const order = it % 2 ? layers.slice().reverse() : layers;
      order.forEach(layer => {
        const keys = {};
        layer.forEach(n => { keys[n] = bary(n); });
        layer.sort((a, b) => keys[a] - keys[b] || a.localeCompare(b));
        layer.forEach((n, i) => { nodes[n].y = (i - (layer.length - 1) / 2) * ROW; });
      });
    }

    // Columns: width of the widest node per layer
    let x = PAD;
    layers.forEach(layer => {
      const colW = Math.max(...layer.map(n => nodes[n].w));
      layer.forEach(n => { nodes[n].x = x; nodes[n].colW = colW; });
      x += colW + COL_GAP;
    });
    const width = x - COL_GAP + PAD;

    const ys = names.map(n => nodes[n].y);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const shift = PAD + NODE_H / 2 - minY;
    names.forEach(n => { nodes[n].y += shift; });
    const height = maxY - minY + NODE_H + PAD * 2;

    const edges = [];
    names.forEach(c => (parents[c] || []).forEach(p => { if (nodes[p]) edges.push({ from: c, to: p }); }));
    return { nodes, edges, width, height };
  }

  // ── Drawing ─────────────────────────────────────────────────────────────────
  function drawGraph() {
    const comp = comps[compIdx];
    graph = layout(comp);
    svgEl.textContent = '';

    const defs = svg('defs');
    const marker = svg('marker', {
      id: 'pg-arrow', viewBox: '0 0 10 10', refX: '9', refY: '5',
      markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse',
    });
    marker.appendChild(svg('path', { d: 'M0,0 L10,5 L0,10 z', class: 'pg-arrow' }));
    defs.appendChild(marker);
    svgEl.appendChild(defs);

    const edgeLayer = svg('g', { class: 'pg-edges' });
    const nodeLayer = svg('g', { class: 'pg-nodes' });
    svgEl.append(edgeLayer, nodeLayer);

    graph.edges.forEach(e => {
      const a = graph.nodes[e.from], b = graph.nodes[e.to];
      const x1 = a.x + a.w, y1 = a.y;
      const x2 = b.x,       y2 = b.y;
      const dx = Math.max(40, (x2 - x1) / 2);
      e.el = svg('path', {
        class: 'pg-edge',
        d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2 - 1},${y2}`,
        'marker-end': 'url(#pg-arrow)',
      });
      e.el.appendChild(svg('title', {}, `${e.from} sets ${e.to}`));
      edgeLayer.appendChild(e.el);
    });

    Object.values(graph.nodes).forEach(n => {
      const p = props[n.name];
      const g = svg('g', {
        class: 'pg-node', tabindex: '0', role: 'button',
        'data-name': n.name, 'aria-label': n.name,
        transform: `translate(${n.x},${n.y - n.h / 2})`,
      });
      g.appendChild(svg('rect', { class: 'pg-box', width: n.w, height: n.h, rx: '4' }));
      (p.type || []).slice(0, 3).forEach((t, i) => {
        g.appendChild(svg('circle', { class: 'pg-dot', 'data-type': t, cx: 11 + i * 0, cy: 5 + i * 6 + (p.type.length === 1 ? 6 : 0), r: '2.6' }));
      });
      g.appendChild(svg('text', { class: 'pg-text', x: '22', y: String(n.h / 2 + 4) }, n.name));
      g.appendChild(svg('title', {}, (p.description || '').trim().split('\n')[0] || n.name));
      n.el = g;
      nodeLayer.appendChild(g);
    });

    applyZoom();
    chipsEl.querySelectorAll('.pg-chip').forEach((c, i) => c.classList.toggle('pg-chip-on', i === compIdx));
    applyHighlight();
  }

  function applyZoom() {
    svgEl.setAttribute('viewBox', `0 0 ${graph.width} ${graph.height}`);
    svgEl.setAttribute('width', String(Math.round(graph.width * zoom)));
    svgEl.setAttribute('height', String(Math.round(graph.height * zoom)));
  }

  // Selecting a node keeps its ancestors (what it sets) and descendants (what sets it) lit
  function applyHighlight() {
    const q = (filterEl.value || '').trim().toLowerCase();
    const matches = q ? Object.keys(graph.nodes).filter(n => n.toLowerCase().includes(q)) : [];
    const matchSet = new Set(matches);

    let up = null, down = null;
    if (selected && graph.nodes[selected]) {
      up = reach(selected, parents);
      down = reach(selected, children);
    }
    const lit = n => !up || n === selected || up.has(n) || down.has(n);

    Object.values(graph.nodes).forEach(n => {
      const g = n.el;
      g.classList.toggle('pg-sel', n.name === selected);
      g.classList.toggle('pg-dim', !lit(n.name));
      g.classList.toggle('pg-match', matchSet.has(n.name));
      g.setAttribute('aria-pressed', String(n.name === selected));
    });
    graph.edges.forEach(e => {
      const inUp   = up && (e.from === selected || up.has(e.from)) && up.has(e.to);
      const inDown = down && (e.to === selected || down.has(e.to)) && (down.has(e.from));
      const on = !up || inUp || inDown;
      e.el.classList.toggle('pg-dim', !on);
      e.el.classList.toggle('pg-edge-on', !!up && on);
    });
  }

  // ── Selection / details ─────────────────────────────────────────────────────
  function select(name, scroll) {
    const esc = window.devdash.esc;
    const p = props[name];
    if (!p) return;
    if (compOf[name] !== compIdx) { compIdx = compOf[name]; drawGraph(); }
    selected = name;
    history.replaceState(null, '', '?p=' + encodeURIComponent(DEEP_PREFIX + '/' + name));

    const refs = list => list.map(n =>
      `<button class="prop-ref" type="button" data-goto="${esc(n)}">${esc(n)}</button>`
    ).join('');
    const desc = (p.description || '').trim().split('\n')[0];
    const ps = parents[name] || [], cs = children[name] || [];

    detailEl.innerHTML =
      `<div class="pt-detail-head">` +
        `<span class="pt-detail-name">${esc(name)}</span>` +
        `<span class="pt-detail-types">${(p.type || []).map(t => `<span class="pt-type"><span class="pt-dot" data-type="${esc(t)}"></span>${esc(t)}</span>`).join('')}</span>` +
        `<button class="pt-open" type="button" data-open="${esc(name)}">Open page ↗</button>` +
      `</div>` +
      (desc ? `<div class="pt-detail-desc">${esc(desc)}</div>` : '') +
      (ps.length ? `<div class="prop-rel"><span class="prop-rel-label">Sets when used</span><span class="prop-rel-list">${refs(ps)}</span></div>` : '') +
      (cs.length ? `<div class="prop-rel"><span class="prop-rel-label">Set by</span><span class="prop-rel-list">${refs(cs)}</span></div>` : '');

    detailEl.querySelectorAll('[data-goto]').forEach(b =>
      b.addEventListener('click', () => select(b.dataset.goto, true)));
    detailEl.querySelector('[data-open]').addEventListener('click', () =>
      window.devdash.openProperty(name));

    applyHighlight();
    if (scroll) centerOn(name);
  }

  function centerOn(name) {
    const n = graph.nodes[name];
    if (n) n.el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  }

  function setZoom(z) {
    zoom = Math.min(2.5, Math.max(0.4, z));
    applyZoom();
  }

  function fitZoom() {
    zoom = Math.min(1, (wrapEl.clientWidth - 4) / graph.width);
    applyZoom();
  }

  function showComp(i) {
    compIdx = i;
    selected = null;
    detailEl.innerHTML = `<span class="pt-hint">Click a property to light up what it sets and what sets it.</span>`;
    drawGraph();
    wrapEl.scrollLeft = 0;
    fitZoom();
  }

  // ── Events ──────────────────────────────────────────────────────────────────
  function onGraphClick(e) {
    const g = e.target.closest('.pg-node');
    if (g) { select(g.dataset.name); return; }
    if (selected) { selected = null; applyHighlight(); }
  }

  function onGraphKey(e) {
    const g = e.target.closest('.pg-node');
    if (!g) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      select(g.dataset.name);
    }
  }

  function onFilter() {
    const q = filterEl.value.trim().toLowerCase();
    const status = document.getElementById('pg-status');
    if (!q) { status.textContent = ''; applyHighlight(); return; }
    const all = Object.keys(props).filter(n => hasRelations(n) && n.toLowerCase().includes(q));
    status.textContent = `${all.length} match${all.length === 1 ? '' : 'es'}`;
    if (all.length && !all.some(n => compOf[n] === compIdx)) {
      compIdx = compOf[all[0]];
      selected = null;
      drawGraph();
      fitZoom();
    }
    applyHighlight();
  }

  // ── View ────────────────────────────────────────────────────────────────────
  function show(focusName) {
    const api = window.devdash;
    buildData();
    api.revealViewer(DEEP_PREFIX + (focusName ? '/' + focusName : ''), 'properties/relation graph');
    document.querySelectorAll('.devdash-left [data-path="proptree"]')
      .forEach(e => e.classList.add('devdash-active'));

    const esc = api.esc;
    const body = document.getElementById('devdash-viewer-body');
    body.innerHTML =
      `<div class="pt-view">` +
        `<div class="prop-eyebrow">Property Map</div>` +
        `<h2 class="prop-name">Relation graph</h2>` +
        `<p class="pt-intro">Using a property can also set others. Arrows point from a property to the ones it also sets, ` +
          `so specific properties sit on the left and general ones on the right. Pick a group below, then click a property.</p>` +
        `<div class="pg-chips" id="pg-chips" role="group" aria-label="Property groups">` +
          comps.map((c, i) =>
            `<button type="button" class="pg-chip" data-comp="${i}">${esc(c.label)}<span class="pg-chip-n">${c.names.length}</span></button>`
          ).join('') +
        `</div>` +
        `<div class="pt-toolbar">` +
          `<input type="search" id="pg-filter" class="pt-filter" placeholder="Find property…" autocomplete="off" spellcheck="false" aria-label="Find property in graph">` +
          `<button type="button" class="pt-btn" id="pg-zoom-out" aria-label="Zoom out">−</button>` +
          `<button type="button" class="pt-btn" id="pg-zoom-fit">Fit</button>` +
          `<button type="button" class="pt-btn" id="pg-zoom-in" aria-label="Zoom in">+</button>` +
          `<span class="pt-status" id="pg-status" aria-live="polite"></span>` +
        `</div>` +
        `<div class="pt-legend">${TYPE_ORDER.map(t => `<span class="pt-type"><span class="pt-dot" data-type="${t}"></span>${t}</span>`).join('')}</div>` +
        `<div class="pt-detail" id="pg-detail" aria-live="polite"></div>` +
        `<div class="pg-wrap" id="pg-wrap"><svg id="pg-svg" class="pg-svg" role="group" aria-label="Property relation graph"></svg></div>` +
      `</div>`;

    svgEl    = document.getElementById('pg-svg');
    wrapEl   = document.getElementById('pg-wrap');
    detailEl = document.getElementById('pg-detail');
    filterEl = document.getElementById('pg-filter');
    chipsEl  = document.getElementById('pg-chips');

    svgEl.addEventListener('click', onGraphClick);
    svgEl.addEventListener('keydown', onGraphKey);
    chipsEl.querySelectorAll('.pg-chip').forEach(b =>
      b.addEventListener('click', () => showComp(Number(b.dataset.comp))));
    filterEl.addEventListener('input', onFilter);
    filterEl.addEventListener('keydown', e => {
      if (e.key === 'Escape') { filterEl.value = ''; onFilter(); e.stopPropagation(); }
      if (e.key === 'Enter') {
        const q = filterEl.value.trim().toLowerCase();
        const hit = q && Object.keys(graph.nodes).sort().find(n => n.toLowerCase().includes(q));
        if (hit) select(hit, true);
      }
    });
    document.getElementById('pg-zoom-in').addEventListener('click', () => setZoom(zoom * 1.25));
    document.getElementById('pg-zoom-out').addEventListener('click', () => setZoom(zoom / 1.25));
    document.getElementById('pg-zoom-fit').addEventListener('click', fitZoom);

    showComp(focusName && compOf[focusName] != null ? compOf[focusName] : 0);
    if (focusName && props[focusName]) {
      if (hasRelations(focusName)) select(focusName, true);
      else {
        history.replaceState(null, '', '?p=' + encodeURIComponent(DEEP_PREFIX + '/' + focusName));
        detailEl.innerHTML =
          `<div class="pt-detail-head"><span class="pt-detail-name">${esc(focusName)}</span>` +
          `<button class="pt-open" type="button" data-open="${esc(focusName)}">Open page ↗</button></div>` +
          `<div class="pt-detail-desc">This property has no relations — it neither sets nor is set by other properties, so it is not part of the graph.</div>`;
        detailEl.querySelector('[data-open]').addEventListener('click', () => window.devdash.openProperty(focusName));
      }
    }
  }

  // ── Left panel entry ────────────────────────────────────────────────────────
  function buildLeftEntry() {
    const btn = document.createElement('button');
    btn.className = 'devdash-file pt-left-entry';
    btn.setAttribute('type', 'button');
    btn.dataset.path = DEEP_PREFIX;
    btn.textContent = '⑂ property relation graph';
    btn.addEventListener('click', () => show());
    return btn;
  }

  async function init() {
    await window.devdash.ready;
    buildData();
    window.devdashProptree = { show, hasRelations };
    window.devdash.addToSearch([{ path: DEEP_PREFIX, name: 'property relation graph', section: 'properties' }]);
    window.devdash.appendTreeBranch(buildLeftEntry());
  }

  // Expose early so the deep-link router can reach us once the index is built
  window.devdashProptree = {
    show: name => window.devdash.ready.then(() => show(name)),
    hasRelations: () => false,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
