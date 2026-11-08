// Viking MUD — Skills reference for Wizard Dashboard
(function () {
  'use strict';

  const SKILLS_URL = 'skills.json';
  const NO_GUILD   = '(none)';

  let skills   = [];     // sorted skill entries
  let skillMap = {};     // name → skill
  let guilds   = [];     // sorted guild ids (+ NO_GUILD if any skill lacks a guild)
  let esc;

  const guildsOf = s => (s.guilds && s.guilds.length ? s.guilds : [NO_GUILD]);

  // ── Routing ─────────────────────────────────────────────────────────────────
  // Paths: skills | skills/<guild> | skill/<name>
  function show(path) {
    if (path.startsWith('skill/')) {
      const s = skillMap[path.slice(6)];
      if (s) { showSkill(s); return; }
    }
    showIndex(path.startsWith('skills/') ? decodeURIComponent(path.slice(7)) : '');
  }

  function isSkillPath(p) {
    return p === 'skills' || p.startsWith('skills/') || p.startsWith('skill/');
  }

  function reveal(path, label) {
    window.devdash.revealViewer(path, label);
    document.querySelectorAll(`[data-path="${CSS.escape(path)}"]`)
      .forEach(e => e.classList.add('devdash-active'));
    return document.getElementById('devdash-viewer-body');
  }

  // ── Index view with guild filter + text search ──────────────────────────────
  function showIndex(guild) {
    if (guild && !guilds.includes(guild)) guild = '';
    const body = reveal(guild ? 'skills/' + guild : 'skills', guild ? 'skills/' + guild : 'skills');

    const options = ['<option value="">All guilds</option>']
      .concat(guilds.map(g => `<option value="${esc(g)}"${g === guild ? ' selected' : ''}>${esc(g)}</option>`))
      .join('');

    body.innerHTML =
      `<div class="prop-view">` +
        `<div class="prop-eyebrow">Skills</div>` +
        `<h2 class="prop-name">${guild ? esc(guild) : 'All skills'}</h2>` +
        `<div class="skill-filter">` +
          `<input type="search" class="skill-filter-input" placeholder="Search skills…" ` +
            `autocomplete="off" spellcheck="false" aria-label="Search skills">` +
          `<select class="skill-filter-guild" aria-label="Filter by guild">${options}</select>` +
          `<span class="skill-filter-count" aria-live="polite"></span>` +
        `</div>` +
        `<div class="prop-type-index skill-list"></div>` +
      `</div>`;

    const input  = body.querySelector('.skill-filter-input');
    const select = body.querySelector('.skill-filter-guild');
    const list   = body.querySelector('.skill-list');
    const count  = body.querySelector('.skill-filter-count');

    function render() {
      const q = input.value.trim().toLowerCase();
      const g = select.value;
      const hits = skills.filter(s =>
        (!g || guildsOf(s).includes(g)) &&
        (!q || s.name.toLowerCase().includes(q) ||
               (s.display_name || '').toLowerCase().includes(q) ||
               guildsOf(s).some(x => x.toLowerCase().includes(q)))
      );
      count.textContent = hits.length + ' / ' + skills.length;
      list.innerHTML = hits.length ? hits.map(s =>
        `<button class="prop-index-item" type="button" data-skill="${esc(s.name)}">` +
          `<span class="pii-name">${esc(s.display_name || s.name)}` +
            `<span class="skill-id">${esc(s.name)}</span></span>` +
          `<span class="pii-desc">max ${esc(s.max_level)} · ${esc(guildsOf(s).join(', '))}</span>` +
        `</button>`).join('') : '<div class="devdash-status">No skills match.</div>';
    }

    input.addEventListener('input', render);
    select.addEventListener('change', () => showIndex(select.value));
    list.addEventListener('click', e => {
      const btn = e.target.closest('[data-skill]');
      if (btn) showSkill(skillMap[btn.dataset.skill]);
    });
    render();
    if (!guild) input.focus();
  }

  // ── Skill detail ────────────────────────────────────────────────────────────
  function showSkill(s) {
    const body = reveal('skill/' + s.name, 'skills/' + s.name);
    const badges = guildsOf(s).map(g =>
      `<button class="prop-type-badge" type="button" data-guild="${esc(g)}">${esc(g)}</button>`
    ).join('');

    body.innerHTML =
      `<div class="prop-view">` +
        `<div class="prop-eyebrow">Skill</div>` +
        `<h2 class="prop-name">${esc(s.display_name || s.name)}</h2>` +
        `<div class="prop-types">${badges}</div>` +
        `<div class="prop-rel"><span class="prop-rel-label">Name</span><code>${esc(s.name)}</code></div>` +
        `<div class="prop-rel"><span class="prop-rel-label">Max level</span><span>${esc(s.max_level)}</span></div>` +
        `<button class="pt-btn skill-back" type="button">← All skills</button>` +
      `</div>`;

    body.querySelectorAll('[data-guild]').forEach(b =>
      b.addEventListener('click', () => showIndex(b.dataset.guild)));
    body.querySelector('.skill-back').addEventListener('click', () => showIndex(''));
  }

  // ── Right panel: guild chips ────────────────────────────────────────────────
  function renderPanel() {
    const el = document.getElementById('devdash-skills-panel');
    if (!el) return;

    const section = el.closest('.devdash-rsec');
    const head    = section && section.querySelector('.devdash-rsec-head');
    if (head) {
      head.classList.add('devdash-rsec-toggle');
      head.setAttribute('role', 'button');
      head.setAttribute('tabindex', '0');
      const arrow = document.createElement('span');
      arrow.className = 'devdash-rsec-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '▶';
      head.appendChild(arrow);
      section.setAttribute('aria-expanded', 'false');
      el.hidden = true;
      const toggle = () => {
        const open = section.getAttribute('aria-expanded') === 'true';
        section.setAttribute('aria-expanded', String(!open));
        el.hidden = open;
      };
      head.addEventListener('click', toggle);
      head.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
      });
    }

    const frag = document.createDocumentFragment();
    const all = document.createElement('button');
    all.className = 'devdash-hook';
    all.type = 'button';
    all.textContent = 'all skills';
    all.addEventListener('click', () => showIndex(''));
    frag.appendChild(all);
    guilds.forEach(g => {
      const btn = document.createElement('button');
      btn.className = 'devdash-hook';
      btn.type = 'button';
      btn.dataset.path = 'skills/' + g;
      btn.textContent = g;
      btn.addEventListener('click', () => showIndex(g));
      frag.appendChild(btn);
    });
    el.appendChild(frag);
  }

  // ── Left panel tree branch: skills → guild → skill ──────────────────────────
  function toggleHead(head, body) {
    head.addEventListener('click', () => {
      const open = head.getAttribute('aria-expanded') === 'true';
      head.setAttribute('aria-expanded', String(!open));
      head.querySelector('.dd-arrow').textContent = open ? '▶' : '▼';
      body.hidden = open;
    });
  }

  function dirEl(name, count, onName) {
    const wrap = document.createElement('div');
    wrap.className = 'devdash-dir';
    const head = document.createElement('button');
    head.className = 'devdash-dir-head';
    head.type = 'button';
    head.setAttribute('aria-expanded', 'false');
    head.innerHTML =
      `<span class="dd-arrow" aria-hidden="true">▶</span>` +
      `<span class="dd-name">${esc(name)}</span>` +
      `<span class="dd-count">${count}</span>`;
    const body = document.createElement('div');
    body.className = 'devdash-dir-body';
    body.hidden = true;
    toggleHead(head, body);
    wrap.append(head, body);
    return { wrap, body };
  }

  function buildBranchEl() {
    const root = dirEl('skills', skills.length);
    guilds.forEach(g => {
      const members = skills.filter(s => guildsOf(s).includes(g));
      const sub = dirEl(g, members.length);
      members.forEach(s => {
        const btn = document.createElement('button');
        btn.className = 'devdash-file';
        btn.type = 'button';
        btn.dataset.path = 'skill/' + s.name;
        btn.textContent = s.display_name || s.name;
        btn.addEventListener('click', () => showSkill(s));
        sub.body.appendChild(btn);
      });
      root.body.appendChild(sub.wrap);
    });
    return root.wrap;
  }

  function processDeepLink() {
    const p = new URLSearchParams(location.search).get('p') || '';
    if (isSkillPath(p)) show(p);
  }

  // ── Bootstrap ───────────────────────────────────────────────────────────────
  async function init() {
    try {
      const r = await fetch(SKILLS_URL);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      skills = (await r.json()).skills || [];
    } catch (e) {
      console.warn('devdash-skills: could not load skills:', e);
      return;
    }

    await window.devdash.ready;
    esc = window.devdash.esc;

    skills.sort((a, b) => (a.display_name || a.name).localeCompare(b.display_name || b.name));
    skills.forEach(s => { skillMap[s.name] = s; });
    const set = new Set();
    skills.forEach(s => guildsOf(s).forEach(g => set.add(g)));
    guilds = [...set].filter(g => g !== NO_GUILD).sort();
    if (set.has(NO_GUILD)) guilds.push(NO_GUILD);

    window.devdashSkills = { show, isSkillPath };

    renderPanel();
    window.devdash.addToSearch(skills.map(s => ({
      path: 'skill/' + s.name,
      name: s.name,
      section: 'skills · ' + guildsOf(s).join(', '),
      keywords: s.display_name || ''
    })));
    window.devdash.appendTreeBranch(buildBranchEl());
    processDeepLink();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
