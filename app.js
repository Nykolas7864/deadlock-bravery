/* ── State ──────────────────────────────────────────────────────────── */
let selectedHero = null;          // user-locked hero name (null = randomize)
let activeTiers  = new Set([1, 2, 3, 4]);
let balancedMode = false;
let heroImageMap = {};            // { normalizedName: { small, card } }
let itemImageMap = {};            // { normalizedName: imageUrl }
let activeBuild  = [];            // items currently displayed
let activeHero   = null;          // hero currently displayed

/* ── DOM refs ───────────────────────────────────────────────────────── */
const heroGrid       = document.getElementById('hero-grid');
const itemGrid       = document.getElementById('item-grid');
const buildSection   = document.getElementById('build-section');
const buildHeroName  = document.getElementById('build-hero-name');
const buildHeroLabel = document.getElementById('build-hero-label');
const buildHeroImg   = document.getElementById('build-hero-img');
const buildItemHint  = document.getElementById('build-item-hint');
const btnRandomize   = document.getElementById('btn-randomize');
const btnReset       = document.getElementById('btn-reset');
const btnCopy        = document.getElementById('btn-copy');
const btnModeRandom  = document.getElementById('btn-mode-random');
const btnModeBalanced= document.getElementById('btn-mode-balanced');
const loadingIndicator = document.getElementById('loading-indicator');

/* ── Utility ────────────────────────────────────────────────────────── */
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// Normalise a string for loose matching (lowercase, strip punctuation/spaces)
function normalise(str) {
  return str.toLowerCase().replace(/[-_'''\s]/g, '').replace(/[^a-z0-9]/g, '');
}

/* ── Image API ──────────────────────────────────────────────────────── */
async function loadImages() {
  try {
    const [heroRes, itemRes] = await Promise.all([
      fetch('https://assets.deadlock-api.com/v2/heroes'),
      fetch('https://assets.deadlock-api.com/v2/items'),
    ]);

    if (heroRes.ok) {
      const heroes = await heroRes.json();
      heroes.forEach(h => {
        if (!h.name || !h.images) return;
        const key = normalise(h.name);
        heroImageMap[key] = {
          small: h.images.icon_image_small || h.images.icon_image_small_webp || null,
          card:  h.images.icon_hero_card   || h.images.icon_hero_card_webp   || null,
        };
      });
    }

    if (itemRes.ok) {
      const items = await itemRes.json();
      items.forEach(it => {
        if (!it.image) return;
        // API items use internal class names; strip common prefixes then normalise
        const rawName = (it.name || it.class_name || '').replace(/^citadel_upgrade_/, '');
        const key = normalise(rawName);
        if (key && !itemImageMap[key]) {
          itemImageMap[key] = it.image;
        }
      });
    }
  } catch (_) {
    // Silently fall back to text-only mode — no error shown to user
  }
}

function getHeroImage(heroName) {
  return heroImageMap[normalise(heroName)] || null;
}

function getItemImage(itemName) {
  return itemImageMap[normalise(itemName)] || null;
}

/* ── Hero grid ──────────────────────────────────────────────────────── */
function buildHeroGrid() {
  heroGrid.innerHTML = '';
  HEROES.forEach(name => {
    const card = document.createElement('div');
    card.className = 'hero-card';
    card.dataset.hero = name;

    const imgs = getHeroImage(name);
    if (imgs && imgs.small) {
      const img = document.createElement('img');
      img.className = 'hero-card-img';
      img.src = imgs.small;
      img.alt = name;
      img.loading = 'lazy';
      img.onerror = () => img.remove();
      card.appendChild(img);
    } else {
      card.classList.add('text-only');
    }

    const nameEl = document.createElement('div');
    nameEl.className = 'hero-card-name';
    nameEl.textContent = name;
    card.appendChild(nameEl);

    card.addEventListener('click', () => toggleHero(name, card));
    heroGrid.appendChild(card);
  });
}

/* ── Hero selection ─────────────────────────────────────────────────── */
function toggleHero(name, card) {
  if (selectedHero === name) {
    selectedHero = null;
    card.classList.remove('selected');
  } else {
    heroGrid.querySelector('.selected')?.classList.remove('selected');
    selectedHero = name;
    card.classList.add('selected');
  }
}

/* ── Item pool ──────────────────────────────────────────────────────── */
function getFilteredPool() {
  return ITEMS.filter(i => activeTiers.has(i.tier));
}

/* ── Randomize ──────────────────────────────────────────────────────── */
function randomize() {
  const hero = selectedHero || pickRandom(HEROES);
  const pool = getFilteredPool();
  let chosen;

  if (balancedMode) {
    chosen = pickBalanced(pool);
  } else {
    chosen = shuffle(pool).slice(0, 12);
  }

  activeBuild = chosen;
  activeHero  = hero;
  renderBuild(hero, chosen);
}

function pickBalanced(pool) {
  const byCat = { weapon: [], vitality: [], spirit: [] };
  pool.forEach(i => byCat[i.category]?.push(i));

  let weapon   = shuffle(byCat.weapon).slice(0, 4);
  let vitality = shuffle(byCat.vitality).slice(0, 4);
  let spirit   = shuffle(byCat.spirit).slice(0, 4);

  // If any category is short, fill remaining slots from others
  const total = weapon.length + vitality.length + spirit.length;
  if (total < 12) {
    const used = new Set([...weapon, ...vitality, ...spirit].map(i => i.name));
    const extra = shuffle(pool.filter(i => !used.has(i.name))).slice(0, 12 - total);
    return shuffle([...weapon, ...vitality, ...spirit, ...extra]);
  }

  return shuffle([...weapon, ...vitality, ...spirit]);
}

/* ── Re-roll single item ────────────────────────────────────────────── */
function rerollItem(index) {
  const usedNames = new Set(activeBuild.map(i => i.name));
  let pool = getFilteredPool().filter(i => !usedNames.has(i.name));

  if (balancedMode) {
    const cat = activeBuild[index].category;
    pool = pool.filter(i => i.category === cat);
  }

  if (pool.length === 0) return;

  const newBuild = [...activeBuild];
  newBuild[index] = pickRandom(pool);
  activeBuild = newBuild;
  renderBuild(activeHero, activeBuild, index);
}

/* ── Render build ───────────────────────────────────────────────────── */
function renderBuild(hero, items, rerolledIndex = -1) {
  // Hero header
  buildHeroName.textContent  = hero;
  buildHeroLabel.textContent = selectedHero ? 'HERO — LOCKED' : 'HERO — RANDOM';

  const heroImgs = getHeroImage(hero);
  if (heroImgs && heroImgs.card) {
    buildHeroImg.src    = heroImgs.card;
    buildHeroImg.alt    = hero;
    buildHeroImg.hidden = false;
  } else {
    buildHeroImg.hidden = true;
  }

  // Item count hint
  const hint = balancedMode ? '(4 Weapon · 4 Vitality · 4 Spirit)' : `(${items.length} random items)`;
  buildItemHint.textContent = hint;

  // Item cards
  itemGrid.innerHTML = '';
  items.forEach((item, i) => {
    const card = document.createElement('div');
    card.className = 'item-card' + (i === rerolledIndex ? ' rerolled' : '');
    card.dataset.cat = item.category;

    // Re-roll button
    const rerollBtn = document.createElement('button');
    rerollBtn.className = 'btn-reroll';
    rerollBtn.title = 'Re-roll this item';
    rerollBtn.textContent = '⟳';
    rerollBtn.addEventListener('click', () => rerollItem(i));
    card.appendChild(rerollBtn);

    // Icon + name row
    const body = document.createElement('div');
    body.className = 'item-card-body';

    const imgUrl = getItemImage(item.name);
    if (imgUrl) {
      const img = document.createElement('img');
      img.className = 'item-icon';
      img.src = imgUrl;
      img.alt = item.name;
      img.loading = 'lazy';
      img.onerror = () => img.replaceWith(makeBadge(item));
      body.appendChild(img);
    } else {
      body.appendChild(makeBadge(item));
    }

    const nameEl = document.createElement('div');
    nameEl.className = 'item-card-name';
    nameEl.textContent = item.name;
    body.appendChild(nameEl);
    card.appendChild(body);

    // Tags
    const tags = document.createElement('div');
    tags.className = 'item-card-tags';

    const catTag = document.createElement('span');
    catTag.className = `tag tag-${item.category}`;
    catTag.textContent = capitalize(item.category);
    tags.appendChild(catTag);

    const tierTag = document.createElement('span');
    tierTag.className = `tag tag-t${item.tier}`;
    tierTag.textContent = `T${item.tier}`;
    tags.appendChild(tierTag);

    card.appendChild(tags);
    itemGrid.appendChild(card);
  });

  buildSection.hidden = false;
  if (rerolledIndex === -1) {
    buildSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Reset copy button
  btnCopy.textContent = '⧉ Copy Build';
  btnCopy.classList.remove('copied');
}

function makeBadge(item) {
  const badge = document.createElement('div');
  badge.className = `item-icon-badge ${item.category}`;
  badge.textContent = item.name.charAt(0).toUpperCase();
  return badge;
}

/* ── Copy build ─────────────────────────────────────────────────────── */
function copyBuild() {
  const itemList = activeBuild.map(i => `${i.name} (T${i.tier} ${capitalize(i.category)})`).join(', ');
  const text = `[Deadlock Bravery] Hero: ${activeHero}\nItems: ${itemList}`;

  const doFallback = () => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  };

  const onSuccess = () => {
    btnCopy.textContent = '✓ Copied!';
    btnCopy.classList.add('copied');
    setTimeout(() => {
      btnCopy.textContent = '⧉ Copy Build';
      btnCopy.classList.remove('copied');
    }, 2000);
  };

  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(onSuccess).catch(() => { doFallback(); onSuccess(); });
  } else {
    doFallback();
    onSuccess();
  }
}

/* ── Reset ──────────────────────────────────────────────────────────── */
function reset() {
  selectedHero = null;
  activeBuild  = [];
  activeHero   = null;
  heroGrid.querySelector('.selected')?.classList.remove('selected');
  buildSection.hidden = true;
  itemGrid.innerHTML  = '';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ── Tier filter buttons ────────────────────────────────────────────── */
document.getElementById('tier-filters').addEventListener('click', e => {
  const btn = e.target.closest('.btn-filter[data-tier]');
  if (!btn) return;
  const tier = parseInt(btn.dataset.tier, 10);

  if (activeTiers.has(tier)) {
    if (activeTiers.size === 1) return;  // don't allow deselecting the last tier
    activeTiers.delete(tier);
    btn.classList.remove('active');
  } else {
    activeTiers.add(tier);
    btn.classList.add('active');
  }
});

/* ── Mode toggle ────────────────────────────────────────────────────── */
btnModeRandom.addEventListener('click', () => {
  balancedMode = false;
  btnModeRandom.classList.add('active');
  btnModeBalanced.classList.remove('active');
});

btnModeBalanced.addEventListener('click', () => {
  balancedMode = true;
  btnModeBalanced.classList.add('active');
  btnModeRandom.classList.remove('active');
});

/* ── Main button listeners ──────────────────────────────────────────── */
btnRandomize.addEventListener('click', randomize);
btnReset.addEventListener('click', reset);
btnCopy.addEventListener('click', copyBuild);

/* ── Helpers ────────────────────────────────────────────────────────── */
function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/* ── Init ───────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', async () => {
  await loadImages();
  loadingIndicator?.remove();
  buildHeroGrid();
});
