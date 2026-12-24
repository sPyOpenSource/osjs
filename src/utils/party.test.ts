import { describe, it as test } from 'node:test';
import assert from 'node:assert/strict';
import { Officer } from '../types';
import { getCandidateOfficers, joinOfficerToFaction } from './party';

function officer(id: string, factionId: string): Officer {
  return {
    id,
    name: id,
    gender: 'Male',
    factionId,
    avatarStyle: {
      hairColor: '#000',
      hairStyle: 'short',
      armorColor: '#000',
      accessory: 'none',
      expression: 'calm',
      bgGradient: 'none'
    },
    stats: { leadership: 50, force: 50, intelligence: 50, politics: 50, charisma: 50 },
    traits: [],
    skills: [],
    biography: ''
  };
}

const roster = [
  officer('liubei', 'shu'),
  officer('guanyu', 'shu'),
  officer('caocao', 'wei'),
  officer('sunquan', 'wu')
];

describe('protagonist candidates', () => {
  test('returns officers of the selected factions only', () => {
    const result = getCandidateOfficers(roster, ['shu']);
    assert.deepEqual(result.map(o => o.id), ['liubei', 'guanyu']);
  });

  test('merges multiple selected factions in roster order', () => {
    const result = getCandidateOfficers(roster, ['wei', 'shu']);
    assert.deepEqual(result.map(o => o.id), ['liubei', 'guanyu', 'caocao']);
  });

  test('falls back to the scenario factions when the intersection is empty', () => {
    const result = getCandidateOfficers(roster, ['yuanshao'], ['wu']);
    assert.deepEqual(result.map(o => o.id), ['sunquan']);
  });

  test('falls back to the whole roster when no faction matches', () => {
    const result = getCandidateOfficers(roster, ['yuanshao'], ['dongzhuo']);
    assert.equal(result.length, roster.length);
  });

  test('treats an empty faction list as no filter', () => {
    const result = getCandidateOfficers(roster, []);
    assert.equal(result.length, roster.length);
  });
});

describe('joinOfficerToFaction', () => {
  test('moves a recruited ronin or foreign officer into the player faction', () => {
    const roster = [officer('banchao', 'ronin'), officer('caocao', 'wei'), officer('liubei', 'shu')];
    const afterRonin = joinOfficerToFaction(roster, 'banchao', 'shu');
    assert.equal(afterRonin.find(o => o.id === 'banchao')?.factionId, 'shu');
    assert.equal(afterRonin.find(o => o.id === 'caocao')?.factionId, 'wei');
    assert.equal(roster.find(o => o.id === 'banchao')?.factionId, 'ronin');

    const afterForeign = joinOfficerToFaction(afterRonin, 'caocao', 'shu');
    assert.equal(afterForeign.find(o => o.id === 'caocao')?.factionId, 'shu');
  });

  test('no-ops when target faction is missing, ronin, or already matches', () => {
    const roster = [officer('liubei', 'shu'), officer('banchao', 'ronin')];
    assert.equal(joinOfficerToFaction(roster, 'banchao', undefined), roster);
    assert.equal(joinOfficerToFaction(roster, 'banchao', 'ronin'), roster);
    assert.equal(joinOfficerToFaction(roster, 'liubei', 'shu'), roster);
  });
});

