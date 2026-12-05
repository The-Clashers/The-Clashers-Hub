import { describe, expect, it } from 'vitest';
import { projectPayload } from './cache-projector';

describe('projectPayload', () => {
  it('strips unused player fields while preserving engine and UI fields', () => {
    const raw = JSON.stringify({
      tag: '#2JPCYP98L',
      name: 'Chief',
      townHallLevel: 16,
      townHallWeaponLevel: 1,
      builderHallLevel: 10,
      expLevel: 230,
      trophies: 5400,
      bestTrophies: 5800,
      warStars: 1200,
      attackWins: 80,
      defenseWins: 12,
      builderBaseTrophies: 5000,
      bestBuilderBaseTrophies: 5200,
      donations: 1500,
      donationsReceived: 900,
      clanCapitalContributions: 999999,
      warPreference: 'in',
      role: 'coLeader',
      clan: { tag: '#CLAN', name: 'My Clan', clanLevel: 20, badgeUrls: { small: 's', medium: 'm', large: 'l' } },
      leagueTier: { id: 105000030, name: 'Titan League 30', iconUrls: { small: 's.png', large: 'l.png' } },
      league: { id: 29000022, name: 'Legend League', iconUrls: { small: 'old-s', medium: 'old-m', tiny: 'old-t' } },
      playerHouse: { elements: [{ type: 'ground', id: 1 }] },
      labels: [{ id: 1, name: 'Clan Wars', iconUrls: { small: 'x', medium: 'y' } }],
      legendStatistics: { legendTrophies: 1000, currentSeason: { rank: 10, trophies: 5400 } },
      troops: [{ name: 'Barbarian', level: 12, maxLevel: 12, village: 'home', superTroopIsActive: false }],
      spells: [{ name: 'Rage Spell', level: 6, maxLevel: 6, village: 'home' }],
      heroes: [
        {
          name: 'Barbarian King',
          level: 95,
          maxLevel: 95,
          village: 'home',
          equipment: [{ name: 'Spiky Ball', level: 27, maxLevel: 27, village: 'home' }],
        },
      ],
      heroEquipment: [{ name: 'Spiky Ball', level: 27, maxLevel: 27, village: 'home' }],
      achievements: [
        {
          name: 'Gold Grab',
          stars: 3,
          value: 2000000000,
          target: 100000000,
          info: 'Steal 100,000,000 gold',
          completionInfo: 'Total Gold looted: 2,000,000,000',
          village: 'home',
        },
      ],
    });

    const projected = JSON.parse(projectPayload('player', raw));
    expect(projected.tag).toBe('#2JPCYP98L');
    expect(projected.clan).toEqual({ tag: '#CLAN', name: 'My Clan' });
    expect(projected.leagueTier).toEqual({ name: 'Titan League 30', iconUrls: { small: 's.png' } });
    expect(projected.league).toBeUndefined();
    expect(projected.playerHouse).toBeUndefined();
    expect(projected.legendStatistics).toBeUndefined();
    expect(projected.labels).toBeUndefined();
    expect(projected.troops[0]).toEqual({ name: 'Barbarian', level: 12, maxLevel: 12, village: 'home' });
    expect(projected.achievements[0]).toEqual({
      name: 'Gold Grab',
      stars: 3,
      value: 2000000000,
      target: 100000000,
      info: 'Steal 100,000,000 gold',
      village: 'home',
    });
    expect(projected.achievements[0].completionInfo).toBeUndefined();
  });

  it('strips unused clan and memberList fields', () => {
    const raw = JSON.stringify({
      tag: '#CLAN',
      name: 'Test Clan',
      description: 'Hello',
      clanLevel: 15,
      members: 1,
      requiredTrophies: 0,
      clanCapital: { capitalHallLevel: 10, districts: [] },
      labels: [{ id: 1, name: 'War' }],
      chatLanguage: { id: 75000000, name: 'English', languageCode: 'EN' },
      badgeUrls: { small: 's', medium: 'm', large: 'l' },
      location: { id: 32000000, name: 'International', isCountry: false },
      requiredLeagueTier: { id: 105000010, name: 'Wizard League 10', iconUrls: { small: 'x' } },
      requiredTownhallLevel: 12,
      warFrequency: 'always',
      warWinStreak: 3,
      warWins: 100,
      clanPoints: 45000,
      isWarLogPublic: true,
      memberList: [
        {
          tag: '#M1',
          name: 'Member 1',
          role: 'leader',
          expLevel: 200,
          townHallLevel: 16,
          trophies: 5000,
          donations: 200,
          donationsReceived: 100,
          clanRank: 1,
          previousClanRank: 2,
          builderBaseTrophies: 4000,
          playerHouse: { elements: [] },
          league: { id: 29000022, name: 'Legend', iconUrls: { small: 'old', tiny: 't', medium: 'm' } },
          leagueTier: { id: 105000030, name: 'Titan League 30', iconUrls: { small: 's', large: 'l' } },
        },
      ],
    });

    const projected = JSON.parse(projectPayload('clan', raw));
    expect(projected.requiredTrophies).toBeUndefined();
    expect(projected.clanCapital).toBeUndefined();
    expect(projected.chatLanguage).toBeUndefined();
    expect(projected.requiredLeagueTier).toEqual({ id: 105000010, name: 'Wizard League 10' });
    expect(projected.memberList[0]).toEqual({
      tag: '#M1',
      name: 'Member 1',
      role: 'leader',
      expLevel: 200,
      townHallLevel: 16,
      trophies: 5000,
      donations: 200,
      donationsReceived: 100,
      clanRank: 1,
      leagueTier: { name: 'Titan League 30', iconUrls: { small: 's', large: 'l' } },
    });
  });

  it('caps warlog to 50 entries and strips unused attack/badge metadata', () => {
    const items = Array.from({ length: 65 }, (_, index) => ({
      result: 'win',
      endTime: `20261201T00000${index}.000Z`,
      teamSize: 15,
      attacksPerMember: 2,
      battleModifier: 'none',
      clan: { tag: '#A', name: 'A', clanLevel: 10, stars: 40, destructionPercentage: 95, attacks: 28, expEarned: 200, badgeUrls: { small: 's', medium: 'm', large: 'l' } },
      opponent: { tag: '#B', name: 'B', clanLevel: 9, stars: 35, destructionPercentage: 88, attacks: 25, badgeUrls: { small: 's2', medium: 'm2', large: 'l2' } },
    }));
    const projected = JSON.parse(projectPayload('warlog', JSON.stringify({ items, paging: { cursors: {} } })));
    expect(projected.items).toHaveLength(50);
    expect(projected.items[0].battleModifier).toBeUndefined();
    expect(projected.items[0].clan.expEarned).toBeUndefined();
    expect(projected.items[0].clan.badgeUrls).toEqual({ small: 's', medium: 'm' });
  });

  it('projects war members and strips attack order/defenderTag metadata', () => {
    const raw = JSON.stringify({
      state: 'inWar',
      teamSize: 10,
      attacksPerMember: 2,
      startTime: '20261201T000000.000Z',
      endTime: '20261202T000000.000Z',
      clan: {
        tag: '#A',
        name: 'A',
        clanLevel: 10,
        stars: 20,
        destructionPercentage: 85,
        attacks: 10,
        badgeUrls: { small: 's', medium: 'm', large: 'l' },
        members: [
          {
            tag: '#P1',
            name: 'P1',
            townhallLevel: 16,
            mapPosition: 1,
            opponentAttacks: 1,
            attacks: [{ attackerTag: '#P1', defenderTag: '#E1', stars: 3, destructionPercentage: 100, order: 4, duration: 120 }],
          },
        ],
      },
      opponent: { tag: '#B', name: 'B', clanLevel: 9, stars: 15, destructionPercentage: 70, attacks: 8, members: [] },
    });
    const projected = JSON.parse(projectPayload('war', raw));
    expect(projected.clan.members[0]).toEqual({
      tag: '#P1',
      name: 'P1',
      townhallLevel: 16,
      mapPosition: 1,
      attacks: [{ stars: 3, destructionPercentage: 100 }],
    });
  });

  it('projects search items and paging cursor', () => {
    const raw = JSON.stringify({
      items: [
        {
          tag: '#C1',
          name: 'Alpha',
          clanLevel: 12,
          members: 40,
          description: 'ignored in search',
          location: { id: 1, name: 'International', isCountry: false },
          warFrequency: 'always',
          type: 'open',
          isFamilyFriendly: true,
          requiredLeagueTier: { id: 105000005, name: 'Goblin League 5', iconUrls: { small: 'x' } },
          requiredTownhallLevel: 10,
          chatLanguage: { id: 75000000, languageCode: 'EN', name: 'English' },
          badgeUrls: { small: 's', medium: 'm', large: 'l' },
        },
      ],
      paging: { cursors: { after: 'cursor-123' } },
    });
    const projected = JSON.parse(projectPayload('search', raw));
    expect(projected.items[0].description).toBeUndefined();
    expect(projected.items[0].location).toEqual({ name: 'International' });
    expect(projected.paging).toEqual({ cursors: { after: 'cursor-123' } });
  });

  it('returns non-JSON payloads verbatim', () => {
    expect(projectPayload('player', 'not-json')).toBe('not-json');
    expect(projectPayload('clan', '[1,2,3]')).toBe('[1,2,3]');
  });
});
