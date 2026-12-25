import { describe, it as test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import PartyConsole from '../PartyConsole';
import PartyRoster from '../PartyRoster';
import RecruitPool from '../RecruitPool';
import { FACTIONS } from '../../data';
import { createInitialDiplomacyState } from '../../utils/diplomacy';
import { getForeignRecruitCost, getRecruitRefusal } from '../../utils/party';
import { Equipment, Officer, Party, RelationshipRelation, RpgCharacter } from '../../types';

function makeOfficer(id: string, name: string, overrides: Partial<Officer> = {}): Officer {
  return {
    id,
    name,
    gender: 'Male',
    factionId: 'shu',
    avatarStyle: {
      hairColor: '#000',
      hairStyle: 'short',
      armorColor: '#000',
      accessory: 'none',
      expression: 'calm',
      bgGradient: 'none',
    },
    stats: { leadership: 50, force: 50, intelligence: 50, politics: 50, charisma: 50 },
    traits: [],
    skills: [],
    biography: '',
    ...overrides,
  };
}

function makeChar(officerId: string, skillPoints = 0): RpgCharacter {
  return { officerId, level: 1, xp: 0, skillPoints, learnedSkills: [], equipment: {} };
}

const COMPANIONS = ['guanyu', 'zhangfei', 'zhaoyun', 'machao', 'huangzhong', 'zhugeliang', 'pangtong', 'jiangwei'];

const officers: Officer[] = [
  makeOfficer('liubei', '刘备'),
  ...COMPANIONS.map(id => makeOfficer(id, id)),
  makeOfficer('caocao', '曹操', { factionId: 'wei' }),
];

const noop = () => {};

function render(
  overrides: {
    party?: Party;
    characters?: Record<string, RpgCharacter>;
    officers?: Officer[];
    recruitCandidates?: Officer[];
    availableEquipment?: Equipment[];
  } = {},
): string {
  return renderToStaticMarkup(
    <PartyConsole
      party={overrides.party ?? { protagonistId: 'liubei', companionIds: ['guanyu'] }}
      characters={overrides.characters ?? { liubei: makeChar('liubei', 2) }}
      officers={overrides.officers ?? officers}
      recruitCandidates={overrides.recruitCandidates}
      availableEquipment={overrides.availableEquipment ?? []}
      onRecruit={noop}
      onDismiss={noop}
      onSpendSkillPoint={noop}
      onEquip={noop}
    />,
  );
}

/**
 * Split the console markup into its two panes. The roster pane precedes the
 * recruit pane, so a prefix slice keeps nested elements out of the extraction.
 * Slices start at the pane's opening tag (attribute order agnostic).
 */
function panes(html: string): { roster: string; recruit: string } {
  const rosterTestId = html.indexOf('data-testid="party-console-roster"');
  const recruitTestId = html.indexOf('data-testid="party-console-recruit"');
  assert.ok(rosterTestId >= 0, 'expected a roster pane');
  assert.ok(recruitTestId >= 0, 'expected a recruit pane');
  assert.ok(rosterTestId < recruitTestId, 'roster pane should precede recruit pane');
  const rosterIdx = html.lastIndexOf('<', rosterTestId);
  const recruitIdx = html.lastIndexOf('<', recruitTestId);
  return { roster: html.slice(rosterIdx, recruitIdx), recruit: html.slice(recruitIdx) };
}

function buttonTag(html: string, testId: string): string {
  const match = html.match(new RegExp(`<button[^>]*data-testid="${testId}"[^>]*>`));
  assert.ok(match, `expected a button with data-testid="${testId}" in markup`);
  return match[0];
}

function findByType(node: any, type: unknown): any {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findByType(child, type);
      if (found) return found;
    }
    return null;
  }
  if (node.type === type) return node;
  const children = node.props?.children;
  const list = Array.isArray(children) ? children : children ? [children] : [];
  for (const child of list) {
    const found = findByType(child, type);
    if (found) return found;
  }
  return null;
}

describe('PartyConsole', () => {
  test('renders both panes and keeps member cards in the roster pane only', () => {
    const html = render();
    const { roster, recruit } = panes(html);

    assert.ok(html.includes('class="party-console"'));
    assert.ok(html.includes('aria-label="队伍控制台"'));
    assert.ok(roster.includes('data-testid="party-card-liubei"'));
    assert.ok(roster.includes('data-testid="party-card-guanyu"'));
    assert.ok(!recruit.includes('data-testid="party-card-liubei"'));
    assert.ok(!recruit.includes('data-testid="party-card-guanyu"'));
    assert.ok(recruit.includes('招募同伴'));
  });

  test('lists only non-members in the recruitable pool', () => {
    const html = render();
    const { recruit } = panes(html);

    assert.ok(recruit.includes('data-testid="btn-recruit-caocao"'));
    assert.ok(!recruit.includes('data-testid="btn-recruit-guanyu"'));
    assert.ok(!html.includes('data-testid="btn-recruit-liubei"'));
  });

  test('shows the companion counter and updates it for a full party', () => {
    assert.ok(panes(render()).recruit.includes('同伴 1/8'));

    const full = render({ party: { protagonistId: 'liubei', companionIds: [...COMPANIONS] } });
    assert.ok(panes(full).recruit.includes('同伴 8/8'));
  });

  test('disables every recruit button at the limit and keeps members out of the pool', () => {
    const html = render({ party: { protagonistId: 'liubei', companionIds: [...COMPANIONS] } });
    const { recruit } = panes(html);

    assert.match(buttonTag(recruit, 'btn-recruit-caocao'), / disabled=""/);
    for (const id of ['liubei', ...COMPANIONS]) {
      assert.ok(!html.includes(`data-testid="btn-recruit-${id}"`), `${id} should not be recruitable`);
    }
    // The limit message belongs to RecruitPool only; the console must not duplicate it.
    assert.equal((html.match(/同伴已满/g) ?? []).length, 1);
  });

  test('shows the pool empty message when every officer is a member', () => {
    const html = render({
      party: { protagonistId: 'liubei', companionIds: ['guanyu', 'caocao'] },
      officers: [officers[0], officers[1], officers[officers.length - 1]],
    });
    assert.ok(panes(html).recruit.includes('无可招募武将'));
    assert.ok(!html.includes('btn-recruit-'));
  });

  test('forwards callbacks and derived pool data to the panes', () => {
    // renderToStaticMarkup drops event handlers, so inspect the element tree instead.
    // NOTE: direct invocation only works while PartyConsole stays hook-free; if hooks are
    // added, switch these tests to a DOM renderer.
    const onRecruit = (id: string) => id;
    const onSpendSkillPoint = (officerId: string, skillId: string) => `${officerId}:${skillId}`;
    const tree = PartyConsole({
      party: { protagonistId: 'liubei', companionIds: ['guanyu'] },
      characters: { liubei: makeChar('liubei', 2) },
      officers,
      availableEquipment: [],
      onRecruit,
      onDismiss: noop,
      onSpendSkillPoint,
      onEquip: noop,
    });

    const pool = findByType(tree, RecruitPool);
    assert.ok(pool, 'recruit pool element should exist');
    assert.equal(pool.props.onRecruit, onRecruit);
    assert.deepEqual(
      pool.props.officers.map((officer: Officer) => officer.id),
      ['zhangfei', 'zhaoyun', 'machao', 'huangzhong', 'zhugeliang', 'pangtong', 'jiangwei', 'caocao'],
    );
    assert.equal(pool.props.atLimit, false);

    const roster = findByType(tree, PartyRoster);
    assert.ok(roster, 'roster element should exist');
    assert.equal(roster.props.onSpendSkillPoint, onSpendSkillPoint);
    assert.equal(roster.props.onRecruit, undefined, 'roster pane must not own recruiting');
  });

  test('marks the pool as at the limit when all companion slots are used', () => {
    const tree = PartyConsole({
      party: { protagonistId: 'liubei', companionIds: [...COMPANIONS] },
      characters: {},
      officers,
      availableEquipment: [],
      onRecruit: noop,
      onDismiss: noop,
      onSpendSkillPoint: noop,
      onEquip: noop,
    });
    const pool = findByType(tree, RecruitPool);
    assert.ok(pool);
    assert.equal(pool.props.atLimit, true);
  });

  test('keeps the pool open at three companions and empty without officers', () => {    const threeTree = PartyConsole({
      party: { protagonistId: 'liubei', companionIds: COMPANIONS.slice(0, 3) },
      characters: {},
      officers,
      availableEquipment: [],
      onRecruit: noop,
      onDismiss: noop,
      onSpendSkillPoint: noop,
      onEquip: noop,
    });
    const threePool = findByType(threeTree, RecruitPool);
    assert.ok(threePool);
    assert.equal(threePool.props.atLimit, false);

    const emptyHtml = render({
      party: { protagonistId: 'liubei', companionIds: ['guanyu'] },
      officers: [],
      characters: {},
    });
    assert.ok(panes(emptyHtml).recruit.includes('无可招募武将'));
    assert.ok(emptyHtml.includes('data-testid="party-card-guanyu"'));
  });

  test('narrows the recruit pool to recruitCandidates while members keep their data', () => {
    const caocao = officers[officers.length - 1];
    const html = render({
      party: { protagonistId: 'liubei', companionIds: ['guanyu'] },
      recruitCandidates: [caocao],
    });
    const { roster, recruit } = panes(html);

    assert.ok(recruit.includes('data-testid="btn-recruit-caocao"'));
    assert.ok(!recruit.includes('data-testid="btn-recruit-zhangfei"'));
    // Member cards still resolve names from the full roster, not the filtered pool.
    assert.ok(roster.includes('刘备'));
    assert.ok(roster.includes('guanyu'));
    assert.ok(!roster.includes('data-testid="party-card-caocao"'));
  });

  test('hides rival and hostile-faction officers from recruit pane while keeping hirable officers and refusal alert banner', () => {
    const sunquan = makeOfficer('sunquan', '孙权', { factionId: 'wu' });
    const caocao = makeOfficer('caocao', '曹操', { factionId: 'wei' });
    const simayi = makeOfficer('simayi', '司马懿', { factionId: 'wei' });
    const roster = [makeOfficer('liubei', '刘备'), makeOfficer('guanyu', '关羽'), sunquan, caocao, simayi];
    const diplomacyState = createInitialDiplomacyState(FACTIONS);
    const relationships: RelationshipRelation[] = [
      { fromOfficerId: 'liubei', toOfficerId: 'caocao', type: 'Rival' },
    ];

    const html = renderToStaticMarkup(
      <PartyConsole
        party={{ protagonistId: 'liubei', companionIds: ['guanyu'] }}
        characters={{ liubei: makeChar('liubei') }}
        officers={roster}
        recruitCandidates={[caocao, simayi, sunquan]}
        availableEquipment={[]}
        onRecruit={noop}
        onDismiss={noop}
        onSpendSkillPoint={noop}
        onEquip={noop}
        relationships={relationships}
        diplomacyState={diplomacyState}
        playerFactionId="shu"
        recruitNotice={{
          officerId: 'caocao',
          officerName: '曹操',
          reason: '曹操 与主公 刘备 系生平宿敌，断然拒召。',
        }}
      />,
    );

    const { roster: rosterPane, recruit } = panes(html);
    assert.ok(!rosterPane.includes('data-testid="recruit-refusal-banner"'));
    assert.ok(recruit.includes('data-testid="recruit-refusal-banner"'));
    assert.ok(recruit.includes('曹操 与主公 刘备 系生平宿敌，断然拒召。'));
    assert.ok(!recruit.includes('data-testid="recruit-card-caocao"'));
    assert.ok(!recruit.includes('data-testid="recruit-card-simayi"'));
    assert.ok(recruit.includes('data-testid="recruit-card-sunquan"'));
    assert.ok(!recruit.includes('data-testid="recruit-refusal-sunquan"'));
    assert.ok(recruit.includes('已隐藏 2 名不可招募武将'));
  });

  test('excludes officers already in playerFactionId from recruit pool unless player is ronin', () => {
    const liubei = makeOfficer('liubei', '刘备', { factionId: 'shu' });
    const guanyu = makeOfficer('guanyu', '关羽', { factionId: 'shu' });
    const zhangfei = makeOfficer('zhangfei', '张飞', { factionId: 'shu' });
    const caocao = makeOfficer('caocao', '曹操', { factionId: 'wei' });
    const diaochan = makeOfficer('diaochan', '貂蝉', { factionId: 'ronin' });
    const roster = [liubei, guanyu, zhangfei, caocao, diaochan];

    const shuHtml = renderToStaticMarkup(
      <PartyConsole
        party={{ protagonistId: 'liubei', companionIds: [] }}
        characters={{ liubei: makeChar('liubei') }}
        officers={roster}
        availableEquipment={[]}
        onRecruit={noop}
        onDismiss={noop}
        onSpendSkillPoint={noop}
        onEquip={noop}
        playerFactionId="shu"
      />,
    );

    const { recruit: shuRecruit } = panes(shuHtml);
    assert.ok(!shuRecruit.includes('data-testid="recruit-card-liubei"'));
    assert.ok(!shuRecruit.includes('data-testid="recruit-card-guanyu"'));
    assert.ok(!shuRecruit.includes('data-testid="recruit-card-zhangfei"'));
    assert.ok(shuRecruit.includes('data-testid="recruit-card-caocao"'));
    assert.ok(shuRecruit.includes('data-testid="recruit-card-diaochan"'));

    const roninHtml = renderToStaticMarkup(
      <PartyConsole
        party={{ protagonistId: 'caocao', companionIds: [] }}
        characters={{ caocao: makeChar('caocao') }}
        officers={roster}
        availableEquipment={[]}
        onRecruit={noop}
        onDismiss={noop}
        onSpendSkillPoint={noop}
        onEquip={noop}
        playerFactionId="ronin"
      />,
    );

    const { recruit: roninRecruit } = panes(roninHtml);
    assert.ok(roninRecruit.includes('data-testid="recruit-card-diaochan"'));
    assert.ok(roninRecruit.includes('data-testid="recruit-card-liubei"'));
  });
});

describe('getRecruitRefusal', () => {
  const diplomacy = createInitialDiplomacyState(FACTIONS);
  const liubei = makeOfficer('liubei', '刘备', { factionId: 'shu' });
  const zhugeliang = makeOfficer('zhugeliang', '诸葛亮', { factionId: 'shu' });
  const caocao = makeOfficer('caocao', '曹操', { factionId: 'wei' });
  const guojia = makeOfficer('guojia', '郭嘉', { factionId: 'wei' });
  const sunquan = makeOfficer('sunquan', '孙权', { factionId: 'wu' });
  const diaochan = makeOfficer('diaochan', '貂蝉', { factionId: 'ronin' });
  const sampleOfficers = [liubei, zhugeliang, caocao, guojia, sunquan, diaochan];

  test('refuses direct Rival with protagonist and Rival with an active companion', () => {
    const rels: RelationshipRelation[] = [
      { fromOfficerId: 'zhugeliang', toOfficerId: 'caocao', type: 'Rival' },
    ];

    const rivalWithProtagonist = getRecruitRefusal({
      candidate: zhugeliang,
      party: { protagonistId: 'caocao', companionIds: [] },
      officers: sampleOfficers,
      relationships: rels,
      diplomacyState: diplomacy,
      playerFactionId: 'wei',
      factions: FACTIONS,
    });
    assert.equal(rivalWithProtagonist.refused, true);
    assert.equal(rivalWithProtagonist.kind, 'rival');
    assert.equal(rivalWithProtagonist.shortLabel, '宿敌拒召');
    assert.ok(rivalWithProtagonist.reason?.includes('曹操'));

    const rivalWithCompanion = getRecruitRefusal({
      candidate: zhugeliang,
      party: { protagonistId: 'guojia', companionIds: ['caocao'] },
      officers: sampleOfficers,
      relationships: rels,
      diplomacyState: diplomacy,
      playerFactionId: 'wei',
      factions: FACTIONS,
    });
    assert.equal(rivalWithCompanion.refused, true);
    assert.equal(rivalWithCompanion.kind, 'rival');
    assert.equal(rivalWithCompanion.shortLabel, '宿怨拒召');
    assert.ok(rivalWithCompanion.reason?.includes('曹操'));
  });

  test('refuses foreign officers on cold/hostile diplomacy unless allied or sharing a warm bond with protagonist', () => {
    const coldForeign = getRecruitRefusal({
      candidate: guojia,
      party: { protagonistId: 'liubei', companionIds: [] },
      officers: sampleOfficers,
      relationships: [],
      diplomacyState: diplomacy,
      playerFactionId: 'shu',
      factions: FACTIONS,
    });
    assert.equal(coldForeign.refused, true);
    assert.equal(coldForeign.kind, 'hostile_faction');
    assert.ok(coldForeign.reason?.includes('-55'));

    const warmOverride = getRecruitRefusal({
      candidate: guojia,
      party: { protagonistId: 'liubei', companionIds: [] },
      officers: sampleOfficers,
      relationships: [{ fromOfficerId: 'liubei', toOfficerId: 'guojia', type: 'Trust' }],
      diplomacyState: diplomacy,
      playerFactionId: 'shu',
      factions: FACTIONS,
    });
    assert.equal(warmOverride.refused, false);

    const alliedForeign = getRecruitRefusal({
      candidate: sunquan,
      party: { protagonistId: 'liubei', companionIds: [] },
      officers: sampleOfficers,
      relationships: [],
      diplomacyState: diplomacy,
      playerFactionId: 'shu',
      factions: FACTIONS,
    });
    assert.equal(alliedForeign.refused, false);

    const unalignedRonin = getRecruitRefusal({
      candidate: diaochan,
      party: { protagonistId: 'liubei', companionIds: [] },
      officers: sampleOfficers,
      relationships: [],
      diplomacyState: diplomacy,
      playerFactionId: 'shu',
      factions: FACTIONS,
    });
    assert.equal(unalignedRonin.refused, false);
  });

  test('refuses neutral foreign faction officers unless friendly/allied or warm-bonded, and blocks ronin poaching', () => {
    const yuanshao = makeOfficer('yuanshao', '袁绍', { factionId: 'yuanshao' });
    const neutralForeign = getRecruitRefusal({
      candidate: yuanshao,
      party: { protagonistId: 'liubei', companionIds: [] },
      officers: [...sampleOfficers, yuanshao],
      relationships: [],
      diplomacyState: diplomacy,
      playerFactionId: 'shu',
      factions: FACTIONS,
    });
    assert.equal(neutralForeign.refused, true);
    assert.equal(neutralForeign.kind, 'hostile_faction');
    assert.equal(neutralForeign.shortLabel, '效忠他主·拒召');

    const roninPoach = getRecruitRefusal({
      candidate: sunquan,
      party: { protagonistId: 'diaochan', companionIds: [] },
      officers: sampleOfficers,
      relationships: [],
      diplomacyState: diplomacy,
      playerFactionId: 'ronin',
      factions: FACTIONS,
    });
    assert.equal(roninPoach.refused, true);
    assert.equal(roninPoach.kind, 'hostile_faction');
  });

  test('computes foreign signing fees and refuses when treasury gold is insufficient', () => {
    const highStatSunQuan = makeOfficer('sunquan', '孙权', {
      factionId: 'wu',
      stats: { leadership: 90, force: 70, intelligence: 80, politics: 85, charisma: 90 },
    });
    const highStatGuoJia = makeOfficer('guojia', '郭嘉', {
      factionId: 'wei',
      stats: { leadership: 50, force: 30, intelligence: 98, politics: 82, charisma: 78 },
    });

    const roninCost = getForeignRecruitCost({
      candidate: diaochan,
      playerFactionId: 'shu',
      diplomacyState: diplomacy,
    });
    assert.equal(roninCost, 0);

    const alliedCost = getForeignRecruitCost({
      candidate: highStatSunQuan,
      playerFactionId: 'shu',
      diplomacyState: diplomacy,
    });
    assert.equal(alliedCost, 660);

    const crossBorderCost = getForeignRecruitCost({
      candidate: highStatGuoJia,
      playerFactionId: 'shu',
      diplomacyState: diplomacy,
    });
    assert.equal(crossBorderCost, 1220);

    const lowGoldRefusal = getRecruitRefusal({
      candidate: highStatSunQuan,
      party: { protagonistId: 'liubei', companionIds: [] },
      officers: [liubei, highStatSunQuan],
      relationships: [],
      diplomacyState: diplomacy,
      playerFactionId: 'shu',
      factions: FACTIONS,
      gold: 300,
    });
    assert.equal(lowGoldRefusal.refused, true);
    assert.equal(lowGoldRefusal.kind, 'insufficient_gold');
    assert.ok(lowGoldRefusal.shortLabel?.includes('660'));

    const enoughGold = getRecruitRefusal({
      candidate: highStatSunQuan,
      party: { protagonistId: 'liubei', companionIds: [] },
      officers: [liubei, highStatSunQuan],
      relationships: [],
      diplomacyState: diplomacy,
      playerFactionId: 'shu',
      factions: FACTIONS,
      gold: 800,
    });
    assert.equal(enoughGold.refused, false);
  });

  test('PartyConsole renders foreign recruit cost badges and insufficient-gold warning inside recruit pane', () => {
    const html = renderToStaticMarkup(
      <PartyConsole
        party={{ protagonistId: 'liubei', companionIds: [] }}
        characters={{ liubei: makeChar('liubei') }}
        officers={[liubei, sunquan, diaochan]}
        availableEquipment={[]}
        onRecruit={noop}
        onDismiss={noop}
        onSpendSkillPoint={noop}
        onEquip={noop}
        diplomacyState={diplomacy}
        playerFactionId="shu"
        gold={100}
      />,
    );

    const { recruit } = panes(html);
    assert.ok(recruit.includes('data-testid="recruit-pool-hint"'));
    assert.ok(recruit.includes('data-testid="recruit-cost-sunquan"'));
    assert.ok(!recruit.includes('data-testid="recruit-cost-diaochan"'));
    assert.ok(recruit.includes('data-testid="recruit-refusal-sunquan"'));
    assert.ok(recruit.includes('库银不足'));
  });
});

