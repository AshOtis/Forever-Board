/**
 * Fetches WoW character data from Blizzard API + Raider.IO
 * and writes to data/characters.json.
 *
 * Usage:
 *   node fetch-data.mjs
 *
 * Requires .env with BNET_CLIENT_ID and BNET_CLIENT_SECRET.
 */

import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const __dir = path.dirname(fileURLToPath(import.meta.url));

// ── Config ────────────────────────────────────────────────
// Edit this list to add/remove characters.
const CHARACTERS = [
  { name: 'Ashkara',  realm: 'stormrage', region: 'us' },
  { name: 'Vorthak',  realm: 'area-52',   region: 'us' },
];

const CLIENT_ID     = process.env.BNET_CLIENT_ID;
const CLIENT_SECRET = process.env.BNET_CLIENT_SECRET;
// ─────────────────────────────────────────────────────────

async function getBnetToken(region) {
  const res = await fetch(`https://${region}.battle.net/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Authorization': 'Basic ' + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64'),
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new Error(`Token fetch failed: ${res.status} ${await res.text()}`);
  return (await res.json()).access_token;
}

async function fetchCharacter(name, realm, region, token) {
  const slug = realm.toLowerCase().replace(/\s+/g, '-');
  const nameSlug = name.toLowerCase();
  const base = `https://${region}.api.blizzard.com/profile/wow/character/${slug}/${nameSlug}`;
  const ns = `profile-${region}`;
  const loc = 'en_US';
  const auth = `Bearer ${token}`;

  const [profile, equipment, achievements] = await Promise.all([
    fetch(`${base}?namespace=${ns}&locale=${loc}`, { headers: { Authorization: auth } }).then(r => r.json()),
    fetch(`${base}/equipment?namespace=${ns}&locale=${loc}`, { headers: { Authorization: auth } }).then(r => r.json()),
    fetch(`${base}/achievements/statistics?namespace=${ns}&locale=${loc}`, { headers: { Authorization: auth } }).then(r => r.json()),
  ]);

  const SLOT_ORDER = [
    'HEAD','NECK','SHOULDER','BACK','CHEST','WRIST',
    'HANDS','WAIST','LEGS','FEET','FINGER_1','FINGER_2',
    'TRINKET_1','TRINKET_2','MAIN_HAND'
  ];
  const SLOT_NAMES = {
    HEAD:'Head', NECK:'Neck', SHOULDER:'Shoulders', BACK:'Back',
    CHEST:'Chest', WRIST:'Bracers', HANDS:'Hands', WAIST:'Waist',
    LEGS:'Legs', FEET:'Feet', FINGER_1:'Ring 1', FINGER_2:'Ring 2',
    TRINKET_1:'Trinket 1', TRINKET_2:'Trinket 2',
    MAIN_HAND:'Main Hand', OFF_HAND:'Off Hand',
    TWOHWEAPON:'2H Weapon',
  };
  const QUALITY_MAP = { POOR:'poor', COMMON:'common', UNCOMMON:'uncommon',
    RARE:'rare', EPIC:'epic', LEGENDARY:'legendary', ARTIFACT:'artifact' };

  const gearMap = {};
  for (const item of (equipment.equipped_items || [])) {
    gearMap[item.slot.type] = {
      slot: SLOT_NAMES[item.slot.type] || item.slot.name,
      name: item.name,
      quality: QUALITY_MAP[item.quality?.type] || 'common',
      ilvl: item.level?.value ?? 0,
    };
  }
  const gear = SLOT_ORDER.map(s => gearMap[s]).filter(Boolean);

  const stats = profile.statistics;
  const primaryStat = profile.character_class?.name?.toLowerCase() === 'hunter' ||
    profile.character_class?.name?.toLowerCase() === 'rogue' ||
    profile.character_class?.name?.toLowerCase() === 'druid' ? 'agility' :
    ['mage','warlock','priest','shaman','evoker'].includes(profile.character_class?.name?.toLowerCase()) ? 'intellect' : 'strength';

  return {
    name: profile.name,
    realm: profile.realm?.name,
    region,
    level: profile.level,
    race: profile.race?.name,
    class: profile.character_class?.name?.toLowerCase(),
    spec: profile.active_spec?.name,
    itemLevel: profile.average_item_level,
    achievementPoints: profile.achievement_points,
    portrait: profile.media?.key?.href
      ? await fetch(profile.media.key.href, { headers: { Authorization: auth } })
          .then(r => r.json()).then(m => m.assets?.find(a => a.key === 'avatar')?.value ?? null)
          .catch(() => null)
      : null,
    title: profile.active_title?.display_string?.replace('{name}', profile.name) ?? null,
    stats: {
      [primaryStat]: stats?.agility?.effective ?? stats?.intellect?.effective ?? stats?.strength?.effective ?? 0,
      haste: parseFloat((stats?.melee_haste?.rating_bonus_percent ?? 0).toFixed(1)),
      crit: parseFloat((stats?.spell_crit?.rating_bonus_percent ?? stats?.melee_crit?.rating_bonus_percent ?? 0).toFixed(1)),
      mastery: parseFloat((stats?.mastery?.rating_bonus_percent ?? 0).toFixed(1)),
    },
    gear,
  };
}

async function fetchRaiderIO(name, realm, region) {
  const url = `https://raider.io/api/v1/characters/profile?region=${region}&realm=${encodeURIComponent(realm)}&name=${encodeURIComponent(name)}&fields=mythic_plus_scores_by_season:current,raid_progression`;
  const data = await fetch(url).then(r => r.json());

  const score = data.mythic_plus_scores_by_season?.[0]?.scores?.all ?? 0;
  const color = data.mythic_plus_scores_by_season?.[0]?.segments?.all?.color ?? '#9d9d9d';

  const raidProgress = Object.entries(data.raid_progression ?? {}).map(([key, r]) => ({
    name: key.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' '),
    bosses: r.total_bosses,
    normal: r.normal_bosses_killed,
    heroic: r.heroic_bosses_killed,
    mythic: r.mythic_bosses_killed,
  })).filter(r => r.normal + r.heroic + r.mythic > 0).slice(-2);

  return { score: Math.round(score), color, maxScore: 4000, raidProgress };
}

async function main() {
  if (!CLIENT_ID || !CLIENT_SECRET) {
    console.error('Missing BNET_CLIENT_ID or BNET_CLIENT_SECRET in environment.');
    console.error('Copy .env.example to .env and fill in your credentials.');
    process.exit(1);
  }

  const tokenCache = {};
  const characters = [];

  for (const { name, realm, region } of CHARACTERS) {
    console.log(`Fetching ${name}-${realm}...`);
    try {
      tokenCache[region] ??= await getBnetToken(region);
      const [char, rio] = await Promise.all([
        fetchCharacter(name, realm, region, tokenCache[region]),
        fetchRaiderIO(name, realm, region),
      ]);
      characters.push({ ...char, raiderIO: { score: rio.score, color: rio.color, maxScore: rio.maxScore }, raidProgress: rio.raidProgress });
      console.log(`  ✓ ${name} — ${char.itemLevel} ilvl, ${rio.score} RIO`);
    } catch (err) {
      console.error(`  ✗ ${name}: ${err.message}`);
    }
  }

  mkdirSync(path.join(__dir, 'data'), { recursive: true });
  writeFileSync(
    path.join(__dir, 'data', 'characters.json'),
    JSON.stringify({ lastUpdated: new Date().toISOString(), characters }, null, 2)
  );
  console.log(`\nWrote data/characters.json (${characters.length} characters)`);
}

main();
