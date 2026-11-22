const CLASS_EMOJI = {
  warrior: '⚔️', paladin: '🛡️', hunter: '🏹', rogue: '🗡️',
  priest: '✨', shaman: '⚡', mage: '🔮', warlock: '💀',
  monk: '🥋', druid: '🌿', demonhunter: '👁️', deathknight: '❄️', evoker: '🐉'
};

function rioColor(score, max) {
  const pct = score / max;
  if (pct >= 0.9) return '#ff8000';
  if (pct >= 0.7) return '#a335ee';
  if (pct >= 0.5) return '#0070ff';
  if (pct >= 0.3) return '#1eff00';
  return '#9d9d9d';
}

function bossDots(total, normal, heroic, mythic) {
  return Array.from({ length: total }, (_, i) => {
    let cls = '';
    if (i < mythic) cls = 'mythic';
    else if (i < heroic) cls = 'heroic';
    else if (i < normal) cls = 'normal';
    return `<span class="boss-dot ${cls}" title="${cls || 'not killed'}"></span>`;
  }).join('');
}

function buildCard(c) {
  const classKey = c.class.replace(/\s/g, '').toLowerCase();
  const portrait = c.portrait
    ? `<img class="card-portrait" src="${c.portrait}" alt="${c.name}" loading="lazy">`
    : `<div class="card-portrait-placeholder">${CLASS_EMOJI[classKey] || '⚔️'}</div>`;

  const rio = c.raiderIO;
  const rioCol = rioColor(rio.score, rio.maxScore);
  const rioPct = Math.min(100, (rio.score / rio.maxScore) * 100).toFixed(1);

  const statKeys = Object.keys(c.stats);
  const statLabels = { intellect: 'Int', strength: 'Str', agility: 'Agi', stamina: 'Sta',
    haste: 'Haste', crit: 'Crit', mastery: 'Mastery', versatility: 'Vers' };
  const statsHtml = statKeys.slice(0, 4).map(k => {
    const v = c.stats[k];
    const display = v > 999 ? (v / 1000).toFixed(1) + 'k' : (Number.isInteger(v) ? v : v.toFixed(1) + '%');
    return `<div class="stat-cell"><div class="stat-value">${display}</div><div class="stat-label">${statLabels[k] || k}</div></div>`;
  }).join('');

  const gearHtml = c.gear.map(g =>
    `<div class="gear-slot">
      <div class="gear-slot-name">${g.slot}</div>
      <div class="gear-slot-item q-${g.quality}" title="${g.name} (${g.ilvl})">${g.name}</div>
    </div>`
  ).join('');

  const raidsHtml = c.raidProgress.map(r =>
    `<div class="raid-row">
      <span class="raid-name">${r.name}</span>
      <div class="raid-prog">${bossDots(r.bosses, r.normal, r.heroic, r.mythic)}</div>
    </div>`
  ).join('');

  return `
<div class="card class-${classKey}">
  <div class="card-class-bar"></div>
  <div class="card-header">
    ${portrait}
    <div class="card-identity">
      <div class="card-name">${c.name}</div>
      ${c.title ? `<div class="card-title">${c.title}</div>` : ''}
      <div class="card-class-spec">${c.spec} ${c.class.charAt(0).toUpperCase() + c.class.slice(1)}</div>
      <div class="card-realm">${c.race} · ${c.realm}-${c.region.toUpperCase()} · Lv ${c.level}</div>
    </div>
    <div>
      <div class="card-ilvl">${c.itemLevel}</div>
      <div class="card-ilvl-label">Item Level</div>
    </div>
  </div>

  <div class="card-stats">${statsHtml}</div>

  <div class="rio-row">
    <span class="rio-label">Raider.IO</span>
    <span class="rio-score" style="color:${rioCol}">${rio.score.toLocaleString()}</span>
    <div class="rio-bar-wrap">
      <div class="rio-bar" style="width:${rioPct}%;background:${rioCol}"></div>
    </div>
  </div>

  <div class="card-gear">
    <div class="gear-heading">⚔ Equipment</div>
    <div class="gear-grid">${gearHtml}</div>
  </div>

  <div class="card-raids">
    <div class="raid-heading">⚔ Raid Progress — <span style="color:#33a133">■</span> N <span style="color:#2277ff">■</span> H <span style="color:#d4af37">■</span> M</div>
    ${raidsHtml}
  </div>

  <div class="card-footer">
    <span class="ach-pts">🏆 ${c.achievementPoints.toLocaleString()} pts</span>
    <span>Last updated ${new Date().toLocaleDateString()}</span>
  </div>
</div>`;
}

async function init() {
  const board = document.getElementById('board');
  try {
    const res = await fetch('data/characters.json');
    if (!res.ok) throw new Error(res.statusText);
    const data = await res.json();

    board.innerHTML = data.characters.map(buildCard).join('');

    const lu = document.getElementById('last-updated');
    if (lu) lu.textContent = `Data as of ${new Date(data.lastUpdated).toLocaleString()}`;
  } catch (e) {
    board.innerHTML = `<div class="board-message">Could not load character data.<br><small>${e.message}</small></div>`;
  }
}

init();
