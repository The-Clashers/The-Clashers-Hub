// Strip-before-store payload projector (docs/concept/10-database-and-isr-architecture
// section 3.1). Raw Clash of Clans responses carry large fields the app never
// reads (achievement completion prose, legacy member league objects, playerHouse,
// legendStatistics, clanCapital, etc.). Projecting before writing to L2/L3
// cuts stored JSON size by ~70-80% while preserving every field parsed by
// src/api/*.ts.

export type RouteKind = 'search' | 'clan' | 'player' | 'war' | 'warlog';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function copyDefined(
  source: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (source[key] !== undefined) {
      out[key] = source[key];
    }
  }
  return out;
}

function projectBadgeUrls(raw: unknown, includeLarge: boolean): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, unknown> = {};
  if (typeof raw.small === 'string') out.small = raw.small;
  if (typeof raw.medium === 'string') out.medium = raw.medium;
  if (includeLarge && typeof raw.large === 'string') out.large = raw.large;
  return Object.keys(out).length > 0 ? out : undefined;
}

function projectLeagueIconUrls(raw: unknown, includeLarge: boolean): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, unknown> = {};
  if (typeof raw.small === 'string') out.small = raw.small;
  if (includeLarge && typeof raw.large === 'string') out.large = raw.large;
  return Object.keys(out).length > 0 ? out : undefined;
}

function projectLeagueTier(raw: unknown, includeLargeIcon: boolean): Record<string, unknown> | undefined {
  if (!isRecord(raw) || typeof raw.name !== 'string') return undefined;
  const out: Record<string, unknown> = { name: raw.name };
  const iconUrls = projectLeagueIconUrls(raw.iconUrls, includeLargeIcon);
  if (iconUrls) out.iconUrls = iconUrls;
  return out;
}

function projectUnitArray(raw: unknown): unknown[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Record<string, unknown>[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.name !== 'string' || entry.name === '') continue;
    out.push(copyDefined(entry, ['name', 'level', 'maxLevel', 'village']));
  }
  return out;
}

function projectHeroArray(raw: unknown): unknown[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Record<string, unknown>[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.name !== 'string' || entry.name === '') continue;
    const hero = copyDefined(entry, ['name', 'level', 'maxLevel', 'village']);
    const equipment = projectUnitArray(entry.equipment);
    if (equipment && equipment.length > 0) {
      hero.equipment = equipment;
    }
    out.push(hero);
  }
  return out;
}

function projectAchievements(raw: unknown): unknown[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Record<string, unknown>[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.name !== 'string' || entry.name === '') continue;
    // Strip completionInfo prose; src/api/player.ts reads only these 6 fields.
    out.push(copyDefined(entry, ['name', 'stars', 'value', 'target', 'info', 'village']));
  }
  return out;
}

export function projectPlayerPayload(raw: Record<string, unknown>): Record<string, unknown> {
  const out = copyDefined(raw, [
    'tag',
    'name',
    'townHallLevel',
    'builderHallLevel',
    'expLevel',
    'trophies',
    'warStars',
    'attackWins',
    'donations',
    'donationsReceived',
    'role',
  ]);

  if (isRecord(raw.clan) && typeof raw.clan.tag === 'string' && raw.clan.tag !== '') {
    out.clan = copyDefined(raw.clan, ['tag', 'name']);
  }

  const leagueTier = projectLeagueTier(raw.leagueTier, false);
  if (leagueTier) {
    out.leagueTier = leagueTier;
  } else {
    // Keep legacy league only as a fallback when leagueTier is absent.
    const league = projectLeagueTier(raw.league, false);
    if (league) out.league = league;
  }

  const troops = projectUnitArray(raw.troops);
  if (troops) out.troops = troops;

  const spells = projectUnitArray(raw.spells);
  if (spells) out.spells = spells;

  const heroes = projectHeroArray(raw.heroes);
  if (heroes) out.heroes = heroes;

  const heroEquipment = projectUnitArray(raw.heroEquipment);
  if (heroEquipment) out.heroEquipment = heroEquipment;

  const achievements = projectAchievements(raw.achievements);
  if (achievements) out.achievements = achievements;

  return out;
}

function projectClanMember(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw) || typeof raw.tag !== 'string' || raw.tag === '') return null;
  const out = copyDefined(raw, [
    'tag',
    'name',
    'role',
    'expLevel',
    'townHallLevel',
    'trophies',
    'donations',
    'donationsReceived',
    'clanRank',
  ]);
  const leagueTier = projectLeagueTier(raw.leagueTier, true);
  if (leagueTier) out.leagueTier = leagueTier;
  return out;
}

export function projectClanPayload(raw: Record<string, unknown>): Record<string, unknown> {
  const out = copyDefined(raw, [
    'tag',
    'name',
    'description',
    'clanLevel',
    'members',
    'warWinStreak',
    'warWins',
    'clanPoints',
    'isWarLogPublic',
    'requiredTownhallLevel',
    'warFrequency',
  ]);

  if (isRecord(raw.requiredLeagueTier)) {
    out.requiredLeagueTier = copyDefined(raw.requiredLeagueTier, ['id', 'name']);
  }

  const badgeUrls = projectBadgeUrls(raw.badgeUrls, true);
  if (badgeUrls) out.badgeUrls = badgeUrls;

  if (isRecord(raw.location)) {
    out.location = copyDefined(raw.location, ['id', 'name', 'isCountry']);
  }

  if (Array.isArray(raw.memberList)) {
    const members: Record<string, unknown>[] = [];
    for (const entry of raw.memberList) {
      const projected = projectClanMember(entry);
      if (projected) members.push(projected);
    }
    out.memberList = members;
  }

  return out;
}

function projectWarSide(raw: unknown, includeMembers: boolean): Record<string, unknown> | undefined {
  if (!isRecord(raw)) return undefined;
  const out = copyDefined(raw, [
    'tag',
    'name',
    'clanLevel',
    'stars',
    'destructionPercentage',
    'attacks',
  ]);
  const badgeUrls = projectBadgeUrls(raw.badgeUrls, false);
  if (badgeUrls) out.badgeUrls = badgeUrls;

  if (includeMembers && Array.isArray(raw.members)) {
    const members: Record<string, unknown>[] = [];
    for (const member of raw.members) {
      if (!isRecord(member) || typeof member.tag !== 'string' || member.tag === '') continue;
      const projectedMember = copyDefined(member, ['tag', 'name', 'townhallLevel', 'mapPosition']);
      if (Array.isArray(member.attacks)) {
        projectedMember.attacks = member.attacks
          .filter(isRecord)
          .map((attack) => copyDefined(attack, ['stars', 'destructionPercentage']));
      }
      members.push(projectedMember);
    }
    out.members = members;
  }

  return out;
}

export function projectWarPayload(raw: Record<string, unknown>): Record<string, unknown> {
  if (raw.private === true) return { private: true };
  const out = copyDefined(raw, ['state', 'teamSize', 'attacksPerMember', 'startTime', 'endTime']);
  const clan = projectWarSide(raw.clan, true);
  if (clan) out.clan = clan;
  const opponent = projectWarSide(raw.opponent, true);
  if (opponent) out.opponent = opponent;
  return out;
}

const MAX_WARLOG_ENTRIES = 50;

export function projectWarlogPayload(raw: Record<string, unknown>): Record<string, unknown> {
  if (raw.private === true) return { private: true };
  const out: Record<string, unknown> = {};
  if (Array.isArray(raw.items)) {
    const items: Record<string, unknown>[] = [];
    for (const entry of raw.items.slice(0, MAX_WARLOG_ENTRIES)) {
      if (!isRecord(entry)) continue;
      const projected = copyDefined(entry, ['result', 'endTime', 'teamSize', 'attacksPerMember']);
      const clan = projectWarSide(entry.clan, false);
      if (clan) projected.clan = clan;
      const opponent = projectWarSide(entry.opponent, false);
      if (opponent) projected.opponent = opponent;
      items.push(projected);
    }
    out.items = items;
  }
  return out;
}

export function projectSearchPayload(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (Array.isArray(raw.items)) {
    out.items = raw.items.map((item) => {
      if (!isRecord(item)) return {};
      const projected = copyDefined(item, [
        'tag',
        'name',
        'clanLevel',
        'members',
        'warFrequency',
        'type',
        'isFamilyFriendly',
        'requiredTownhallLevel',
      ]);
      if (isRecord(item.location) && typeof item.location.name === 'string') {
        projected.location = { name: item.location.name };
      }
      if (isRecord(item.requiredLeagueTier)) {
        projected.requiredLeagueTier = copyDefined(item.requiredLeagueTier, ['id', 'name']);
      }
      if (isRecord(item.chatLanguage)) {
        projected.chatLanguage = copyDefined(item.chatLanguage, ['languageCode', 'name']);
      }
      const badgeUrls = projectBadgeUrls(item.badgeUrls, true);
      if (badgeUrls) projected.badgeUrls = badgeUrls;
      return projected;
    });
  }
  if (isRecord(raw.paging) && isRecord(raw.paging.cursors) && typeof raw.paging.cursors.after === 'string') {
    out.paging = { cursors: { after: raw.paging.cursors.after } };
  }
  return out;
}

/**
 * Strips unused upstream fields from a 200 JSON body before caching.
 * Non-JSON or non-object payloads are returned verbatim.
 */
export function projectPayload(routeKind: RouteKind, rawBody: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return rawBody;
  }
  if (!isRecord(parsed)) return rawBody;

  let projected: Record<string, unknown>;
  switch (routeKind) {
    case 'player':
      projected = projectPlayerPayload(parsed);
      break;
    case 'clan':
      projected = projectClanPayload(parsed);
      break;
    case 'war':
      projected = projectWarPayload(parsed);
      break;
    case 'warlog':
      projected = projectWarlogPayload(parsed);
      break;
    case 'search':
      projected = projectSearchPayload(parsed);
      break;
  }
  return JSON.stringify(projected);
}
