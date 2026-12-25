import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Officer, Faction, CampaignScenario, RpgCharacter, Quest, QuestState } from '../types';
import { FACTIONS as DEFAULT_FACTIONS } from '../data';
import { INITIAL_QUEST_STATES } from '../data/quests';
import { nextIncompleteObjective } from '../utils/quest';
import { motion, AnimatePresence } from 'motion/react';
import { playDrumSound, playClashSound } from '../utils/audio';
import WarMode from './WarMode';
import DuelArena from './DuelArena';
import GlobalTrade from './GlobalTrade';
import HistoricalDisastersPanel from './HistoricalDisastersPanel';
import WorldSituation2026 from './WorldSituation2026';
import PeopleMigrationsPanel from './PeopleMigrationsPanel';
import Scene3DViewer from './Scene3DViewer';
import PoliticalTerritories from './PoliticalTerritories';
import DiplomacyPanel from './DiplomacyPanel';
import { AlertActiveDisaster } from './Alerts';
import Button from './Button';
import {
  advanceMigrations,
  createInitialMigrationState,
  executeResettlement,
  MIGRATION_CAUSE_META,
  MigrationState,
  triggerWarRefugeeWave,
} from '../utils/migrations';
import { executeTrade } from '../utils/trade';
import { getTheaterZoomViewport } from '../utils/mapZoom';
import {
  computeRecommendedExpeditionTroops,
  planAiTurn,
  resolveAiVsAiBattle,
  selectAiCommander,
  selectNextAiFaction,
} from '../utils/aiPlayers';
import {
  calculateWarGoldCost,
  clampAttackingTroops,
  createCityTroopLedger,
} from '../utils/warTroops';
import {
  applyMonthlyDebtInterest,
  changeCountryDebt,
  createCountryDebts,
} from '../utils/debt';
import {
  createInitialDiplomacyState,
  DiplomacyState,
  DiplomaticLogEntry,
  DiplomaticMissionType,
  hasTradePact,
} from '../utils/diplomacy';
import {
  AiCounterAttackPlan,
  applyClaimCity,
  assignCityHead,
  CoupChallenge,
  CoupResolution,
  applyDissolveFaction,
  createDefaultCityHeads,
  getCityControllerActionState,
  getNearbyCitiesForOrigin,
  isPlayerFactionInBattle,
  planAiCounterAttack,
  releaseCityIfHeadless,
  resolveWarBattleOwnership,
  selectCoupDuelists,
  shouldTriggerAiCounterAttack,
  WAR_PACING_PRESETS,
  WarPacingId,
} from '../utils/cityPolitics';
import {
  applySeasonalOfficerModifiers,
  getSeasonFromMonth,
  getSeasonalTacticalPreview,
  SEASONS,
  SeasonId,
} from '../utils/seasons';
import {
  advanceWorld,
  campaignTick,
  createWorldState,
  EVENTS_2026,
  respondToEvent,
  WorldState,
  worldTradePolicy,
} from '../utils/geopolitics';
import {
  advanceDisasters,
  applyDisasterEvent,
  createInitialDisasterState,
  disasterCampaignTick,
  DisasterState,
  getActiveDisasterRecords,
  getDisasterTradePolicy,
  HistoricalDisasterEvent,
  respondToDisaster,
} from '../utils/disasters';
import { 
  AlertTriangle,
  Globe,
  Shield, 
  Swords, 
  Brain, 
  Scroll, 
  Sparkles, 
  Navigation, 
  Compass, 
  Flag, 
  Users, 
  Sword, 
  RefreshCw, 
  Hourglass,
  Sliders,
  HelpCircle,
  Play,
  MapPin,
  Eye,
  Layers,
  Home,
  Coins,
  Dices,
  BookOpen,
  Box,
  Wheat,
  Handshake
} from 'lucide-react';

export type AsiaTheater = 'all' | 'europe' | 'mideast' | 'silkroad' | 'central' | 'steppe' | 'eastsea' | 'southeast';
export type EurasiaTheater = AsiaTheater;

export type CityType = 'trade' | 'military' | 'agriculture';

export const CITY_TYPE_META: Record<
  CityType,
  {
    label: string;
    shortLabel: string;
    accentColor: string;
    textClass: string;
    shapeClass: string;
    desc: string;
  }
> = {
  trade: {
    label: '商贸枢纽',
    shortLabel: '商贸',
    accentColor: '#fbbf24',
    textClass: 'text-amber-400',
    shapeClass: 'rounded-full',
    desc: '丝路通商或海港巨埠，税赋与商旅往来枢纽',
  },
  military: {
    label: '军事要塞',
    shortLabel: '兵营',
    accentColor: '#fb7185',
    textClass: 'text-rose-400',
    shapeClass: 'rounded-[3px]',
    desc: '兵家必争要冲与重兵屯驻军镇，扼守关隘防线',
  },
  agriculture: {
    label: '农桑粮仓',
    shortLabel: '农仓',
    accentColor: '#34d399',
    textClass: 'text-emerald-400',
    shapeClass: 'rounded-md',
    desc: '沃野千里屯田粮产核心，全军粮秣与人口后盾',
  },
};

export function CityTypeIcon({
  cityType,
  size = 11,
  className = '',
  style,
}: {
  cityType: CityType;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  if (cityType === 'trade') {
    return <Coins size={size} strokeWidth={2.2} className={className} style={style} aria-hidden="true" />;
  }
  if (cityType === 'military') {
    return <Swords size={size} strokeWidth={2.2} className={className} style={style} aria-hidden="true" />;
  }
  return <Wheat size={size} strokeWidth={2.2} className={className} style={style} aria-hidden="true" />;
}

export interface City {
  id: string;
  name: string;
  pinyin: string;
  x: number; // SVG coordinate x % (0 - 100)
  y: number; // SVG coordinate y % (0 - 100)
  region: string;
  theater: AsiaTheater;
  cityType: CityType;
  basePopulation: number;
  description: string;
  tier?: 'city' | 'metropolis';
}

export type CitySizeTier = 'frontier' | 'regional' | 'major' | 'metropolis';

export interface CityDotMetrics {
  population: number;
  sizeTier: CitySizeTier;
  sizeLabel: string;
  dotPx: number;
  ringPx: number;
  iconPx: number;
  labelTopPx: number;
}

export function getCityDotMetrics(city: City, population?: number): CityDotMetrics {
  const effectivePopulation = Math.max(
    40000,
    Math.round(population ?? city.basePopulation ?? (city.tier === 'metropolis' ? 300000 : 120000)),
  );
  const minSqrt = Math.sqrt(60000);
  const maxSqrt = Math.sqrt(350000);
  const ratio = Math.min(1.15, Math.max(0, (Math.sqrt(effectivePopulation) - minSqrt) / (maxSqrt - minSqrt)));
  const dotPx = Math.round((11 + ratio * 10) * 10) / 10;
  const ringPx = Math.round((dotPx + 6) * 10) / 10;
  const iconPx = Math.max(7, Math.round(dotPx * 0.56 * 10) / 10);
  const labelTopPx = Math.round(dotPx / 2 + 4);

  let sizeTier: CitySizeTier = 'frontier';
  let sizeLabel = '边邑';
  if (city.tier === 'metropolis' || effectivePopulation >= 270000) {
    sizeTier = 'metropolis';
    sizeLabel = '巨都';
  } else if (effectivePopulation >= 180000) {
    sizeTier = 'major';
    sizeLabel = '大城';
  } else if (effectivePopulation >= 110000) {
    sizeTier = 'regional';
    sizeLabel = '名镇';
  }

  return {
    population: effectivePopulation,
    sizeTier,
    sizeLabel,
    dotPx,
    ringPx,
    iconPx,
    labelTopPx,
  };
}

export interface ActiveMapFactionSummary {
  faction: Faction;
  cityCount: number;
}

export function getActiveMapFactions(
  cityOwnership: Record<string, string>,
  factions: Faction[] = DEFAULT_FACTIONS,
  cities: City[] = CITIES,
): { activeFactions: ActiveMapFactionSummary[]; neutralCount: number } {
  const counts: Record<string, number> = {};
  for (const city of cities) {
    const owner = cityOwnership[city.id] || 'ronin';
    counts[owner] = (counts[owner] || 0) + 1;
  }

  const activeFactions = factions
    .filter(f => f.id !== 'ronin' && (counts[f.id] ?? 0) > 0)
    .map(faction => ({ faction, cityCount: counts[faction.id] }))
    .sort((a, b) => b.cityCount - a.cityCount);

  return {
    activeFactions,
    neutralCount: counts['ronin'] ?? 0,
  };
}

export interface ExpeditionBattleVisual {
  origId: string;
  targId: string;
  attackerFactionId: string;
  defenderFactionId: string;
  attackerFactionName: string;
  defenderFactionName: string;
  attackerColor: string;
  defenderColor: string;
  attackerGeneralName: string;
  defenderGeneralName: string;
  isSiege: boolean;
  siegeWin: boolean;
  successRate: number;
}

export interface ActiveWarBattle {
  nonce: number;
  originCityId: string;
  targetCityId: string;
  attackerFactionId: string;
  defenderFactionId: string;
  attackingOfficerId: string | null;
  defendingOfficerId: string | null;
  autoDeploy: boolean;
  /** Committed soldiers, already capped to the origin city's garrison. */
  attackingTroops?: number;
  warCost?: number;
  triggerSource: 'manual' | 'autoplay' | 'rivals' | 'counterattack';
}

export const EURASIA_THEATERS: { id: AsiaTheater; name: string; title: string; desc: string; icon: string }[] = [
  { id: 'all', name: '全欧亚大图', title: '全欧亚全景大舆图 (Whole Eurasia Campaign)', desc: '西起罗马迦太基与不列颠，东抵扶桑东海，北跨欧亚大草原，南连身毒恒河与地中海。', icon: '🌍' },
  { id: 'europe', name: '欧洲地中海', title: '欧洲古典帝国与环地中海 (Europe & Mediterranean)', desc: '罗马帝国元老院、迦太基战象、马其顿佩拉方阵与埃及亚历山大港。', icon: '🏛️' },
  { id: 'mideast', name: '中东与萨珊', title: '近东商贸与萨珊波斯 (Near East & Persian Empires)', desc: '安条克丝路海港、两河流域泰西封、波斯波利斯与粟特撒马尔罕。', icon: '🌙' },
  { id: 'silkroad', name: '西域丝路', title: '丝绸之路与贵霜帝国 (Silk Road & Kushan Empire)', desc: '布路沙布逻、恒河华氏城、西域三十六国疏勒、龟兹与敦煌阳关。', icon: '🐪' },
  { id: 'central', name: '华夏中原', title: '华夏三国中枢十四州郡 (Central Plains of China)', desc: '洛阳、长安、成都、建业、许昌、邺城、荆州等群雄割据核心战区。', icon: '🏯' },
  { id: 'steppe', name: '欧亚大草原', title: '欧亚北疆草原与游牧汗庭 (Eurasian Steppes & Nomads)', desc: '萨尔马提亚黑海草原、阿尔泰山漠北龙城、鲜卑汗庭与乌桓白狼山。', icon: '🏹' },
  { id: 'eastsea', name: '东海瀛洲', title: '辽东公孙、高句丽与邪马台 (East Sea & Japan)', desc: '辽东襄平、汉四郡乐浪、高句丽丸都山城与卑弥呼女王邪马台国。', icon: '🌊' },
  { id: 'southeast', name: '南海百越', title: '岭南交趾与南海扶南 (Southeast Asia & Maritime)', desc: '士燮岭南交州龙编港、湄公河扶南古国与印度洋远洋海路。', icon: '🌴' }
];

export const ASIA_THEATERS = EURASIA_THEATERS;

export const CITIES: City[] = [
  // 1. 欧洲与环地中海 (Europe & Mediterranean)
  { id: 'london', name: '伦敦', pinyin: 'London', x: 7.5, y: 20, region: '不列颠', theater: 'europe', cityType: 'trade', basePopulation: 300000, tier: 'metropolis', description: '泰晤士河畔不列颠首府，伦蒂尼姆古港。连通北海与大西洋商路之西方巨埠，港口繁盛，雄踞西北海疆。' },
  { id: 'paris', name: '巴黎', pinyin: 'Paris', x: 11, y: 33, region: '高卢', theater: 'europe', cityType: 'agriculture', basePopulation: 310000, tier: 'metropolis', description: '塞纳河畔高卢核心大都（卢泰西亚）。贯通莱茵防线与地中海之欧陆重镇，文风鼎盛，铁骑与炮阵威震西欧。' },
  { id: 'rome', name: '罗马', pinyin: 'Rome', x: 14, y: 44, region: '意大利', theater: 'europe', cityType: 'military', basePopulation: 260000, description: '罗马帝国元老院与万神庙之都。重装军团严整如移动铁壁，横扫环地中海，条条大路通罗马。' },
  { id: 'carthage', name: '迦太基', pinyin: 'Carthage', x: 12, y: 53, region: '北非', theater: 'europe', cityType: 'military', basePopulation: 160000, description: '北非地中海航海大邦。汉尼拔·巴卡统领数万猛犸战象与精骑在此誓师翻越阿尔卑斯山，威震亚平宁。' },
  { id: 'pella', name: '佩拉・雅典', pinyin: 'Pella & Athens', x: 20, y: 46, region: '希腊', theater: 'europe', cityType: 'military', basePopulation: 150000, description: '马其顿帝国王都佩拉与希腊古典卫城雅典。亚历山大大帝长枪方阵与王家骑兵策源地，东征横扫欧亚非。' },
  { id: 'constantinople', name: '君士坦丁堡', pinyin: 'Constantinople', x: 23.5, y: 39.5, region: '色雷斯', theater: 'europe', cityType: 'trade', basePopulation: 350000, tier: 'metropolis', description: '扼守博斯普鲁斯海峡的千年帝都，三面环海、金角湾坚城如铁，欧亚大陆陆海交汇第一枢纽。' },
  { id: 'alexandria', name: '亚历山大港', pinyin: 'Alexandria', x: 24, y: 56, region: '埃及', theater: 'europe', cityType: 'trade', basePopulation: 230000, description: '尼罗河入海口明珠，托勒密王朝都城与世界灯塔所在。埃及艳后克利奥帕特拉七世在此操盘地中海风云。' },

  // 2. 近东与萨珊波斯 (Near East & Persian Empires)
  { id: 'antioch', name: '安条克', pinyin: 'Antioch', x: 28, y: 47, region: '叙利亚', theater: 'mideast', cityType: 'trade', basePopulation: 200000, description: '地中海东岸商贸第一重埠，罗马帝国东方省份咽喉，陆上与海上丝绸之路西端终点交汇枢纽。' },
  { id: 'ctesiphon', name: '泰西封', pinyin: 'Ctesiphon', x: 34, y: 50, region: '美索不达米亚', theater: 'mideast', cityType: 'military', basePopulation: 205000, description: '底格里斯河畔萨珊波斯王朝帝都。阿尔达希尔一世建立琐罗亚斯德拜火圣都，全副具装铁骑震撼东方。' },
  { id: 'samarkand', name: '撒马尔罕', pinyin: 'Samarkand', x: 40, y: 38, region: '河中', theater: 'mideast', cityType: 'trade', basePopulation: 165000, description: '中亚索格底亚那（康居粟特）丝路绿洲翡翠之城。东西方胡商巨贾通汇、琉璃金器商贾云集。' },

  // 3. 丝路、中亚与南亚身毒 (Silk Road, Central & South Asia)
  { id: 'purushapura', name: '布路沙布逻', pinyin: 'Purushapura', x: 45, y: 47, region: '犍陀罗', theater: 'silkroad', cityType: 'trade', basePopulation: 140000, description: '贵霜帝国冬都（今白沙瓦），迦腻色迦大帝敕造宏伟佛塔之地。希腊佛艺与丝路商道之交汇门户。' },
  { id: 'pataliputra', name: '华氏城', pinyin: 'Pataliputra', x: 53, y: 56, region: '恒河', theater: 'silkroad', cityType: 'agriculture', basePopulation: 155000, description: '古印度孔雀王朝阿育王所建摩揭陀恒河古都。石刻法敕布施四海，身毒佛教鼎盛圣境，西南丝路通达。' },
  { id: 'shule', name: '疏勒', pinyin: 'Shule', x: 49, y: 40, region: '西域', theater: 'silkroad', cityType: 'trade', basePopulation: 88000, description: '葱岭脚下绿洲重镇（今喀什），东连塔里木大漠，西出大宛与贵霜。商贾云集，丝绸玉石通衢。' },
  { id: 'dunhuang', name: '敦煌', pinyin: 'Dunhuang', x: 60, y: 40, region: '河西', theater: 'silkroad', cityType: 'trade', basePopulation: 92000, description: '河西四郡之门户，玉门关与阳关扼守东西咽喉。丝绸之路商队与骆驼长旅西出之起点，佛窟禅壁耸立。' },

  // 4. 欧亚北方大草原与游牧汗庭 (Eurasian Steppe & Nomads)
  { id: 'pontic_steppe', name: '萨尔马提亚', pinyin: 'Sarmatia', x: 28, y: 26, region: '黑海草原', theater: 'steppe', cityType: 'military', basePopulation: 64000, description: '顿河与黑海北岸欧亚大草原西端。斯基泰与萨尔马提亚重铠具装骑兵驰骋的原野，西方游牧控弦诸部集聚之所。' },
  { id: 'moscow', name: '莫斯科', pinyin: 'Moscow', x: 35, y: 18, region: '罗斯', theater: 'steppe', cityType: 'military', basePopulation: 290000, tier: 'metropolis', description: '莫斯科河畔北疆重都。广袤森林草原拱卫克里姆林坚壁，扼守伏尔加与东欧商道，控引极北冰雪万里疆土。' },
  { id: 'longcheng', name: '漠北龙城', pinyin: 'Dragon City', x: 65, y: 18, region: '瀚海', theater: 'steppe', cityType: 'military', basePopulation: 72000, description: '匈奴单于祭天大会王庭。冒顿单于统一北方草原控弦三十万，鸣镝号令风卷残云，勒石燕然与漠北决战之地。' },
  { id: 'xianbei', name: '鲜卑汗庭', pinyin: 'Xianbei', x: 71, y: 19, region: '漠北', theater: 'steppe', cityType: 'military', basePopulation: 68000, description: '北方草原游牧部落联盟核心。檀石槐一统各部后控弦数十万，轲比能雄踞大漠，骑射如风。' },

  // 5. 华夏三国核心要邑 (Central Plains & Three Kingdoms)
  { id: 'beiping', name: '北平', pinyin: 'Beiping', x: 78, y: 31, region: '幽州', theater: 'central', cityType: 'military', basePopulation: 135000, description: '临近幽燕边陲，盛产战马白马义从之精骑，北方游牧守御要门。' },
  { id: 'ye', name: '邺城', pinyin: 'Ye', x: 74, y: 37, region: '河北', theater: 'central', cityType: 'agriculture', basePopulation: 195000, description: '冀州核心，河北之咽喉。背靠太行山，面濒漳水，城郭高峻，物资富庶，亦是王霸之基。' },
  { id: 'changan', name: '长安', pinyin: 'Chang\'an', x: 67, y: 44, region: '关中', theater: 'central', cityType: 'military', basePopulation: 240000, description: '前汉旧都，雄踞关中平原。东有潼关之险，西接丝路。固若金汤，历代帝王龙兴之地。' },
  { id: 'luoyang', name: '洛阳', pinyin: 'Luoyang', x: 71, y: 43, region: '司隶', theater: 'central', cityType: 'military', basePopulation: 250000, description: '东周、东汉、曹魏之大一统帝都。四面环山，雄关拱卫（虎牢关、函谷关），王气巍峨。' },
  { id: 'xuchang', name: '许昌', pinyin: 'Xuchang', x: 74, y: 47, region: '中原', theater: 'central', cityType: 'agriculture', basePopulation: 190000, description: '迎天子都许县，中原腹地。农耕屯田之重镇，城池宽敞，群贤毕至。' },
  { id: 'xiapi', name: '下邳', pinyin: 'Xiapi', x: 78, y: 46, region: '徐州', theater: 'central', cityType: 'military', basePopulation: 130000, description: '徐州军事枢纽，依泗水、沂水之险。吕布殒命白门楼、关羽屯土山约三事之历史舞台。' },
  { id: 'hanzhong', name: '汉中', pinyin: 'Hanzhong', x: 66, y: 51, region: '秦巴', theater: 'central', cityType: 'military', basePopulation: 125000, description: '汉中盆地，巴蜀之北大门。刘备大败曹操进位汉中王之策源，进可图秦川，退可守蜀川。' },
  { id: 'chengdu', name: '成都', pinyin: 'Chengdu', x: 64, y: 60, region: '巴蜀', theater: 'central', cityType: 'agriculture', basePopulation: 220000, description: '天府之国都城，沃野千里。益州天险，崇山峻岭环抱。物产极其繁盛，蜀汉开国之基石。' },
  { id: 'jingzhou', name: '荆州', pinyin: 'Jingzhou', x: 73, y: 56, region: '荆襄', theater: 'central', cityType: 'military', basePopulation: 185000, description: '江陵要塞，天下之枢纽。北连中原，南通岭表，东接江东。刘备借荆州、关羽水淹七军之争地。' },
  { id: 'jianye', name: '建业', pinyin: 'Jianye', x: 80, y: 52, region: '江东', theater: 'central', cityType: 'trade', basePopulation: 215000, description: '东吴帝都。虎踞龙盘，依凭长江天堑。江南经济与水军航运中枢，虎视中原。' },

  // 6. 东北与东海瀛洲 (East Sea & Yamatai)
  { id: 'xiangping', name: '襄平', pinyin: 'Xiangping', x: 83, y: 28, region: '辽东', theater: 'eastsea', cityType: 'military', basePopulation: 85000, description: '辽东公孙氏三世割据之都城。雄踞辽东半岛，通航高句丽、濊貊与倭国海路，后为司马懿率魏军平定。' },
  { id: 'yamatai', name: '邪马台', pinyin: 'Yamatai', x: 94, y: 40, region: '瀛洲', theater: 'eastsea', cityType: 'agriculture', basePopulation: 78000, description: '东海日本列岛古国，由卑弥呼女王统治。景初二年（239年）遣使泛海朝贡，魏明帝特赐金印紫绶封为「亲魏倭王」。' },

  // 7. 岭南交州 (Southeast Asia)
  { id: 'guangzhou', name: '广州', pinyin: 'Guangzhou', x: 78, y: 64, region: '岭南', theater: 'southeast', cityType: 'trade', basePopulation: 320000, tier: 'metropolis', description: '番禺南海大都会，海上丝绸之路东方起点。珠江入海门户，商船云集、人口殷盛，沟通江南与南洋诸邦。' },
  { id: 'jiaozhi', name: '交趾', pinyin: 'Jiaozhi', x: 72, y: 75, region: '交广', theater: 'southeast', cityType: 'trade', basePopulation: 115000, description: '汉末士燮割据岭南交州之治所（今越南红河三角洲龙编）。百越通海第一大港，输出象牙、翡翠与南珠，后归孙吴。' }
];

export function getNearbyTargetCities(originId: string, cities: City[] = CITIES): City[] {
  return getNearbyCitiesForOrigin(originId, cities);
}

// Helper to get initial ownership according to scenario
export const getScenarioDefaultOwnership = (scenarioId: string): Record<string, string> => {
  const baseRonin: Record<string, string> = {
    // 欧洲与地中海
    london: 'rome',
    paris: 'rome',
    rome: 'rome',
    carthage: 'carthage',
    pella: 'macedon',
    constantinople: 'rome',
    alexandria: 'carthage',
    // 中东与波斯
    antioch: 'macedon',
    ctesiphon: 'persia',
    samarkand: 'persia',
    // 丝路与贵霜
    purushapura: 'kushan',
    pataliputra: 'kushan',
    shule: 'ronin',
    dunhuang: 'ronin',
    // 欧亚草原
    pontic_steppe: 'steppe',
    moscow: 'steppe',
    longcheng: 'steppe',
    xianbei: 'steppe',
    // 华夏中原
    beiping: 'ronin',
    ye: 'ronin',
    changan: 'ronin',
    luoyang: 'ronin',
    xuchang: 'ronin',
    xiapi: 'ronin',
    hanzhong: 'ronin',
    chengdu: 'ronin',
    jingzhou: 'ronin',
    jianye: 'ronin',
    // 东海与东北
    xiangping: 'ronin',
    yamatai: 'yamatai',
    // 南海交广
    guangzhou: 'ronin',
    jiaozhi: 'ronin'
  };

  switch (scenarioId) {
    case 'coalition': // 190 AD
      return {
        ...baseRonin,
        ye: 'yuanshao', // Yuan Shao in Hebei
        xuchang: 'wei', // Cao Cao starting
        luoyang: 'lubu', // Dong Zhuo & Lu Bu
        changan: 'ronin',
        beiping: 'ronin', // Gongsun Zan
        xiapi: 'lubu', // Tao Qian / Lu Bu
        hanzhong: 'ronin', // Zhang Lu
        chengdu: 'ronin', // Liu Yan
        jingzhou: 'ronin', // Liu Biao
        xiangping: 'ronin', // Gongsun Du
        jiaozhi: 'ronin', // Shi Xie
        yamatai: 'yamatai' // Queen Himiko
      };
    case 'chibi': // 208 AD
      return {
        ...baseRonin,
        antioch: 'rome',
        beiping: 'wei',
        ye: 'wei',
        changan: 'wei',
        luoyang: 'wei',
        xuchang: 'wei',
        xiapi: 'wei',
        dunhuang: 'wei', // Cao Cao secured Hexi
        jingzhou: 'shu', // Liu Bei core
        jianye: 'wu',
        guangzhou: 'wu',
        jiaozhi: 'wu' // Shi Xie pledged allegiance to Sun Quan
      };
    case 'jing': // 219 AD
      return {
        ...baseRonin,
        antioch: 'rome',
        beiping: 'wei',
        ye: 'wei',
        changan: 'wei',
        luoyang: 'wei',
        xuchang: 'wei',
        xiapi: 'wei',
        dunhuang: 'wei',
        hanzhong: 'shu', // Liu Bei captured Hanzhong
        chengdu: 'shu',
        jingzhou: 'shu', // Guan Yu defends Jingzhou
        jianye: 'wu',
        guangzhou: 'wu',
        jiaozhi: 'wu'
      };
    case 'northern': // 227 AD
      return {
        ...baseRonin,
        antioch: 'rome',
        beiping: 'wei',
        ye: 'wei',
        changan: 'wei',
        luoyang: 'wei',
        xuchang: 'wei',
        xiapi: 'wei',
        dunhuang: 'wei',
        hanzhong: 'shu', // Zhuge Liang northern expedition staging
        chengdu: 'shu',
        jingzhou: 'wu', // Wu seized Jingzhou
        jianye: 'wu',
        guangzhou: 'wu',
        jiaozhi: 'wu'
      };
    case 'present': // 2026 AD multipolar world order
      return {
        ...baseRonin,
        // 欧洲与地中海
        london: 'europe',
        paris: 'france',
        rome: 'europe',
        carthage: 'france',
        pella: 'germany',
        constantinople: 'europe',
        alexandria: 'netherlands',
        // 中东与黑海/欧亚草原
        antioch: 'france',
        ctesiphon: 'persia',
        samarkand: 'persia',
        pontic_steppe: 'russia',
        moscow: 'russia',
        longcheng: 'russia',
        xianbei: 'russia',
        // 印太与美利坚前沿盟友体系
        purushapura: 'america',
        xiangping: 'america',
        yamatai: 'america',
        // 丝路与东亚独立枢纽
        pataliputra: 'ronin',
        shule: 'ronin',
        dunhuang: 'ronin',
        beiping: 'ronin',
        ye: 'ronin',
        changan: 'ronin',
        luoyang: 'ronin',
        xuchang: 'ronin',
        xiapi: 'ronin',
        hanzhong: 'ronin',
        chengdu: 'ronin',
        jingzhou: 'ronin',
        jianye: 'ronin',
        guangzhou: 'ronin',
        jiaozhi: 'ronin'
      };
    default:
      return baseRonin;
  }
};

export type WeatherId = 'sunny' | 'rainy' | 'heavy_rain' | 'windy' | 'foggy' | 'dense_fog' | 'snow';

export interface WeatherType {
  id: WeatherId;
  name: string;
  nameCn: string;
  icon: string;
  colorClass: string;
  accentColor: string;
  movementSpeedRatio: number;
  movementPenaltyLabel: string;
  intelModLabel: string;
  fireAttackAllowed: boolean;
  waterAttackBoosted: boolean;
  stealthAmbushBoosted: boolean;
  modDesc: string;
}

export const WEATHERS: WeatherType[] = [
  { 
    id: 'sunny', 
    name: 'Sunny', 
    nameCn: '晴朗', 
    icon: '☀️', 
    colorClass: 'text-amber-400 border-amber-500/20 bg-amber-500/10', 
    accentColor: '#fbbf24', 
    movementSpeedRatio: 1.0,
    movementPenaltyLabel: '神速进军 (机动力 100% · 道路畅通骑兵疾驰)',
    intelModLabel: '视野开阔：常规战策正常施展，远程齐射精度极佳',
    fireAttackAllowed: true,
    waterAttackBoosted: false,
    stealthAmbushBoosted: false,
    modDesc: '烈日晴空：远征战道毫无阻碍，骑兵风驰电掣，【烽火哨警】及【攻防火箭】等火击全面施展！' 
  },
  { 
    id: 'rainy', 
    name: 'Light Rain', 
    nameCn: '细雨', 
    icon: '🌧️', 
    colorClass: 'text-blue-400 border-blue-500/20 bg-blue-500/10', 
    accentColor: '#60a5fa', 
    movementSpeedRatio: 0.8,
    movementPenaltyLabel: '轻度泥泞 (机动力 80% · 辎重稍滞)',
    intelModLabel: '雨水湿薪：火计威力折损 25%，诱敌与奇袭小幅增强',
    fireAttackAllowed: true,
    waterAttackBoosted: true,
    stealthAmbushBoosted: false,
    modDesc: '润物细雨：道路微显泥泞，行军略有迟缓；薪柴微湿致使火计杀伤小幅折损。' 
  },
  { 
    id: 'heavy_rain', 
    name: 'Heavy Rain', 
    nameCn: '暴雨', 
    icon: '⛈️', 
    colorClass: 'text-sky-400 border-sky-500/30 bg-sky-500/20', 
    accentColor: '#0284c7', 
    movementSpeedRatio: 0.45,
    movementPenaltyLabel: '深沼泥潭 (机动力 45% · 攻城车与骑兵深陷泥沼，水师迅猛)',
    intelModLabel: '🔥薪柴尽湿【火计完全禁用】！🌊智力≥80解锁【水计·决水破关】，攻城力+80%！',
    fireAttackAllowed: false,
    waterAttackBoosted: true,
    stealthAmbushBoosted: false,
    modDesc: '暴雨连绵：江河暴涨，道路化为深泥泽沼！全军机动大幅削减，火计完全熄灭禁用；高智谋将帅可借水势策动【水计绝杀】，破关摧寨！' 
  },
  { 
    id: 'foggy', 
    name: 'Light Fog', 
    nameCn: '薄雾', 
    icon: '🌫️', 
    colorClass: 'text-slate-400 border-slate-700/30 bg-slate-700/10', 
    accentColor: '#94a3b8', 
    movementSpeedRatio: 0.75,
    movementPenaltyLabel: '行军谨慎 (机动力 75% · 需斥候鸣锣开道)',
    intelModLabel: '视线受阻：敌城防备情报模糊，奇袭成功率 +15%',
    fireAttackAllowed: true,
    waterAttackBoosted: false,
    stealthAmbushBoosted: true,
    modDesc: '晨烟薄雾：原野远山隐约难测，行军需备铜锣号角，奇谋伏兵略微有利。' 
  },
  { 
    id: 'dense_fog', 
    name: 'Dense Fog', 
    nameCn: '浓雾', 
    icon: '🌁', 
    colorClass: 'text-indigo-300 border-indigo-500/30 bg-indigo-950/30', 
    accentColor: '#818cf8', 
    movementSpeedRatio: 0.5,
    movementPenaltyLabel: '寸步难移 (机动力 50% · 盲目摸索易偏航，低智极易中伏)',
    intelModLabel: '👁️全图防务盲锁！🧠智力≥85触发【八阵遁甲·借雾瞒天】直接奇袭破城；智力<75误入险地溃退！',
    fireAttackAllowed: true,
    waterAttackBoosted: false,
    stealthAmbushBoosted: true,
    modDesc: '弥天重雾：十步之内难辨人兽，敌城防务全盘隐去！低智力将领极易迷失山谷遭受伏击；绝代军师可借雾潜行，瞒天过海一战定乾坤！' 
  },
  { 
    id: 'windy', 
    name: 'Windy', 
    nameCn: '狂风', 
    icon: '💨', 
    colorClass: 'text-teal-400 border-teal-500/20 bg-teal-500/10', 
    accentColor: '#2dd4bf', 
    movementSpeedRatio: 0.85,
    movementPenaltyLabel: '烈风当面 (机动力 85% · 逆风艰难，顺风轻快)',
    intelModLabel: '飞矢受偏，但顺风火计【赤壁烈焰】爆发焚城连击，杀伤力 +100%！',
    fireAttackAllowed: true,
    waterAttackBoosted: false,
    stealthAmbushBoosted: false,
    modDesc: '狂风呼啸：偏斜远程飞矢导致胜负变数上升，但顺风火攻将引发焚城烈焰狂暴连击效果！' 
  },
  { 
    id: 'snow', 
    name: 'Blizzard', 
    nameCn: '暴雪', 
    icon: '❄️', 
    colorClass: 'text-cyan-200 border-cyan-400/30 bg-cyan-950/25', 
    accentColor: '#a5f3fc', 
    movementSpeedRatio: 0.4,
    movementPenaltyLabel: '严寒封道 (机动力 40% · 冻土深雪，粮草消耗加剧)',
    intelModLabel: '关塞冻结：兵卒士气极易动摇，智谋【绝粮道】与【坚守待援】战法大幅增强',
    fireAttackAllowed: true,
    waterAttackBoosted: false,
    stealthAmbushBoosted: false,
    modDesc: '漫天飞雪：天寒地冻，关隘封锁！粮秣输送艰难，非具装名将易遭冻馁，唯智勇双全者方能克关。' 
  }
];

interface TacticalMapProps {
  selectedScenario: CampaignScenario;
  officers: Officer[];
  onSelectOfficer?: (officers: Officer) => void;
  soundEnabled?: boolean;
  gameYear?: number;
  gameMonth?: number;
  gameXun?: number;
  isAutoTime?: boolean;
  multiplayerEnabled?: boolean;
  playerFactions?: string[];
  playerFactionId?: string;
  protagonistId?: string;
  rpgCharacters?: Record<string, RpgCharacter>;
  onRpgCharactersChange?: React.Dispatch<React.SetStateAction<Record<string, RpgCharacter>>>;
  onBattleXp?: (amount: number) => void;
  quests?: Quest[];
  questStates?: QuestState[];
  onCompleteQuestObjective?: (questId: string, objectiveId: string) => void;
  currentCityId?: string;
  onSetCurrentCity?: (cityName: string) => void;
  playerGold?: number;
  onGoldChange?: React.Dispatch<React.SetStateAction<number>>;
  cityTroops?: Record<string, number>;
  onCityTroopsChange?: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  diplomacyState?: DiplomacyState;
  seasonId?: SeasonId;
  weatherId?: WeatherId;
  onWeatherChange?: (weather: WeatherId) => void;
  onBattleActiveChange?: (active: boolean) => void;
  requestedMapTab?: {
    tab: 'svg-map' | 'cities-all' | 'city-view' | 'war-mode' | 'global-trade' | 'diplomacy' | 'disasters' | 'migrations' | 'world-2026' | '3d-viewer';
    nonce: number;
  };
  onMapTabChange?: (
    tab: 'svg-map' | 'cities-all' | 'city-view' | 'war-mode' | 'global-trade' | 'diplomacy' | 'disasters' | 'migrations' | 'world-2026' | '3d-viewer'
  ) => void;
  onCityOwnershipChange?: (ownership: Record<string, string>) => void;
  onExecuteDiplomacyMission?: (input: {
    playerFaction: string;
    targetFaction: string;
    missionType: DiplomaticMissionType;
    envoy?: Officer | null;
    giftAmount?: number;
  }) => { ok: boolean; error?: string; entry?: DiplomaticLogEntry };
  onCancelDiplomaticPact?: (input: {
    playerFaction: string;
    targetFaction: string;
    pactType: 'trade_pact' | 'alliance';
  }) => void;
  onActiveDisasterChange?: (disaster: AlertActiveDisaster | null) => void;
  initialBattleVisual?: ExpeditionBattleVisual & { step: number };
  onStartCoupDuel?: (challenge: CoupChallenge) => void;
  coupResolution?: CoupResolution | null;
  initialCityHeads?: Record<string, string>;
  factions?: Faction[];
}

export default function TacticalMap({ 
  selectedScenario, 
  officers, 
  onSelectOfficer,
  soundEnabled = false,
  gameYear,
  gameMonth,
  gameXun,
  isAutoTime = true,
  multiplayerEnabled = false,
  playerFactions: initialPlayerFactions,
  playerFactionId,
  protagonistId,
  rpgCharacters,
  onRpgCharactersChange,
  onBattleXp,
  quests: initialQuests,
  questStates: initialQuestStates,
  onCompleteQuestObjective,
  currentCityId,
  onSetCurrentCity,
  playerGold: controlledPlayerGold,
  onGoldChange,
  cityTroops: controlledCityTroops,
  onCityTroopsChange,
  diplomacyState,
  seasonId: controlledSeasonId,
  weatherId: controlledWeatherId,
  onWeatherChange,
  onBattleActiveChange,
  requestedMapTab,
  onMapTabChange,
  onCityOwnershipChange,
  onExecuteDiplomacyMission,
  onCancelDiplomaticPact,
  onActiveDisasterChange,
  initialBattleVisual,
  onStartCoupDuel,
  coupResolution,
  initialCityHeads,
  factions: FACTIONS = DEFAULT_FACTIONS,
}: TacticalMapProps) {
  const [mapTab, setMapTab] = useState<'svg-map' | 'cities-all' | 'city-view' | 'war-mode' | 'global-trade' | 'diplomacy' | 'disasters' | 'migrations' | 'world-2026' | '3d-viewer'>(
    () => requestedMapTab?.tab ?? 'svg-map'
  );
  useEffect(() => {
    if (requestedMapTab) {
      setMapTab(requestedMapTab.tab);
    }
  }, [requestedMapTab?.nonce, requestedMapTab?.tab]);
  useEffect(() => {
    onMapTabChange?.(mapTab);
  }, [mapTab, onMapTabChange]);
  const [tradeFaction, setTradeFaction] = useState('ronin');
  const [tradeLogs, setTradeLogs] = useState<string[]>([]);
  const [disasterState, setDisasterState] = useState<DisasterState>(() => createInitialDisasterState());
  const [migrationState, setMigrationState] = useState<MigrationState>(() => createInitialMigrationState());
  const [worldState, setWorldState] = useState<WorldState>(() => createWorldState(FACTIONS));
  const [countryDebts, setCountryDebts] = useState<Record<string, number>>(() => createCountryDebts(FACTIONS));
  const [localWeatherId, setLocalWeatherId] = useState<WeatherId>('sunny');
  const weatherId = controlledWeatherId ?? localWeatherId;
  const setWeatherId = (nextWeather: WeatherId) => {
    if (onWeatherChange) {
      onWeatherChange(nextWeather);
    } else {
      setLocalWeatherId(nextWeather);
    }
  };
  const [selectedTheater, setSelectedTheater] = useState<AsiaTheater>('all');
  const [selectedCityTypeFilter, setSelectedCityTypeFilter] = useState<'all' | CityType>('all');
  const [showFactionLegend, setShowFactionLegend] = useState(true);
  const [selectedFactionFilter, setSelectedFactionFilter] = useState<string>('all');
  const [show190Border, setShow190Border] = useState(false);
  const [showTradeRoutes, setShowTradeRoutes] = useState(false);
  const [showMigrations, setShowMigrations] = useState(true);
  const [showTopography, setShowTopography] = useState(false);
  const [isWideView, setIsWideView] = useState(false);
  // Interactive pan & zoom for the tactical map canvas
  const [mapZoom, setMapZoom] = useState(1);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 50 });
  const [mapPan, setMapPan] = useState({ x: 0, y: 0 });
  const [isPanningMap, setIsPanningMap] = useState(false);
  const [hoveredCityId, setHoveredCityId] = useState<string | null>(null);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const clampPan = (zoom: number, panX: number, panY: number) => {
    const maxOffset = Math.max(0, (zoom - 1) * 42);
    return {
      x: Math.min(maxOffset, Math.max(-maxOffset, panX)),
      y: Math.min(maxOffset, Math.max(-maxOffset, panY)),
    };
  };
  const resetMapZoom = () => {
    setMapZoom(1);
    setZoomOrigin({ x: 50, y: 50 });
    setMapPan({ x: 0, y: 0 });
    setSelectedTheater('all');
  };
  const adjustMapZoom = (delta: number) => {
    setMapZoom(prev => {
      const next = Number(Math.min(3, Math.max(1, prev + delta)).toFixed(1));
      if (next <= 1) {
        setZoomOrigin({ x: 50, y: 50 });
        setMapPan({ x: 0, y: 0 });
      } else {
        setMapPan(p => clampPan(next, p.x, p.y));
      }
      return next;
    });
  };
  const handleTheaterChange = (nextTheater: AsiaTheater) => {
    setSelectedTheater(nextTheater);
    const viewport = getTheaterZoomViewport(nextTheater, CITIES);
    setMapZoom(viewport.scale);
    setZoomOrigin(viewport.origin);
    setMapPan({ x: 0, y: 0 });
  };
  const handleMapZoomDblClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mapZoom > 1) {
      resetMapZoom();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    setZoomOrigin({
      x: Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100)),
      y: Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100)),
    });
    setMapPan({ x: 0, y: 0 });
    setMapZoom(2.5);
  };
  const handleMapPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mapZoom <= 1 || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, [id^="city-node-"]')) return;
    panStartRef.current = { x: e.clientX, y: e.clientY, panX: mapPan.x, panY: mapPan.y };
    setIsPanningMap(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const handleMapPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!panStartRef.current || mapZoom <= 1) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dxPct = ((e.clientX - panStartRef.current.x) / Math.max(1, rect.width)) * 100;
    const dyPct = ((e.clientY - panStartRef.current.y) / Math.max(1, rect.height)) * 100;
    setMapPan(clampPan(mapZoom, panStartRef.current.panX + dxPct, panStartRef.current.panY + dyPct));
  };
  const handleMapPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (panStartRef.current) {
      panStartRef.current = null;
      setIsPanningMap(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };
  const [cityOwnership, setCityOwnership] = useState<Record<string, string>>(() => 
    getScenarioDefaultOwnership(selectedScenario.id)
  );
  useEffect(() => {
    onCityOwnershipChange?.(cityOwnership);
  }, [cityOwnership, onCityOwnershipChange]);
  const { activeFactions: activeMapFactions, neutralCount: neutralMapCityCount } = useMemo(
    () => getActiveMapFactions(cityOwnership, FACTIONS, CITIES),
    [cityOwnership],
  );
  useEffect(() => {
    if (selectedFactionFilter === 'all') return;
    const stillHasCities =
      selectedFactionFilter === 'ronin'
        ? neutralMapCityCount > 0
        : activeMapFactions.some(entry => entry.faction.id === selectedFactionFilter);
    if (!stillHasCities) {
      setSelectedFactionFilter('all');
    }
  }, [selectedFactionFilter, activeMapFactions, neutralMapCityCount]);
  const [cityHeads, setCityHeads] = useState<Record<string, string>>(
    () =>
      initialCityHeads ??
      createDefaultCityHeads({
        cities: CITIES,
        cityOwnership,
        officers,
        factions: FACTIONS,
      }),
  );
  const prevScenarioIdRef = useRef<string>(selectedScenario.id);
  const prevOfficerFactionsRef = useRef<Record<string, string>>(
    Object.fromEntries(officers.map(o => [o.id, o.factionId])),
  );
  useEffect(() => {
    const prevFactions = prevOfficerFactionsRef.current;
    const switchedOfficerIds = new Set<string>();
    const nextFactions: Record<string, string> = {};
    for (const o of officers) {
      nextFactions[o.id] = o.factionId;
      if (prevFactions[o.id] && prevFactions[o.id] !== o.factionId) {
        switchedOfficerIds.add(o.id);
      }
    }
    prevOfficerFactionsRef.current = nextFactions;
    if (switchedOfficerIds.size === 0) return;
    setCityHeads(prev => {
      let changed = false;
      const next = { ...prev };
      for (const [cid, oid] of Object.entries(next)) {
        if (switchedOfficerIds.has(oid)) {
          delete next[cid];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [officers]);
  const [dissolvedFactionIds, setDissolvedFactionIds] = useState<string[]>([]);
  const [politicsNotice, setPoliticsNotice] = useState<{ kind: 'claim' | 'coup' | 'dissolve'; text: string } | null>(null);
  const [inlineCoupChallenge, setInlineCoupChallenge] = useState<CoupChallenge | null>(null);
  const coupNonceRef = useRef<number>(0);
  const lastAppliedCoupNonceRef = useRef<number>(0);
  const [activeWarBattle, setActiveWarBattle] = useState<ActiveWarBattle | null>(null);
  const warBattleNonceRef = useRef<number>(0);
  const [aiCounterAttackOn, setAiCounterAttackOn] = useState(true);
  const [warPacing, setWarPacing] = useState<WarPacingId>('low');
  const lastPlayerWarEndedAtRef = useRef<number>(0);
  const lastCounterAttackAtRef = useRef<number>(0);
  const [pendingCounterAttack, setPendingCounterAttack] = useState<{
    plan: AiCounterAttackPlan;
    reasonLabel: string;
  } | null>(null);

  const [fallbackCityTroops, setFallbackCityTroops] = useState<Record<string, number>>(() => createCityTroopLedger(CITIES));
  const cityTroops = controlledCityTroops ?? fallbackCityTroops;
  const setCityTroops = onCityTroopsChange ?? setFallbackCityTroops;

  // City View / Interior Facility states
  const [selectedFacility, setSelectedFacility] = useState<'palace' | 'market' | 'tavern' | 'barracks' | 'gate'>('palace');
  const [hoveredFacility, setHoveredFacility] = useState<'palace' | 'market' | 'tavern' | 'barracks' | 'gate' | null>(null);
  const [cityStats, setCityStats] = useState<Record<string, { prosperity: number; defense: number; grain: number; population: number }>>(() => {
    const stats: Record<string, { prosperity: number; defense: number; grain: number; population: number }> = {};
    CITIES.forEach(c => {
      const isMetropolis = c.tier === 'metropolis';
      const isMajor = c.basePopulation >= 180000;
      stats[c.id] = {
        prosperity: isMetropolis ? 88 : isMajor ? 78 : 68,
        defense: isMetropolis ? 86 : isMajor ? 78 : 70,
        grain: Math.round(c.basePopulation / 90),
        population: c.basePopulation,
      };
    });
    return stats;
  });

  const [localPlayerGold, setLocalPlayerGold] = useState<number>(1500);
  const playerGold = controlledPlayerGold !== undefined ? controlledPlayerGold : localPlayerGold;
  const setPlayerGold = onGoldChange ?? setLocalPlayerGold;
  const [playerInventory, setPlayerInventory] = useState<string[]>([]);
  const [interiorLogs, setInteriorLogs] = useState<string[]>(['你已勒马顿足，进入华夏古都，巡察九郡风物。']);
  const [mapToast, setMapToast] = useState<{ id: number; tone: 'info' | 'warn' | 'success'; text: string } | null>(null);
  const mapToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pushMapToast = (text: string, tone: 'info' | 'warn' | 'success' = 'info') => {
    if (mapToastTimerRef.current) clearTimeout(mapToastTimerRef.current);
    setMapToast({ id: Date.now(), tone, text });
    mapToastTimerRef.current = setTimeout(() => {
      setMapToast(null);
      mapToastTimerRef.current = null;
    }, 6500);
  };
  useEffect(() => () => {
    if (mapToastTimerRef.current) clearTimeout(mapToastTimerRef.current);
  }, []);
  const [localQuestStates, setLocalQuestStates] = useState<QuestState[]>(INITIAL_QUEST_STATES);
  const questStates = onCompleteQuestObjective ? (initialQuestStates ?? INITIAL_QUEST_STATES) : localQuestStates;
  const completedQuestIdsRef = useRef<Set<string>>(new Set());

  // Apply gold/grain rewards when a quest completes. TacticalMap owns the economy
  // state (playerGold / cityStats), so it pays those rewards here; XP/officer/
  // equipment rewards are paid by App.
  useEffect(() => {
    const questList = initialQuests ?? [];
    for (const qs of questStates) {
      if (qs.status !== 'completed' || completedQuestIdsRef.current.has(qs.questId)) continue;
      completedQuestIdsRef.current.add(qs.questId);
      const quest = questList.find(q => q.id === qs.questId);
      const { gold, grain } = quest?.rewards ?? {};
      if (gold) {
        setPlayerGold(prev => prev + gold);
        setInteriorLogs(prev => [`【任务奖励】${quest?.title} · 获得黄金 ${gold.toLocaleString()} 金`, ...prev]);
      }
      if (grain) {
        const targetId = quest?.cityId || 'chengdu';
        setCityStats(prev => {
          const cur = prev[targetId] ?? { prosperity: 65, defense: 70, grain: 1200, population: 82000 };
          return { ...prev, [targetId]: { ...cur, grain: cur.grain + grain } };
        });
        setInteriorLogs(prev => [`【任务奖励】${quest?.title} · 粮草 ${grain.toLocaleString()} 石已入仓（${targetId}）`, ...prev]);
      }
    }
  }, [questStates, initialQuests]);
  const [diceGameResult, setDiceGameResult] = useState<{
    playerRolls: number[];
    opponentRolls: number[];
    playerSum: number;
    opponentSum: number;
    outcome: 'win' | 'loss' | 'draw' | null;
    message: string;
  } | null>(null);

  const MARKET_ITEMS = [
    { name: '方天画戟 (Legendary Halberd)', type: 'weapon', bonus: '武力 +24', desc: '吕布之神兵，挥舞如风崩裂天地。', cost: 700 },
    { name: '青龙偃月刀 (Grescent Glaive)', type: 'weapon', bonus: '武力 +20', desc: '美髯公关羽之重刃，斩颜良诛文丑。', cost: 550 },
    { name: '孙子兵法 (Art of War Scrolls)', type: 'book', bonus: '智力 +20', desc: '兵圣流传战法宝典，深谋者必读。', cost: 450 },
    { name: '传国玉玺 (Imperial Heirloom Seal)', type: 'seal', bonus: '统帅 +25 | 声望 +100', desc: '受命于天，既寿永昌。得之霸业可成！', cost: 950 },
    { name: '的卢名驹 (Hex Mark Steed)', type: 'steed', bonus: '生存 +15 | 疾驰', desc: '刘备跨江天堑之宝马，能乘风一跃三丈。', cost: 350 },
    { name: '一壶杜康古酒 (Premium Du Kang)', type: 'relic', bonus: '交友率 +30%', desc: '何以解忧？唯有杜康。交友对博绝配。', cost: 120 }
  ];

  // Expedition Form state
  const [expeditionOriginId, setExpeditionOriginId] = useState<string>(() =>
    selectedScenario.id === 'present' ? 'rome' : selectedScenario.id === 'coalition' ? 'ye' : 'chengdu'
  );
  const [expeditionTargetId, setExpeditionTargetId] = useState<string>(() =>
    selectedScenario.id === 'present' ? 'pontic_steppe' : selectedScenario.id === 'coalition' ? 'beiping' : 'hanzhong'
  );
  const [selectedGeneralId, setSelectedGeneralId] = useState<string>('');
  const [expeditionTroopCount, setExpeditionTroopCount] = useState<number>(10000);
  
  // Expedition execution states
  const [isExpeditionRunning, setIsExpeditionRunning] = useState(false);
  const [expeditionLogs, setExpeditionLogs] = useState<string[]>([]);
  const [expeditionStep, setExpeditionStep] = useState<number>(-1); // -1: idle, 0: prep, 1: march, 2: skirmish, 3: clash, 4: result
  const [expeditionSuccessRate, setExpeditionSuccessRate] = useState<number>(100);
  const [expeditionBattleVisual, setExpeditionBattleVisual] = useState<ExpeditionBattleVisual | null>(null);
  const [rivalBattleVisual, setRivalBattleVisual] = useState<(ExpeditionBattleVisual & { step: number }) | null>(null);

  const lastDisasterTickKeyRef = useRef<string>('');
  const lastWorldTickKeyRef = useRef<string>('');
  const lastMigrationTickKeyRef = useRef<string>('');
  const lastDebtInterestRef = useRef<{ scenarioId: string; monthSerial: number }>({
    scenarioId: selectedScenario.id,
    monthSerial: (gameYear ?? selectedScenario.year) * 12 + ((gameMonth ?? 1) - 1),
  });

  // Sync ownership when scenario shifts
  useEffect(() => {
    const nextOwnership = getScenarioDefaultOwnership(selectedScenario.id);
    setCityOwnership(nextOwnership);
    // Default cities reset
    if (selectedScenario.id === 'present') {
      setExpeditionOriginId('rome');
      setExpeditionTargetId('pontic_steppe');
    } else if (selectedScenario.id === 'coalition') {
      setExpeditionOriginId('ye');
      setExpeditionTargetId('beiping');
    } else {
      setExpeditionOriginId('chengdu');
      setExpeditionTargetId('hanzhong');
    }
    if (selectedScenario.year !== 2026) {
      setMapTab(prev => (prev === 'world-2026' ? 'svg-map' : prev));
    }
    // Reset expedition, disaster, migration, & 2026 world states
    setIsExpeditionRunning(false);
    setExpeditionLogs([]);
    setExpeditionStep(-1);
    setExpeditionBattleVisual(null);
    clearRivalAnimation();
    setDisasterState(createInitialDisasterState());
    setMigrationState(createInitialMigrationState());
    setWorldState(createWorldState(FACTIONS));
    setDissolvedFactionIds([]);
    if (prevScenarioIdRef.current !== selectedScenario.id) {
      setCityHeads(
        createDefaultCityHeads({
          cities: CITIES,
          cityOwnership: nextOwnership,
          officers,
          factions: FACTIONS,
        }),
      );
      prevScenarioIdRef.current = selectedScenario.id;
    }
    setPoliticsNotice(null);
    setInlineCoupChallenge(null);
    setActiveWarBattle(null);
    setPendingCounterAttack(null);
    lastDisasterTickKeyRef.current = '';
    lastWorldTickKeyRef.current = '';
    lastMigrationTickKeyRef.current = '';
  }, [selectedScenario]);

  const effectiveYear = gameYear ?? selectedScenario.year;
  const effectiveMonth = gameMonth ?? 1;
  const effectiveXun = gameXun ?? 1;
  const activeSeasonId = controlledSeasonId ?? getSeasonFromMonth(effectiveMonth).id;
  const activeSeason = SEASONS[activeSeasonId];
  const disasterTimestamp = `${effectiveYear}年 ${effectiveMonth}月 ${['上旬', '中旬', '下旬'][Math.max(0, Math.min(2, effectiveXun - 1))]}`;
  const currentDisasterTick = disasterCampaignTick(selectedScenario.year, effectiveYear, effectiveMonth, effectiveXun);
  const activeDisasters = getActiveDisasterRecords(disasterState, currentDisasterTick);
  const unresolvedActiveDisasters = activeDisasters.filter(a => !a.record.resolvedChoiceId);
  const firstUnresolvedDisaster = unresolvedActiveDisasters[0] ?? null;
  const firstUnresolvedDisasterKey = firstUnresolvedDisaster
    ? `${firstUnresolvedDisaster.event.id}:${firstUnresolvedDisaster.record.triggeredTick}`
    : '';

  useEffect(() => {
    if (!onActiveDisasterChange) return;
    if (!firstUnresolvedDisaster) {
      onActiveDisasterChange(null);
      return;
    }
    onActiveDisasterChange({
      eventId: firstUnresolvedDisaster.event.id,
      category: firstUnresolvedDisaster.event.category,
      severity: firstUnresolvedDisaster.event.severity,
      title: firstUnresolvedDisaster.event.title,
      description: firstUnresolvedDisaster.event.description,
      affectedCityNames: firstUnresolvedDisaster.record.affectedCityNames,
    });
  }, [firstUnresolvedDisasterKey, onActiveDisasterChange]);

  const unresolvedDisasterCityIds = useMemo(
    () => new Set(unresolvedActiveDisasters.flatMap(a => a.record.affectedCityIds)),
    [unresolvedActiveDisasters],
  );
  const disasterTradePolicy = getDisasterTradePolicy(disasterState, currentDisasterTick);

  const currentWorldTick = campaignTick(effectiveYear, effectiveMonth, effectiveXun);
  const currentMonthSerial = effectiveYear * 12 + (effectiveMonth - 1);

  useEffect(() => {
    if (lastDebtInterestRef.current.scenarioId !== selectedScenario.id) {
      if (effectiveYear !== selectedScenario.year) {
        return;
      }
      lastDebtInterestRef.current = {
        scenarioId: selectedScenario.id,
        monthSerial: currentMonthSerial,
      };
      return;
    }
    if (currentMonthSerial <= lastDebtInterestRef.current.monthSerial) return;
    const monthsElapsed = currentMonthSerial - lastDebtInterestRef.current.monthSerial;
    lastDebtInterestRef.current = {
      scenarioId: selectedScenario.id,
      monthSerial: currentMonthSerial,
    };
    const res = applyMonthlyDebtInterest({
      debts: countryDebts,
      gold: playerGold,
      monthsElapsed,
    });
    if (!res.applied) return;
    setCountryDebts(res.debts);
    setPlayerGold(res.gold);
    const summaryLines = res.charges.map(c => {
      const name = FACTIONS.find(f => f.id === c.countryId)?.name || c.countryId;
      return `【国债月息】${name} · ${monthsElapsed > 1 ? `${monthsElapsed} 个月` : '本月'}利息 ${c.interest.toLocaleString()} 金（实付 ${c.paidFromGold.toLocaleString()} 金${c.addedToDebt > 0 ? `，滚入本金 ${c.addedToDebt.toLocaleString()} 金` : ''}）· 未偿 ${c.nextDebt.toLocaleString()} 金`;
    });
    setTradeLogs(prev => [...summaryLines, ...prev].slice(0, 30));
    setInteriorLogs(prev => [...summaryLines, ...prev].slice(0, 40));
  }, [selectedScenario.id, selectedScenario.year, effectiveYear, currentMonthSerial, countryDebts, playerGold, setPlayerGold]);
  const pending2026Events = selectedScenario.year === 2026
    ? EVENTS_2026.filter(e => worldState.occurred.includes(e.id) && !(e.id in worldState.responses))
    : [];

  useEffect(() => {
    const tickKey = `${selectedScenario.year}:${effectiveYear}:${effectiveMonth}:${effectiveXun}`;
    if (lastWorldTickKeyRef.current === tickKey) return;
    lastWorldTickKeyRef.current = tickKey;

    if (selectedScenario.year !== 2026) return;
    const nextWorld = advanceWorld(worldState, selectedScenario.year, currentWorldTick);
    if (nextWorld !== worldState) {
      const newlyOccurred = nextWorld.occurred.filter(id => !worldState.occurred.includes(id));
      setWorldState(nextWorld);
      if (newlyOccurred.length > 0) {
        setInteriorLogs(logs => [
          ...newlyOccurred.map(id => {
            const ev = EVENTS_2026.find(e => e.id === id);
            return `🌐 【2026 全球局势】${ev?.title || id}：${ev?.description || ''}`;
          }),
          ...logs,
        ].slice(0, 40));
      }
    }
  }, [selectedScenario.year, effectiveYear, effectiveMonth, effectiveXun, currentWorldTick, worldState]);

  const handleRespondWorldEvent = (eventId: string, choiceIndex: number) => {
    const ev = EVENTS_2026.find(e => e.id === eventId);
    const choice = ev?.choices[choiceIndex];
    const next = respondToEvent(worldState, eventId, choiceIndex);
    if (next === worldState) return;
    setWorldState(next);
    if (ev && choice) {
      setInteriorLogs(prev => [`🌐 【2026 外交抉择】${ev.title} → 采纳「${choice.label}」（${choice.summary}）`, ...prev].slice(0, 40));
    }
  };

  const getTradeWorldPolicy = (sourceFactionId: string, partnerFactionId: string) => {
    if (selectedScenario.year !== 2026) {
      return { multiplier: 1, blocked: false, relation: 0, stability: 70 };
    }
    return worldTradePolicy(worldState, sourceFactionId, partnerFactionId, currentWorldTick);
  };

  useEffect(() => {
    const tickKey = `${selectedScenario.year}:${effectiveYear}:${effectiveMonth}:${effectiveXun}`;
    if (lastDisasterTickKeyRef.current === tickKey) return;
    lastDisasterTickKeyRef.current = tickKey;

    const advanced = advanceDisasters({
      state: disasterState,
      scenarioYear: selectedScenario.year,
      year: effectiveYear,
      month: effectiveMonth,
      xun: effectiveXun,
      cities: CITIES,
      cityStats,
    });

    if (advanced.newlyTriggered.length > 0) {
      setDisasterState(advanced.state);
      setCityStats(advanced.cityStats);
      if (advanced.weatherOverride) {
        setWeatherId(advanced.weatherOverride);
      }
      setInteriorLogs(logs => [
        ...advanced.newlyTriggered.map(e => `⚠️ 【历史天灾突发】${e.title}：${e.description}`),
        ...logs,
      ].slice(0, 40));
    }
  }, [selectedScenario.year, effectiveYear, effectiveMonth, effectiveXun, disasterState, cityStats]);

  const handleManualTriggerDisaster = (event: HistoricalDisasterEvent) => {
    const res = applyDisasterEvent({
      state: disasterState,
      event,
      cities: CITIES,
      cityStats,
      tick: Math.max(0, currentDisasterTick),
      timestampLabel: disasterTimestamp,
    });
    if (!res.applied) return;
    setDisasterState(res.state);
    setCityStats(res.cityStats);
    if (res.weatherOverride) {
      setWeatherId(res.weatherOverride);
    }
    setInteriorLogs(prev => [`⚠️ 【历史天灾演练】${event.title}（${res.record?.affectedCityNames.join('、')}）`, ...prev].slice(0, 40));
  };

  const handleRespondToDisaster = (eventId: string, choiceId: string) => {
    const res = respondToDisaster({
      state: disasterState,
      eventId,
      choiceId,
      cityStats,
      gold: playerGold,
      timestampLabel: disasterTimestamp,
    });
    if (!res.ok) return res.error;
    setDisasterState(res.state);
    setCityStats(res.cityStats);
    setPlayerGold(res.gold);
    setInteriorLogs(prev => [res.state.logs[0], ...prev].slice(0, 40));
  };

  useEffect(() => {
    const tickKey = `${selectedScenario.year}:${effectiveYear}:${effectiveMonth}:${effectiveXun}`;
    if (lastMigrationTickKeyRef.current === tickKey) return;
    lastMigrationTickKeyRef.current = tickKey;

    const advanced = advanceMigrations({
      state: migrationState,
      cities: CITIES,
      cityStats,
      cityOwnership,
      activeDisasterCityIds: unresolvedDisasterCityIds,
      officers,
      currentTick: Math.max(0, currentDisasterTick),
      timestampLabel: disasterTimestamp,
    });

    if (advanced.state !== migrationState) {
      setMigrationState(advanced.state);
      if (advanced.newWaves.length > 0) {
        setCityStats(advanced.cityStats);
        setInteriorLogs(logs => [
          ...advanced.newWaves.map(w => `🚶 【流民迁徙】${w.summary}`),
          ...logs,
        ].slice(0, 40));
      }
    }
  }, [
    selectedScenario.year,
    effectiveYear,
    effectiveMonth,
    effectiveXun,
    currentDisasterTick,
    disasterTimestamp,
    migrationState,
    cityStats,
    cityOwnership,
    unresolvedDisasterCityIds,
    officers,
  ]);

  const handleExecuteResettlement = (
    fromCityId: string,
    toCityId: string,
    amount: number,
  ) => {
    const res = executeResettlement({
      state: migrationState,
      fromCityId,
      toCityId,
      amount,
      cities: CITIES,
      cityStats,
      cityOwnership,
      playerFactionId: ownFactionId,
      gold: playerGold,
      currentTick: Math.max(0, currentDisasterTick),
      timestampLabel: disasterTimestamp,
    });
    if (!res.ok) return res.error;
    setMigrationState(res.state);
    setCityStats(res.cityStats);
    setPlayerGold(res.gold);
    if (res.state.logs[0]) {
      setInteriorLogs(prev => [res.state.logs[0], ...prev].slice(0, 40));
    }
  };

  const [localCityName, setLocalCityName] = useState<string>('洛阳');
  const activeCityName = currentCityId || localCityName;
  const selectedCity = activeCityName
    ? CITIES.find(c => c.name === activeCityName) || CITIES.find(c => c.id === 'luoyang') || CITIES[0]
    : CITIES.find(c => c.id === 'luoyang') || CITIES[0];
  const selectedCityControllerId = cityOwnership[selectedCity.id] || 'ronin';
  const selectedCityController = FACTIONS.find(f => f.id === selectedCityControllerId) || FACTIONS[5];

  // Stationed generals at currently selected city (based on faction ownership)
  const stationedOfficers = officers.filter(o => o.factionId === selectedCityControllerId);

  // Expedition Origin cities restricted to the player's own active faction
  const rawOwnFactionId = playerFactionId ?? initialPlayerFactions?.[0];
  const ownFactionId =
    rawOwnFactionId && !dissolvedFactionIds.includes(rawOwnFactionId)
      ? rawOwnFactionId
      : rawOwnFactionId && dissolvedFactionIds.includes(rawOwnFactionId)
        ? 'ronin'
        : rawOwnFactionId;
  const cityActionState = useMemo(
    () =>
      getCityControllerActionState({
        cityId: selectedCity.id,
        cityOwnership,
        cities: CITIES,
        factions: FACTIONS,
        officers,
        cityHeads,
        protagonistId,
        playerFactionId,
        playerFactions: initialPlayerFactions,
        dissolvedFactionIds,
      }),
    [
      selectedCity.id,
      cityOwnership,
      officers,
      cityHeads,
      protagonistId,
      playerFactionId,
      initialPlayerFactions,
      dissolvedFactionIds,
    ],
  );
  const bannerFaction =
    FACTIONS.find(f => f.id === cityActionState.bannerFactionId) || FACTIONS[0];
  const activePlayerFaction =
    FACTIONS.find(f => f.id === cityActionState.activePlayerFactionId) || FACTIONS[FACTIONS.length - 1];
  const claimFactionId =
    cityActionState.activePlayerFactionId !== 'ronin'
      ? cityActionState.activePlayerFactionId
      : cityActionState.bannerFactionId;
  const claimFactionOfficers = useMemo(() => {
    const occupiedByOtherCity = new Set(
      Object.entries(cityHeads)
        .filter(([cid]) => cid !== selectedCity.id)
        .map(([, oid]) => oid),
    );
    return officers
      .filter(o => o.factionId === claimFactionId && !occupiedByOtherCity.has(o.id))
      .sort((a, b) => (b.stats.leadership + b.stats.politics) - (a.stats.leadership + a.stats.politics));
  }, [officers, claimFactionId, cityHeads, selectedCity.id]);
  const selectedCityHeadOfficer = cityActionState.cityHeadOfficerId
    ? officers.find(o => o.id === cityActionState.cityHeadOfficerId)
    : undefined;
  const ownCities = useMemo(
    () =>
      ownFactionId
        ? CITIES.filter(c => (cityOwnership[c.id] || 'ronin') === ownFactionId)
        : CITIES,
    [ownFactionId, cityOwnership],
  );
  const effectiveExpeditionOriginId = ownCities.some(c => c.id === expeditionOriginId)
    ? expeditionOriginId
    : (ownCities[0]?.id ?? '');

  useEffect(() => {
    if (effectiveExpeditionOriginId !== expeditionOriginId) {
      setExpeditionOriginId(effectiveExpeditionOriginId);
    }
  }, [effectiveExpeditionOriginId, expeditionOriginId]);

  const nearbyTargetCities = useMemo(
    () => getNearbyTargetCities(effectiveExpeditionOriginId),
    [effectiveExpeditionOriginId],
  );
  const effectiveExpeditionTargetId = nearbyTargetCities.some(c => c.id === expeditionTargetId)
    ? expeditionTargetId
    : (nearbyTargetCities[0]?.id ?? '');

  useEffect(() => {
    if (effectiveExpeditionTargetId !== expeditionTargetId) {
      setExpeditionTargetId(effectiveExpeditionTargetId);
    }
  }, [effectiveExpeditionTargetId, expeditionTargetId]);

  const playerCombatantFactions = useMemo(() => {
    if (multiplayerEnabled && initialPlayerFactions && initialPlayerFactions.length > 0) {
      return initialPlayerFactions.filter(
        id => id && id !== 'ronin' && !dissolvedFactionIds.includes(id),
      );
    }
    return ownFactionId && ownFactionId !== 'ronin' ? [ownFactionId] : [];
  }, [multiplayerEnabled, initialPlayerFactions, dissolvedFactionIds, ownFactionId]);

  // Potential expeditions leaders available at Origin city's owner faction
  const originControllerId = effectiveExpeditionOriginId
    ? (cityOwnership[effectiveExpeditionOriginId] || 'ronin')
    : (ownFactionId || 'ronin');
  const leadersAvailable = officers.filter(o => o.factionId === originControllerId);
  const originAvailableTroops = cityTroops[effectiveExpeditionOriginId] ?? 0;
  const selectedAttackingTroops = clampAttackingTroops(expeditionTroopCount, originAvailableTroops);

  useEffect(() => {
    setExpeditionTroopCount(Math.min(10000, cityTroops[effectiveExpeditionOriginId] ?? 0));
  }, [effectiveExpeditionOriginId]);

  useEffect(() => {
    const battleAttacker = activeWarBattle?.attackerFactionId ?? originControllerId;
    const battleDefender =
      activeWarBattle?.defenderFactionId ?? (cityOwnership[effectiveExpeditionTargetId] || 'ronin');
    const activePlayerWar =
      mapTab === 'war-mode' &&
      battleAttacker !== battleDefender &&
      (Boolean(activeWarBattle) || ownCities.length > 0) &&
      isPlayerFactionInBattle({
        attackerFactionId: battleAttacker,
        defenderFactionId: battleDefender,
        playerFactionId: ownFactionId,
        playerFactions: playerCombatantFactions,
      });
    onBattleActiveChange?.(activePlayerWar);
  }, [
    mapTab,
    activeWarBattle,
    originControllerId,
    effectiveExpeditionTargetId,
    cityOwnership,
    ownCities.length,
    ownFactionId,
    playerCombatantFactions,
    onBattleActiveChange,
  ]);

  const handleCountryDebt = (amount: number, action: 'borrow' | 'repay') => {
    const result = changeCountryDebt(countryDebts, tradeFaction, playerGold, amount, action);
    if (!result.ok) return result.error;
    setCountryDebts(result.debts);
    setPlayerGold(result.gold);
    const name = FACTIONS.find(faction => faction.id === tradeFaction)?.name || tradeFaction;
    setTradeLogs(prev => [`【国债】${name} · ${action === 'borrow' ? '借入' : '偿还'} ${amount.toLocaleString()} 金 · 未偿 ${result.debts[tradeFaction].toLocaleString()} 金`, ...prev].slice(0, 30));
  };

  const handleGlobalTrade = (sourceId: string, partnerId: string, quantity: number, side: 'buy' | 'sell') => {
    const source = CITIES.find(city => city.id === sourceId);
    const partner = CITIES.find(city => city.id === partnerId);
    const sourceStores = cityStats[sourceId];
    const partnerStores = cityStats[partnerId];
    if (!source || !partner || !sourceStores || !partnerStores) return '商路不可用。';
    const tradePactDiscount = Boolean(
      diplomacyState && hasTradePact(diplomacyState, tradeFaction, cityOwnership[partnerId])
    );
    const worldPolicy = getTradeWorldPolicy(tradeFaction, cityOwnership[partnerId]);
    const combinedFreightMultiplier = Math.round(disasterTradePolicy.freightMultiplier * worldPolicy.multiplier * 100) / 100;
    const result = executeTrade({ source, partner, sourceStores, partnerStores, quantity, side,
      sourceOwner: cityOwnership[sourceId], partnerOwner: cityOwnership[partnerId], playerFaction: tradeFaction, gold: playerGold, tradePactDiscount, freightMultiplier: combinedFreightMultiplier, tradeBlocked: worldPolicy.blocked });
    if (!result.ok) return result.error;
    setPlayerGold(result.gold);
    setCityStats(prev => ({ ...prev,
      [sourceId]: { ...prev[sourceId], grain: result.sourceGrain },
      [partnerId]: { ...prev[partnerId], grain: result.partnerGrain },
    }));
    const log = `${source.name} ↔ ${partner.name} · ${side === 'buy' ? '购入' : '出售'} ${quantity.toLocaleString()} 石 · ${side === 'buy' ? '支付' : '净得'} ${result.quote.total} 金（运费 ${result.quote.fee} 金）`;
    setTradeLogs(prev => [log, ...prev].slice(0, 30));
    setInteriorLogs(prev => [`【全球贸易】${log}`, ...prev]);
  };

  // Auto-select first leader when origin changes
  useEffect(() => {
    if (leadersAvailable.length > 0) {
      setSelectedGeneralId(leadersAvailable[0].id);
    } else {
      setSelectedGeneralId('');
    }
  }, [expeditionOriginId, cityOwnership]);

  // ===== AI Autoplay (built-in rules) =====
  const [autoPlay, setAutoPlay] = useState(false);
  const [autoFaction, setAutoFaction] = useState<string>('');
  const [autoPending, setAutoPending] = useState<string | null>(null); // best general id to use
  const [autoStatus, setAutoStatus] = useState<string>('');

  const toggleAutoPlay = () => {
    if (autoPlay) {
      setAutoPlay(false);
      setAutoPending(null);
      setAutoStatus('AI 已停止托管');
      return;
    }
    const faction =
      ownFactionId && ownFactionId !== 'ronin'
        ? ownFactionId
        : (cityOwnership[expeditionOriginId] || 'ronin');
    setAutoFaction(faction);
    setAutoPlay(true);
    const fName = FACTIONS.find(f => f.id === faction)?.name || faction;
    setAutoStatus(`AI 接管【${fName}】，正在筹划第一次出征…`);
  };

  const [autoPlannedTroops, setAutoPlannedTroops] = useState<number | null>(null);

  // Plan the next move whenever idle
  useEffect(() => {
    if (!autoPlay || autoPending) return;
    if (mapTab === 'war-mode') return;
    if (isExpeditionRunning && expeditionStep !== 4) return;
    const timer = setTimeout(() => {
      const owned = CITIES.filter(c => cityOwnership[c.id] === autoFaction);
      const enemies = CITIES.filter(c => (cityOwnership[c.id] || 'ronin') !== autoFaction);
      if (owned.length === 0) {
        setAutoPlay(false);
        setAutoStatus('💀 我方城池尽失，AI 托管结束。');
        return;
      }
      if (enemies.length === 0) {
        setAutoPlay(false);
        setAutoStatus('👑 天下一统！AI 托管结束。');
        return;
      }
      const plan = planAiTurn({
        factionId: autoFaction,
        cityOwnership,
        cities: CITIES,
        cityStats,
        cityTroops,
        officers,
        diplomacyState,
        seasonId: activeSeasonId,
        weatherId,
      });
      if (plan.action === 'fortify') {
        const cityName = CITIES.find(c => c.id === plan.cityId)?.name || plan.cityId;
        setCityStats(prev => {
          const cur = prev[plan.cityId];
          return cur
            ? {
                ...prev,
                [plan.cityId]: {
                  ...cur,
                  defense: Math.min(100, cur.defense + plan.defenseGain),
                  grain: cur.grain + plan.grainGain,
                },
              }
            : prev;
        });
        if (plan.troopGain > 0) {
          setCityTroops(prev => ({
            ...prev,
            [plan.cityId]: (prev[plan.cityId] ?? 0) + plan.troopGain,
          }));
        }
        setAutoStatus(
          `🛡️ AI 托管：暂缓攻势，整顿 [${cityName}] 城防与兵备（防备 +${plan.defenseGain}，募兵 +${plan.troopGain.toLocaleString()}）`,
        );
        return;
      }
      if (plan.action !== 'attack') return;
      const origCity = CITIES.find(c => c.id === plan.originCityId);
      const targCity = CITIES.find(c => c.id === plan.targetCityId);
      setExpeditionOriginId(plan.originCityId);
      setExpeditionTargetId(plan.targetCityId);
      setExpeditionTroopCount(plan.dispatchTroops);
      setAutoPlannedTroops(plan.dispatchTroops);
      setAutoPending(plan.attackingOfficer ? plan.attackingOfficer.id : '');
      setAutoStatus(
        `🤖 AI 决策：自 [${origCity?.name ?? plan.originCityId}] 调兵 ${plan.dispatchTroops.toLocaleString()} 攻打 [${targCity?.name ?? plan.targetCityId}]（胜率 ${plan.estimatedWinChance}%）${plan.attackingOfficer ? `，由 ${plan.attackingOfficer.name} 挂帅` : ''}`,
      );
    }, WAR_PACING_PRESETS[warPacing].autoPlayIntervalMs);
    return () => clearTimeout(timer);
  }, [autoPlay, autoPending, isExpeditionRunning, expeditionStep, cityOwnership, cityStats, cityTroops, autoFaction, officers, diplomacyState, activeSeasonId, weatherId, mapTab, warPacing]);

  // Launch once selections have settled
  useEffect(() => {
    if (!autoPlay || autoPending === null) return;
    if (mapTab === 'war-mode') return;
    if (autoPending && selectedGeneralId !== autoPending) {
      setSelectedGeneralId(autoPending);
      return;
    }
    const t = setTimeout(() => {
      const committed = autoPlannedTroops ?? selectedAttackingTroops;
      setAutoPending(null);
      setAutoPlannedTroops(null);
      if (effectiveExpeditionOriginId && effectiveExpeditionTargetId) {
        executeExpedition(effectiveExpeditionOriginId, effectiveExpeditionTargetId, selectedGeneralId, {
          autoDeploy: true,
          attackingTroops: committed,
          triggerSource: 'autoplay',
        });
      }
    }, 400);
    return () => clearTimeout(t);
  }, [autoPlay, autoPending, autoPlannedTroops, selectedAttackingTroops, selectedGeneralId, expeditionOriginId, expeditionTargetId, mapTab]);

  // ===== Computer rivals: other factions attack on their own =====
  const [rivalsOn, setRivalsOn] = useState(false);
  const [controlledFactions, setControlledFactions] = useState<string[]>(() =>
    playerCombatantFactions.length ? playerCombatantFactions : (initialPlayerFactions || []),
  );
  const [rivalLogs, setRivalLogs] = useState<string[]>([]);
  const rivalAnimTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const isRivalAnimPlayingRef = useRef(false);
  const lastRivalFactionRef = useRef<string | null>(null);

  const clearRivalAnimation = () => {
    for (const t of rivalAnimTimersRef.current) clearTimeout(t);
    rivalAnimTimersRef.current = [];
    isRivalAnimPlayingRef.current = false;
    setRivalBattleVisual(null);
  };

  useEffect(() => {
    return () => {
      for (const t of rivalAnimTimersRef.current) clearTimeout(t);
      rivalAnimTimersRef.current = [];
    };
  }, []);

  const playRivalWarAnimation = ({
    origId,
    targId,
    attackerFactionId,
    defenderFactionId,
    attWins,
    successRate,
    attGeneralName,
    defGeneralName,
    onResolveOwnership,
  }: {
    origId: string;
    targId: string;
    attackerFactionId: string;
    defenderFactionId: string;
    attWins: boolean;
    successRate: number;
    attGeneralName?: string;
    defGeneralName?: string;
    onResolveOwnership?: () => void;
  }) => {
    clearRivalAnimation();
    isRivalAnimPlayingRef.current = true;
    const attFaction = FACTIONS.find(f => f.id === attackerFactionId);
    const defFaction = FACTIONS.find(f => f.id === defenderFactionId);
    const an = attFaction?.name || attackerFactionId;
    const dn = defenderFactionId === 'ronin' ? '在野义军' : defFaction?.name || defenderFactionId;
    const origName = CITIES.find(c => c.id === origId)?.name || origId;
    const targName = CITIES.find(c => c.id === targId)?.name || targId;

    const baseVisual: ExpeditionBattleVisual = {
      origId,
      targId,
      attackerFactionId,
      defenderFactionId,
      attackerFactionName: an,
      defenderFactionName: dn,
      attackerColor: attFaction?.color || '#ef4444',
      defenderColor: defFaction?.color || '#64748b',
      attackerGeneralName: attGeneralName || `${an}主将`,
      defenderGeneralName: defGeneralName || `${dn}守将`,
      isSiege: true,
      siegeWin: attWins,
      successRate,
    };

    if (soundEnabled) playDrumSound();
    setRivalBattleVisual({ ...baseVisual, step: 1 });
    setRivalLogs(prev => [
      `⚔️ 【${an}】自 ${origName} 发兵进逼 ${targName}（${dn}），大地图两军列阵激战！`,
      ...prev,
    ].slice(0, 8));

    const clashTimer = setTimeout(() => {
      if (soundEnabled) playClashSound();
      setRivalBattleVisual({ ...baseVisual, step: 3 });
    }, 650);

    const resolveTimer = setTimeout(() => {
      onResolveOwnership?.();
      setRivalBattleVisual({ ...baseVisual, step: 4 });
      setRivalLogs(prev => [
        attWins
          ? `🏆 【${an}】远征攻克 ${targName}（原属 ${dn}），城池易帜！`
          : `🛡️ 【${an}】攻打 ${targName} 被【${dn}】击退！`,
        ...prev,
      ].slice(0, 8));
    }, 2900);

    const endTimer = setTimeout(() => {
      isRivalAnimPlayingRef.current = false;
      setRivalBattleVisual(null);
    }, 4600);

    rivalAnimTimersRef.current = [clashTimer, resolveTimer, endTimer];
  };

  const toggleRivals = () => {
    if (rivalsOn) {
      setRivalsOn(false);
      clearRivalAnimation();
      return;
    }
    const pf =
      ownFactionId && ownFactionId !== 'ronin'
        ? ownFactionId
        : (cityOwnership[expeditionOriginId] || 'ronin');
    const next = playerCombatantFactions.length ? playerCombatantFactions : [pf];
    setControlledFactions(next);
    setRivalsOn(true);
    const n = next.map(id => FACTIONS.find(f => f.id === id)?.name || id).join('、');
    setRivalLogs([`⚔️ 电脑对手已启动，你执掌【${n}】，诸侯将各自出兵！`]);
  };

  useEffect(() => {
    if (!rivalsOn) return;
    if (mapTab === 'war-mode') return;
    if (isExpeditionRunning && expeditionStep !== 4) return;
    if (isRivalAnimPlayingRef.current) return;
    const timer = setTimeout(() => {
      if (isRivalAnimPlayingRef.current) return;
      const activeHumanFactions = playerCombatantFactions.length
        ? playerCombatantFactions
        : controlledFactions.filter(f => f && f !== 'ronin');
      const rivals = Array.from(new Set(CITIES.map(c => cityOwnership[c.id]).filter(
        f => f && f !== 'ronin' && !activeHumanFactions.includes(f) && officers.some(o => o.factionId === f)
      ))) as string[];
      if (!rivals.length) return;
      const pacingCfg = WAR_PACING_PRESETS[warPacing];
      const playerOnCooldown =
        lastPlayerWarEndedAtRef.current > 0 &&
        Date.now() - lastPlayerWarEndedAtRef.current < pacingCfg.playerSiegeCooldownMs;
      const att = selectNextAiFaction({
        rivals,
        cities: CITIES,
        cityOwnership,
        cityTroops,
        lastActedFactionId: lastRivalFactionRef.current,
      });
      if (!att) return;
      lastRivalFactionRef.current = att;

      const plan = planAiTurn({
        factionId: att,
        cityOwnership,
        cities: CITIES,
        cityStats,
        cityTroops,
        officers,
        diplomacyState,
        seasonId: activeSeasonId,
        weatherId,
        protectedFactionIds: playerOnCooldown ? activeHumanFactions : [],
      });

      const attFaction = FACTIONS.find(f => f.id === att);
      const an = attFaction?.name || att;

      if (plan.action === 'fortify') {
        const fortCityName = CITIES.find(c => c.id === plan.cityId)?.name || plan.cityId;
        setCityStats(prev => {
          const cur = prev[plan.cityId];
          return cur
            ? {
                ...prev,
                [plan.cityId]: {
                  ...cur,
                  defense: Math.min(100, cur.defense + plan.defenseGain),
                  grain: cur.grain + plan.grainGain,
                },
              }
            : prev;
        });
        if (plan.troopGain > 0) {
          setCityTroops(prev => ({
            ...prev,
            [plan.cityId]: (prev[plan.cityId] ?? 0) + plan.troopGain,
          }));
        }
        setRivalLogs(prev => [
          `🛡️ 【${an}】整顿 ${fortCityName} 城防（+${plan.defenseGain}）并征募新卒 ${plan.troopGain.toLocaleString()}，蓄锐待机`,
          ...prev,
        ].slice(0, 8));
        return;
      }

      if (plan.action !== 'attack') return;

      const def = plan.defenderFactionId;
      const defFaction = FACTIONS.find(f => f.id === def);
      const dn = def === 'ronin' ? '在野义军' : defFaction?.name || def;
      const originCity = CITIES.find(c => c.id === plan.originCityId);
      const targetCity = CITIES.find(c => c.id === plan.targetCityId);
      const attGeneral = plan.attackingOfficer;
      const defGeneral = plan.defendingOfficer;
      const playerInvolved = isPlayerFactionInBattle({
        attackerFactionId: att,
        defenderFactionId: def,
        playerFactionId: ownFactionId,
        playerFactions: activeHumanFactions,
      });

      if (playerInvolved) {
        setRivalLogs(prev => [
          `🚨 ⚔️ 【${an}】自 ${originCity?.name ?? plan.originCityId} 点兵 ${plan.dispatchTroops.toLocaleString()} 进犯我方【${targetCity?.name ?? plan.targetCityId}】（${dn}），进入会战迎敌！`,
          ...prev,
        ].slice(0, 8));

        openWarModeForBattle({
          originCityId: plan.originCityId,
          targetCityId: plan.targetCityId,
          attackerFactionId: att,
          defenderFactionId: def,
          attackingOfficerId: attGeneral?.id ?? null,
          defendingOfficerId: defGeneral?.id ?? null,
          autoDeploy: true,
          attackingTroops: plan.dispatchTroops,
          triggerSource: 'rivals',
        });
        return;
      }

      // AI vs AI / neutral clash: resolve using commander power, troop ratio, defense & weather
      const originCityId = plan.originCityId;
      const targetCityId = plan.targetCityId;
      const outcome = resolveAiVsAiBattle({
        attOfficer: attGeneral,
        defOfficer: defGeneral,
        defenderFactionId: def,
        originTroops: cityTroops[originCityId] ?? 10000,
        dispatchTroops: plan.dispatchTroops,
        targetTroops: cityTroops[targetCityId] ?? 8000,
        targetDefense: cityStats[targetCityId]?.defense ?? 70,
        seasonId: activeSeasonId,
        weatherId,
      });

      playRivalWarAnimation({
        origId: originCityId,
        targId: targetCityId,
        attackerFactionId: att,
        defenderFactionId: def,
        attWins: outcome.attWins,
        successRate: outcome.successRate,
        attGeneralName: attGeneral?.name,
        defGeneralName: defGeneral?.name,
        onResolveOwnership: () => {
          setCityOwnership(prev =>
            resolveWarBattleOwnership(
              prev,
              targetCityId,
              outcome.attWins ? 'attacker' : 'defender',
              att,
              def,
            ).nextOwnership,
          );
          setCityTroops(prev => ({
            ...prev,
            [originCityId]: outcome.nextOriginTroops,
            [targetCityId]: outcome.nextTargetTroops,
          }));
          setCityStats(prev => {
            const cur = prev[targetCityId];
            return cur ? { ...prev, [targetCityId]: { ...cur, defense: outcome.nextTargetDefense } } : prev;
          });
        },
      });
    }, WAR_PACING_PRESETS[warPacing].rivalIntervalMs + Math.round(Math.random() * 4000));
    return () => clearTimeout(timer);
  }, [rivalsOn, controlledFactions, playerCombatantFactions, ownFactionId, cityOwnership, cityStats, cityTroops, diplomacyState, activeSeasonId, weatherId, isExpeditionRunning, expeditionStep, officers, mapTab, soundEnabled, warPacing]);

  // Handle faction revision by user (used by directory table picker)
  const handleModifyController = (cityId: string, factionId: string) => {
    setCityOwnership(prev => ({
      ...prev,
      [cityId]: factionId
    }));
  };

  // Appoint or clear the city head (太守) from the player's faction
  const handleAssignCityHead = (cityId: string, officerId: string) => {
    const city = CITIES.find(c => c.id === cityId);
    const res = assignCityHead(cityHeads, cityId, officerId, officers, claimFactionId);
    if (!res.ok) return;
    setCityHeads(res.nextCityHeads);
    if (!officerId) {
      const release = releaseCityIfHeadless({
        cityOwnership,
        cityId,
        cityHeads: res.nextCityHeads,
        officers,
        factionId: claimFactionId,
      });
      if (release.released) {
        setCityOwnership(release.nextOwnership);
        const msg = `因【${city?.name ?? cityId}】已无太守坐镇，该城已脱离 ${bannerFaction.name} 归于无主（在野）。`;
        setPoliticsNotice({ kind: 'dissolve', text: msg });
        setInteriorLogs(prev => [`【城池脱离】${msg}`, ...prev].slice(0, 40));
        return;
      }
      const msg = `已解除【${city?.name ?? cityId}】太守职务。`;
      setPoliticsNotice({ kind: 'claim', text: msg });
      setInteriorLogs(prev => [`【太守任免】${msg}`, ...prev].slice(0, 40));
      return;
    }
    const officer = officers.find(o => o.id === officerId);
    let movedCityName: string | null = null;
    let releasedMovedCity = false;
    if (res.movedFromCityId) {
      movedCityName = CITIES.find(c => c.id === res.movedFromCityId)?.name ?? res.movedFromCityId;
      const movedRelease = releaseCityIfHeadless({
        cityOwnership,
        cityId: res.movedFromCityId,
        cityHeads: res.nextCityHeads,
        officers,
        factionId: claimFactionId,
      });
      if (movedRelease.released) {
        setCityOwnership(movedRelease.nextOwnership);
        releasedMovedCity = true;
      }
    }
    const msg = movedCityName
      ? releasedMovedCity
        ? `已将 ${officer?.name ?? officerId} 由【${movedCityName}】调任为【${city?.name ?? cityId}】太守；【${movedCityName}】因无太守已脱离 ${bannerFaction.name}。`
        : `已将 ${officer?.name ?? officerId} 由【${movedCityName}】调任为【${city?.name ?? cityId}】太守。`
      : `已任命 ${officer?.name ?? officerId} 为【${city?.name ?? cityId}】太守。`;
    setPoliticsNotice({ kind: releasedMovedCity ? 'dissolve' : 'claim', text: msg });
    setInteriorLogs(prev => [`【太守任免】${msg}`, ...prev].slice(0, 40));
  };

  // Claim an unowned (ronin) city for the player's banner faction
  const handleClaimCity = (cityId: string) => {
    if (!cityActionState.isNeighborOfOwnFaction) return;
    const city = CITIES.find(c => c.id === cityId);
    if (!cityActionState.hasFactionHead) {
      const msg = `【${city?.name ?? cityId}】尚未任命 ${bannerFaction.name} 太守，需至少一名本势力将领出任太守方可占领。`;
      setPoliticsNotice({ kind: 'claim', text: msg });
      return;
    }
    const res = applyClaimCity(cityOwnership, cityId, cityActionState.bannerFactionId, {
      cityHeads,
      officers,
    });
    if (!res.ok) return;
    setCityOwnership(res.nextOwnership);
    setDissolvedFactionIds(prev => prev.filter(id => id !== cityActionState.bannerFactionId));
    const headName = selectedCityHeadOfficer?.name;
    const msg = headName
      ? `已由太守 ${headName} 坐镇，宣称占领无主之地【${city?.name ?? cityId}】，归入 ${bannerFaction.name}！`
      : `已宣称占领无主之地【${city?.name ?? cityId}】，归入 ${bannerFaction.name}！`;
    setPoliticsNotice({ kind: 'claim', text: msg });
    setInteriorLogs(prev => [`【宣称占领】${msg}`, ...prev].slice(0, 40));
  };

  const scheduleAiCounterAttack = ({
    ownershipMap,
    aggrievedFactionId,
    aggressorFactionId,
    preferredTargetCityId,
    reasonLabel,
    cityLost = true,
  }: {
    ownershipMap: Record<string, string>;
    aggrievedFactionId: string;
    aggressorFactionId: string;
    preferredTargetCityId?: string;
    reasonLabel: string;
    cityLost?: boolean;
  }) => {
    if (!aiCounterAttackOn) return;
    const now = Date.now();
    if (
      !shouldTriggerAiCounterAttack({
        now,
        lastCounterAttackAt: lastCounterAttackAtRef.current,
        pacing: warPacing,
        cityLost,
        roll: Math.random(),
      })
    ) {
      return;
    }
    const plan = planAiCounterAttack({
      cityOwnership: ownershipMap,
      cities: CITIES,
      officers,
      aggrievedFactionId,
      targetFactionId: aggressorFactionId,
      preferredTargetCityId,
    });
    if (!plan) return;
    lastCounterAttackAtRef.current = now;
    const aggrievedName =
      FACTIONS.find(f => f.id === plan.aggrievedFactionId)?.name ?? plan.aggrievedFactionId;
    const originName = CITIES.find(c => c.id === plan.originCityId)?.name ?? plan.originCityId;
    const targetName = CITIES.find(c => c.id === plan.targetCityId)?.name ?? plan.targetCityId;
    const cmdName =
      (plan.attackingOfficerId && officers.find(o => o.id === plan.attackingOfficerId)?.name) ||
      '守将';
    const alertMsg = `🚨 【AI 发起反击】${aggrievedName} 不甘${reasonLabel}，已点齐 ${originName} 兵马（${cmdName} 挂帅），即刻反扑【${targetName}】！`;
    setPendingCounterAttack({ plan, reasonLabel });
    setPoliticsNotice({ kind: 'coup', text: alertMsg });
    setInteriorLogs(prev => [alertMsg, ...prev].slice(0, 40));
    setRivalLogs(prev => [alertMsg, ...prev].slice(0, 8));
  };

  useEffect(() => {
    if (!aiCounterAttackOn || !pendingCounterAttack) return;
    if (mapTab === 'war-mode') return;
    const timer = setTimeout(() => {
      const { plan } = pendingCounterAttack;
      setPendingCounterAttack(null);
      const counterTroops = computeRecommendedExpeditionTroops({
        originTroops: cityTroops[plan.originCityId] ?? 0,
        targetTroops: cityTroops[plan.targetCityId] ?? 0,
        targetDefense: cityStats[plan.targetCityId]?.defense ?? 70,
        isCounterAttack: true,
      });
      openWarModeForBattle({
        originCityId: plan.originCityId,
        targetCityId: plan.targetCityId,
        attackerFactionId: plan.aggrievedFactionId,
        defenderFactionId: plan.targetFactionId,
        attackingOfficerId: plan.attackingOfficerId,
        defendingOfficerId: plan.defendingOfficerId,
        autoDeploy: true,
        attackingTroops: counterTroops,
        triggerSource: 'counterattack',
      });
    }, WAR_PACING_PRESETS[warPacing].counterAttackGraceMs);
    return () => clearTimeout(timer);
  }, [aiCounterAttackOn, pendingCounterAttack, mapTab, warPacing, cityTroops, cityStats]);

  const applyResolvedCoupResult = (res: CoupResolution) => {
    if (lastAppliedCoupNonceRef.current === res.nonce) return;
    lastAppliedCoupNonceRef.current = res.nonce;

    const nextOwnership = {
      ...cityOwnership,
      [res.cityId]: res.winnerFactionId,
    };
    setCityOwnership(nextOwnership);

    const winnerFactionName =
      FACTIONS.find(f => f.id === res.winnerFactionId)?.name ?? res.winnerFactionId;

    if (res.winnerSide === 'left') {
      setDissolvedFactionIds(prev => prev.filter(id => id !== res.attackerFactionId));
      setCityStats(prev => {
        const cur = prev[res.cityId];
        if (!cur) return prev;
        return {
          ...prev,
          [res.cityId]: {
            ...cur,
            defense: Math.max(20, cur.defense - 8),
            prosperity: Math.max(25, cur.prosperity - 5),
          },
        };
      });
      const msg = `【政变大捷】${res.winnerOfficerName} 阵前单挑击倒 ${res.loserOfficerName}，【${res.cityName}】正式归入 ${winnerFactionName}！`;
      setPoliticsNotice({ kind: 'coup', text: msg });
      setInteriorLogs(prev => [msg, ...prev].slice(0, 40));
    } else {
      const msg = `【守城平乱】${res.winnerOfficerName} 阵前击退 ${res.loserOfficerName} 政变奇袭，【${res.cityName}】仍由 ${winnerFactionName} 掌控！`;
      setPoliticsNotice({ kind: 'coup', text: msg });
      setInteriorLogs(prev => [msg, ...prev].slice(0, 40));
    }

    if (
      aiCounterAttackOn &&
      res.defenderFactionId !== 'ronin' &&
      res.defenderFactionId !== res.attackerFactionId
    ) {
      scheduleAiCounterAttack({
        ownershipMap: nextOwnership,
        aggrievedFactionId: res.defenderFactionId,
        aggressorFactionId: res.attackerFactionId,
        preferredTargetCityId: res.winnerSide === 'left' ? res.cityId : undefined,
        reasonLabel: res.winnerSide === 'left' ? `痛失【${res.cityName}】` : `【${res.cityName}】遭政变袭扰`,
        cityLost: res.winnerSide === 'left',
      });
    }
  };

  useEffect(() => {
    if (coupResolution) {
      applyResolvedCoupResult(coupResolution);
    }
  }, [coupResolution?.nonce]);

  // Stage a coup in another faction's city by launching a Duel Arena battle; whoever wins gets the city
  const handleCoupCity = (cityId: string) => {
    const city = CITIES.find(c => c.id === cityId);
    if (!city) return;
    const defenderFactionId = cityOwnership[cityId] || 'ronin';
    const attackerFactionId = cityActionState.bannerFactionId;
    if (
      defenderFactionId === 'ronin' ||
      defenderFactionId === cityActionState.activePlayerFactionId ||
      attackerFactionId === 'ronin' ||
      defenderFactionId === attackerFactionId
    ) {
      return;
    }

    const { attackerOfficer, defenderOfficer } = selectCoupDuelists({
      officers,
      cityName: city.name,
      attackerFactionId,
      defenderFactionId,
      protagonistId,
    });
    if (!attackerOfficer || !defenderOfficer) return;

    const defenderFactionName =
      FACTIONS.find(f => f.id === defenderFactionId)?.name ?? defenderFactionId;
    const challenge: CoupChallenge = {
      nonce: ++coupNonceRef.current,
      cityId,
      cityName: city.name,
      attackerFactionId,
      attackerFactionName: bannerFaction.name,
      defenderFactionId,
      defenderFactionName,
      attackerOfficerId: attackerOfficer.id,
      defenderOfficerId: defenderOfficer.id,
    };

    setInteriorLogs(prev => [
      `⚔️ 【发动政变】对【${city.name}】发起阵前单挑夺城：${bannerFaction.name}【${attackerOfficer.name}】vs ${defenderFactionName}【${defenderOfficer.name}】！`,
      ...prev,
    ].slice(0, 40));

    if (onStartCoupDuel) {
      onStartCoupDuel(challenge);
    } else {
      setInlineCoupChallenge(challenge);
    }
  };

  // Dissolve the player's own faction (available only to the reigning faction leader)
  const handleDissolveOwnFaction = () => {
    if (!cityActionState.canDissolve) return;
    const targetFactionId = cityActionState.activePlayerFactionId;
    const res = applyDissolveFaction(cityOwnership, CITIES, targetFactionId);
    if (!res.ok) return;
    setCityOwnership(res.nextOwnership);
    setCityHeads(prev => {
      const next = { ...prev };
      for (const releasedId of res.releasedCityIds) {
        delete next[releasedId];
      }
      return next;
    });
    setDissolvedFactionIds(prev =>
      prev.includes(targetFactionId) ? prev : [...prev, targetFactionId],
    );
    const protagonistName =
      (protagonistId && officers.find(o => o.id === protagonistId)?.name) ||
      activePlayerFaction.ruler;
    const msg = `君主 ${protagonistName} 已解散 ${activePlayerFaction.name}，旗下 ${res.releasedCityIds.length} 座城池悉数归于无主（在野）。`;
    setPoliticsNotice({ kind: 'dissolve', text: msg });
    setInteriorLogs(prev => [`【解散势力】${msg}`, ...prev].slice(0, 40));
  };

  const openWarModeForBattle = ({
    originCityId,
    targetCityId,
    attackerFactionId,
    defenderFactionId,
    attackingOfficerId,
    defendingOfficerId,
    autoDeploy = false,
    attackingTroops,
    triggerSource = 'manual',
  }: Omit<ActiveWarBattle, 'nonce'>) => {
    const originAvailable = cityTroops[originCityId] ?? 0;
    const committedTroops = clampAttackingTroops(attackingTroops ?? originAvailable, originAvailable);
    if (committedTroops <= 0) {
      setInteriorLogs(prev => [
        '【发兵限制】起源城池无可出战兵力，请先补充驻兵后再发起会战。',
        ...prev,
      ].slice(0, 40));
      return;
    }
    const playerInvolved = isPlayerFactionInBattle({
      attackerFactionId,
      defenderFactionId,
      playerFactionId: ownFactionId,
      playerFactions: playerCombatantFactions,
    });
    if (!playerInvolved || attackerFactionId === defenderFactionId) {
      if (attackerFactionId !== defenderFactionId) {
        const attOfficer =
          (attackingOfficerId && officers.find(o => o.id === attackingOfficerId)) ||
          officers.find(o => o.factionId === attackerFactionId) ||
          null;
        const defOfficer =
          (defendingOfficerId && officers.find(o => o.id === defendingOfficerId)) ||
          officers.find(o => o.factionId === defenderFactionId) ||
          null;
        const attScore = attOfficer
          ? attOfficer.stats.leadership * 0.4 + attOfficer.stats.force * 0.35 + attOfficer.stats.intelligence * 0.25
          : 62;
        const defScore = defOfficer
          ? defOfficer.stats.leadership * 0.4 + defOfficer.stats.force * 0.35 + defOfficer.stats.intelligence * 0.25
          : (defenderFactionId === 'ronin' ? 45 : 62);
        const cityDef = cityStats[targetCityId]?.defense ?? 70;
        const attWins = attScore + Math.random() * 24 > defScore * 0.72 + cityDef * 0.38 + Math.random() * 16;
        const successRate = Math.round((attScore / Math.max(1, attScore + defScore)) * 100);
        playRivalWarAnimation({
          origId: originCityId,
          targId: targetCityId,
          attackerFactionId,
          defenderFactionId,
          attWins,
          successRate,
          attGeneralName: attOfficer?.name,
          defGeneralName: defOfficer?.name,
          onResolveOwnership: () => {
            setCityOwnership(prev =>
              resolveWarBattleOwnership(
                prev,
                targetCityId,
                attWins ? 'attacker' : 'defender',
                attackerFactionId,
                defenderFactionId,
              ).nextOwnership,
            );
          },
        });
        setMapTab('svg-map');
      } else {
        setInteriorLogs(prev => [
          '【会战限制】仅当玩家势力为参战方之一时，方会开启会战模式。',
          ...prev,
        ].slice(0, 40));
      }
      return;
    }
    const activePlayerSide = ownFactionId || playerFactionId || 'ronin';
    const playerIsAttacker =
      activePlayerSide !== 'ronin' &&
      (attackerFactionId === activePlayerSide || playerCombatantFactions.includes(attackerFactionId));
    const requiredWarCost = calculateWarGoldCost({
      attackingTroops: committedTroops,
      defendingTroops: cityTroops[targetCityId] ?? 0,
      isPlayerAttacker: playerIsAttacker,
    });
    const origCityName = CITIES.find(c => c.id === originCityId)?.name || originCityId;
    const targCityName = CITIES.find(c => c.id === targetCityId)?.name || targetCityId;
    if (playerIsAttacker && playerGold < requiredWarCost) {
      const shortageMsg = `出征 ${origCityName} → ${targCityName}（出兵 ${committedTroops.toLocaleString()}）需军费 ${requiredWarCost.toLocaleString()} 金，当前库银仅 ${playerGold.toLocaleString()} 金，暂无法兴兵！`;
      setPoliticsNotice({ kind: 'coup', text: shortageMsg });
      setInteriorLogs(prev => [`【军费不足】${shortageMsg}`, ...prev].slice(0, 40));
      return;
    }

    const paidWarCost = playerIsAttacker
      ? requiredWarCost
      : Math.min(playerGold, requiredWarCost);
    if (paidWarCost > 0) {
      setPlayerGold(prev => Math.max(0, prev - paidWarCost));
      setInteriorLogs(prev => [
        `【战费支出】${origCityName} ⚔️ ${targCityName}（出兵 ${committedTroops.toLocaleString()}），消耗军费 ${paidWarCost.toLocaleString()} 金`,
        ...prev,
      ].slice(0, 40));
    }

    setIsExpeditionRunning(false);
    setExpeditionBattleVisual(null);
    clearRivalAnimation();
    setPendingCounterAttack(null);
    setActiveWarBattle({
      nonce: ++warBattleNonceRef.current,
      originCityId,
      targetCityId,
      attackerFactionId,
      defenderFactionId,
      attackingOfficerId,
      defendingOfficerId,
      autoDeploy,
      attackingTroops: committedTroops,
      warCost: paidWarCost,
      triggerSource,
    });
    setMapTab('war-mode');
  };

  const handleBattleComplete = (winner: 'attacker' | 'defender', goldReward: number, epicRelic?: string, conqueredCityId?: string) => {
    const battleCtx = activeWarBattle;
    const resolvedCityId =
      conqueredCityId || battleCtx?.targetCityId || effectiveExpeditionTargetId;
    const attackerFactionId =
      battleCtx?.attackerFactionId ?? (cityOwnership[effectiveExpeditionOriginId] || 'ronin');
    const defenderFactionId =
      battleCtx?.defenderFactionId ?? (cityOwnership[resolvedCityId] || 'ronin');

    const activePlayerSide = ownFactionId || playerFactionId || 'ronin';
    const playerInvolvedAsAttacker =
      activePlayerSide !== 'ronin' && attackerFactionId === activePlayerSide;
    const playerInvolvedAsDefender =
      activePlayerSide !== 'ronin' && defenderFactionId === activePlayerSide;
    const playerWon =
      (winner === 'attacker' && playerInvolvedAsAttacker) ||
      (winner === 'defender' && playerInvolvedAsDefender) ||
      (!battleCtx && winner === 'attacker');
    const xpAmount = playerWon ? 120 : 40;

    const attackerName =
      FACTIONS.find(f => f.id === attackerFactionId)?.name ?? attackerFactionId;
    const defenderName =
      defenderFactionId === 'ronin'
        ? '在野守军'
        : FACTIONS.find(f => f.id === defenderFactionId)?.name ?? defenderFactionId;
    const targetCityName =
      CITIES.find(c => c.id === resolvedCityId)?.name || resolvedCityId;

    const { nextOwnership } = resolveWarBattleOwnership(
      cityOwnership,
      resolvedCityId,
      winner,
      attackerFactionId,
      defenderFactionId,
    );
    setCityOwnership(nextOwnership);

    if (winner === 'attacker') {
      setDissolvedFactionIds(prev => prev.filter(id => id !== attackerFactionId));
      setCityStats(prev => {
        const cur = prev[resolvedCityId];
        if (!cur) return prev;
        return {
          ...prev,
          [resolvedCityId]: {
            ...cur,
            defense: Math.max(25, cur.defense - 10),
          },
        };
      });
      // Conquering a city advances any quest anchored there.
      if (playerInvolvedAsAttacker || !battleCtx) {
        const cityQuests = (initialQuests ?? []).filter(q => q.cityId === resolvedCityId && q.objectives.length);
        for (const q of cityQuests) {
          const st = questStates.find(s => s.questId === q.id);
          if (st && st.status !== 'completed') {
            const next = nextIncompleteObjective(q, st);
            if (next) onCompleteQuestObjective?.(q.id, next.id);
          }
        }
        setPlayerGold(prev => prev + goldReward);
        if (epicRelic) {
          setPlayerInventory(prev => {
            if (prev.includes(epicRelic)) return prev;
            return [...prev, epicRelic];
          });
        }
      }
      const msg = `🏆 【会战破城】${attackerName} 大军攻克【${targetCityName}】（原属 ${defenderName}），城池正式归入 ${attackerName}！`;
      setPoliticsNotice({ kind: 'coup', text: msg });
      setInteriorLogs(prev => [
        playerInvolvedAsAttacker || !battleCtx
          ? `${msg} 缴获犒赏军饷黄金 ${goldReward}，夺取宝物 [${epicRelic || '名门铁券'}]！`
          : msg,
        ...prev,
      ]);
      if (battleCtx?.triggerSource === 'rivals') {
        setRivalLogs(prev => [`【${attackerName}】合战攻陷 ${targetCityName}（原属${defenderName}）`, ...prev].slice(0, 8));
      }
    } else {
      const absoluteLoss = Math.abs(goldReward);
      setCityStats(prev => {
        const cur = prev[resolvedCityId];
        if (!cur) return prev;
        return {
          ...prev,
          [resolvedCityId]: {
            ...cur,
            defense: Math.min(100, cur.defense + 4),
          },
        };
      });
      if (playerInvolvedAsAttacker || !battleCtx) {
        setPlayerGold(prev => Math.max(0, prev - absoluteLoss));
      }
      const msg = `🛡️ 【守城获胜】${defenderName} 击退 ${attackerName} 攻城大军，守住【${targetCityName}】！`;
      setPoliticsNotice({ kind: 'coup', text: msg });
      setInteriorLogs(prev => [
        playerInvolvedAsAttacker || !battleCtx
          ? `${msg} 我军攻城失利撤军，折耗军资黄金 ${absoluteLoss}。`
          : msg,
        ...prev,
      ]);
      if (battleCtx?.triggerSource === 'rivals') {
        setRivalLogs(prev => [`【${attackerName}】合战进攻 ${targetCityName} 被${defenderName}击退`, ...prev].slice(0, 8));
      }
    }
    lastPlayerWarEndedAtRef.current = Date.now();
    setActiveWarBattle(null);
    setMapTab('svg-map');

    const playerSideForCounter = activePlayerSide !== 'ronin' ? activePlayerSide : attackerFactionId;
    if (
      aiCounterAttackOn &&
      battleCtx?.triggerSource !== 'counterattack' &&
      battleCtx?.triggerSource !== 'rivals' &&
      defenderFactionId !== 'ronin' &&
      defenderFactionId !== attackerFactionId &&
      attackerFactionId === playerSideForCounter
    ) {
      const preferredCity = winner === 'attacker' ? resolvedCityId : battleCtx?.originCityId;
      scheduleAiCounterAttack({
        ownershipMap: nextOwnership,
        aggrievedFactionId: defenderFactionId,
        aggressorFactionId: attackerFactionId,
        preferredTargetCityId: preferredCity,
        reasonLabel: winner === 'attacker' ? `【${targetCityName}】失守` : `【${targetCityName}】遭兵临城下`,
        cityLost: winner === 'attacker',
      });
    }

    // Award combat XP to the party (applied in App).
    onBattleXp?.(xpAmount);
    setInteriorLogs(prev => [
      `【战斗经验】队伍获得 ${xpAmount} 经验${playerWon ? '，胜利！' : '，再接再厉！'}`,
      ...prev
    ]);
  };

  // Palace Actions
  const handleMobilization = () => {
    if (playerGold < 150) {
      pushMapToast('【钱粮不足】官府调配劳役需要 150 黄金。', 'warn');
      return;
    }
    setPlayerGold(prev => prev - 150);
    setCityStats(prev => {
      const u = { ...prev[selectedCity.id] };
      u.defense = Math.min(100, u.defense + 12);
      return { ...prev, [selectedCity.id]: u };
    });
    setInteriorLogs(prev => [
      `【官府政令】你拨付 150 黄金，重整了 [${selectedCity.name}] 的防备度，提升 12 点。`,
      ...prev
    ]);
    pushMapToast(`[${selectedCity.name}] 城防重整完成，防御提升 12 点。`, 'success');
  };

  const handleRelievePoverty = () => {
    const currentStats = cityStats[selectedCity.id] || { prosperity: 70, defense: 70, grain: 1000, population: 100000 };
    if (currentStats.grain < 300) {
      pushMapToast('【粮仓不足】城中储备粮低于 300 石，无法开仓赈灾。', 'warn');
      return;
    }
    setCityStats(prev => {
      const u = { ...prev[selectedCity.id] };
      u.grain = Math.max(0, u.grain - 300);
      u.prosperity = Math.min(100, u.prosperity + 8);
      u.population += 6000;
      return { ...prev, [selectedCity.id]: u };
    });
    setInteriorLogs(prev => [
      `【大放军粮】开仓赈济灾民 300 石！[${selectedCity.name}] 繁荣度提升 8%，流民归附使人口增加了 6,000 人。`,
      ...prev
    ]);
    pushMapToast(`[${selectedCity.name}] 开仓赈济 300 石军粮，繁荣度 +8%，人口 +6,000。`, 'success');
  };

  const handleConsultRuler = () => {
    const quotes: Record<string, string> = {
      wei: `【曹操】按剑沉思道：“天下未定，唯才是举。将军巡察此城，务必抚恤将士，操练劲旅，伺机吞并周边郡县！”`,
      shu: `【刘备】执手感叹道：“汉室倾颓，备虽庸碌愿与将军同生共死。此间百姓深受战乱之苦，休养生息方能民心所向。”`,
      wu: `【孙权】倚案睥睨：“孤据江东三世，水师天下第一！将军为我镇防此地，长江之险便多一分屏障！”`,
      yuanshao: `【袁绍】端坐自傲：“孤身世显赫，诸郡莫不响应。将军守城，合该大张旗鼓，树我豪门军威！”`,
      ronin: `【中立隐士】叹曰：“龙潜深渊，虎啸林莽。此地暂无强权相制，将军若有用世之心，当多结英豪以固社稷。”`
    };
    const text = quotes[selectedCityControllerId] || quotes.ronin;
    pushMapToast(text, 'info');
    setInteriorLogs(prev => [
      `【晋面求计】${text}`,
      ...prev
    ]);
  };

  // Market Actions
  const handleInvestCommerce = () => {
    if (playerGold < 100) {
      pushMapToast('【黄金不足】商业投资起步需 100 黄金。', 'warn');
      return;
    }
    setPlayerGold(prev => prev - 100);
    setCityStats(prev => {
      const u = { ...prev[selectedCity.id] };
      u.prosperity = Math.min(100, u.prosperity + 10);
      u.grain += 500;
      return { ...prev, [selectedCity.id]: u };
    });
    setInteriorLogs(prev => [
      `【招商兴市】拨付 100 黄金开创通商，繁荣度增加 10%，仓备岁入增加 500 石！`,
      ...prev
    ]);
    pushMapToast(`[${selectedCity.name}] 招商兴市奏效，繁荣度 +10%，粮仓 +500 石。`, 'success');
  };

  const handleBuyGrain = () => {
    if (playerGold < 120) {
      pushMapToast('【黄金不足】商肆大宗屯粮需要 120 黄金。', 'warn');
      return;
    }
    setPlayerGold(prev => prev - 120);
    setCityStats(prev => {
      const u = { ...prev[selectedCity.id] };
      u.grain += 800;
      return { ...prev, [selectedCity.id]: u };
    });
    setInteriorLogs(prev => [
      `【市榷平粜】你斥资 120 黄金向市贾购粮 800 石充盈粮库！`,
      ...prev
    ]);
    pushMapToast(`购入 800 石军粮入 [${selectedCity.name}] 粮库。`, 'success');
  };

  const handleBuyTreasure = (item: typeof MARKET_ITEMS[0]) => {
    if (playerGold < item.cost) {
      pushMapToast(`【黄金不足】购置 [${item.name}] 尚差 ${item.cost - playerGold} 黄金。`, 'warn');
      return;
    }
    if (playerInventory.includes(item.name)) {
      pushMapToast('【传世瑰宝】你已身怀此宝，无需重复购置。', 'info');
      return;
    }
    setPlayerGold(prev => prev - item.cost);
    setPlayerInventory(prev => [...prev, item.name]);
    setInteriorLogs(prev => [
      `【购置重宝】你以 ${item.cost} 黄金购得重宝 【${item.name}】！(${item.bonus})`,
      ...prev
    ]);
    pushMapToast(`购得重宝【${item.name.split(' (')[0]}】（${item.bonus}）。`, 'success');
  };

  // Tavern Actions
  const handleScoutGenerals = () => {
    const pool = [
      { name: '赵云 (子龙)', quote: '“云参拜！愿随将军驱驰乱世，龙胆亮银枪下决不教宵小逞凶！”' },
      { name: '徐庶 (元直)', quote: '“元直虽驽钝，亦愿为将军剖析奇正，运筹帷幄之中。”' },
      { name: '貂蝉 (玉婵)', quote: '“妾身抚筝高歌一曲，且为将军扫却终日戎马之急操疲累。”' },
      { name: '司马懿 (仲达)', quote: '“成大事者当不拘小节。将军若有远虑，需明辨时势，隐忍蓄力。”' },
      { name: '郭嘉 (奉孝)', quote: '“酒中自有名将策。将军巡视至此，此饮痛快！十胜之论定矣！”' }
    ];
    const rolled = pool[Math.floor(Math.random() * pool.length)];
    const msg = `【斗酒偶遇】你与客席下的名士【${rolled.name}】把盏畅谈！${rolled.quote}`;
    pushMapToast(msg, 'info');
    setInteriorLogs(prev => [
      `【酒馆探贤】${rolled.name}：${rolled.quote}`,
      ...prev
    ]);
  };

  const handleListenRumors = () => {
    const rumors = [
      "【传闻】关云长在荆州督造艨艟水车，水军声势震天，隐有顺江东下或北伐樊城之迹象！",
      "【客官说】袁绍在邺城重振高坛，广征河北十万丁民屯修高大壁垒，守防固若金汤。",
      "【行商传】曹公为迎天子，将许昌四周大片沃野划归军民屯田，仓廪之富居九州之冠！",
      "【斥候信】汉中张鲁广设汉中五斗米教，民心归化，各部将卒皆受道印，城邦意志高昂。"
    ];
    const r = rumors[Math.floor(Math.random() * rumors.length)];
    pushMapToast(r, 'info');
    setInteriorLogs(prev => [
      `【酒馆传报】${r}`,
      ...prev
    ]);
  };

  const handleRollDice = (opponentName: string) => {
    const dice1 = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
    const dice2 = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
    const sum1 = dice1.reduce((a, b) => a + b, 0);
    const sum2 = dice2.reduce((a, b) => a + b, 0);
    
    let outcome: 'win' | 'loss' | 'draw' = 'draw';
    let msg = '';
    let goldDiff = 0;
    
    if (sum1 > sum2) {
      outcome = 'win';
      goldDiff = 150;
      msg = `🎉 对博大胜！ 你掷得 [${dice1.join(', ')}] 共 ${sum1} 点 ＞ 对手掷得 [${dice2.join(', ')}] 共 ${sum2} 点！\n\n【${opponentName}】叹服举杯：“不愧是将军，豪气干云！这斗酒的金资老夫愿赌服输，双手奉上！” 你赢建立了 150 黄金。`;
    } else if (sum1 < sum2) {
      outcome = 'loss';
      goldDiff = -100;
      msg = `💀 技差一筹！ 你掷得 [${dice1.join(', ')}] 共 ${sum1} 点 ＜ 对手掷得 [${dice2.join(', ')}] 共 ${sum2} 点！\n\n【${opponentName}】长笑拍案：“痛快！美酒千杯，此番老夫可就不客气笑纳了！” 你输掉了 100 黄金。`;
    } else {
      outcome = 'draw';
      msg = `🤝 奇虎相当！ 你们皆掷得 ${sum1} 点。彼此大笑拍肩，约定不分输赢，斗酒再满一巡！`;
    }

    setPlayerGold(prev => Math.max(0, prev + goldDiff));
    setDiceGameResult({
      playerRolls: dice1,
      opponentRolls: dice2,
      playerSum: sum1,
      opponentSum: sum2,
      outcome,
      message: msg
    });

    setInteriorLogs(prev => [
      `【酒友博博】同武侯将官对桌博博。骰点数: ${sum1} vs ${sum2}，成果为 ${outcome === 'win' ? '捷' : outcome === 'loss' ? '负' : '平'}。`,
      ...prev
    ]);
  };

  // Barracks Actions
  const handleTroopDrill = () => {
    setCityStats(prev => {
      const u = { ...prev[selectedCity.id] };
      u.defense = Math.min(100, u.defense + 5);
      return { ...prev, [selectedCity.id]: u };
    });
    setInteriorLogs(prev => [
      `【沙场操演】你亲登帅台指挥校演。 [${selectedCity.name}] 的军马士卒声势合一，城防固守指数上升 5%。`,
      ...prev
    ]);
  };

  const handleRecruitSpecialRegiment = (regName: string, regCost: number) => {
    if (playerGold < regCost) {
      pushMapToast(`【黄金不足】招纳 [${regName}] 精兵尚差 ${regCost - playerGold} 黄金。`, 'warn');
      return;
    }
    setPlayerGold(prev => prev - regCost);
    setCityStats(prev => {
      const u = { ...prev[selectedCity.id] };
      u.population += 8000;
      u.defense = Math.min(100, u.defense + 8);
      return { ...prev, [selectedCity.id]: u };
    });
    setInteriorLogs(prev => [
      `【虎将召选】你拔付 ${regCost} 黄金大举募得了精兵王牌 【${regName}】 8,000 精卒归统！城池防务暴增 8点。`,
      ...prev
    ]);
    pushMapToast(`募得精锐【${regName}】8,000 卒，[${selectedCity.name}] 城防 +8。`, 'success');
  };

  // Guard Gates Actions
  const handleToggleBeacon = () => {
    setCityStats(prev => {
      const u = { ...prev[selectedCity.id] };
      u.defense = Math.min(100, u.defense + 7);
      return { ...prev, [selectedCity.id]: u };
    });
    setInteriorLogs(prev => [
      `【登台戒备】你燃点长空烽火角台，全城披甲负盾警戒。[${selectedCity.name}] 临界防御上调 7 点。`,
      ...prev
    ]);
  };

  const handleEmbarkConquest = () => {
    setExpeditionOriginId(selectedCity.id);
    setMapTab('svg-map');
    // Scroll smoothly to war table
    setTimeout(() => {
      const consoleView = document.getElementById('battle-simulator-header');
      if (consoleView) {
        consoleView.scrollIntoView({ behavior: 'smooth' });
      }
    }, 150);
  };

  // Execute campaign expedition: when two different factions fight, open WarMode so winner claims the city
  const executeExpedition = (
    origId: string,
    targId: string,
    genId: string,
    options?: { autoDeploy?: boolean; attackingTroops?: number; triggerSource?: 'manual' | 'autoplay' | 'rivals' },
  ) => {
    if (origId === targId) {
      pushMapToast('请选择不同的发兵源与攻伐地，大军无法在同地出征。', 'warn');
      return;
    }

    const originCity = CITIES.find(c => c.id === origId)!;
    const targetCity = CITIES.find(c => c.id === targId)!;
    const origOwner = cityOwnership[origId] || 'ronin';
    const originFaction = FACTIONS.find(f => f.id === origOwner) || FACTIONS[FACTIONS.length - 1];
    const targetControllerId = cityOwnership[targId] || 'ronin';
    const targetFaction = FACTIONS.find(f => f.id === targetControllerId) || FACTIONS[FACTIONS.length - 1];

    const isSiege = origOwner !== targetControllerId;
    const playerInvolvedInSiege = isPlayerFactionInBattle({
      attackerFactionId: origOwner,
      defenderFactionId: targetControllerId,
      playerFactionId: ownFactionId,
      playerFactions: playerCombatantFactions,
    });
    if (isSiege && playerInvolvedInSiege) {
      const defenderOfficer = officers.find(o => o.factionId === targetControllerId) ?? null;
      openWarModeForBattle({
        originCityId: origId,
        targetCityId: targId,
        attackerFactionId: origOwner,
        defenderFactionId: targetControllerId,
        attackingOfficerId: genId || officers.find(o => o.factionId === origOwner)?.id || null,
        defendingOfficerId: defenderOfficer?.id ?? null,
        autoDeploy: Boolean(options?.autoDeploy),
        attackingTroops: options?.attackingTroops,
        triggerSource: options?.triggerSource ?? 'manual',
      });
      return;
    }
    
    const rawCommandingGeneral = officers.find(o => o.id === genId);
    const commandingGeneral = rawCommandingGeneral
      ? applySeasonalOfficerModifiers(rawCommandingGeneral, activeSeasonId)
      : undefined;
    const genName = commandingGeneral ? commandingGeneral.name : '自立豪杰 (大将)';
    const genLdr = commandingGeneral ? commandingGeneral.stats.leadership : 75;
    const genFor = commandingGeneral ? commandingGeneral.stats.force : 75;
    const genInt = commandingGeneral ? commandingGeneral.stats.intelligence : 70;

    setIsExpeditionRunning(true);
    setExpeditionLogs([]);
    setExpeditionStep(0);
    if (soundEnabled) {
      playDrumSound();
    }

    let siegeWin = true;
    let rate = 100;

    const currentWeather = WEATHERS.find(w => w.id === weatherId) || WEATHERS[0];
    const seasonalPreview = getSeasonalTacticalPreview(activeSeasonId, currentWeather.movementSpeedRatio);
    const movementRatio = seasonalPreview.combinedMovementRatio;
    // Scale step timeouts based on weather + seasonal movement speed (lower movement => longer march time)
    const timeScale = Math.max(0.7, Math.min(2.2, 1 / movementRatio));
    const step1Delay = Math.round(1000 * timeScale);
    const step2Delay = Math.round(2800 * timeScale);
    const step3Delay = Math.round(4600 * timeScale);
    const step4Delay = Math.round(6200 * timeScale);

    if (isSiege) {
      // Base Power calculated by seasonal modified attributes
      let power = (genLdr * 0.4 + genInt * 0.3 + genFor * 0.3);
      
      // Integrate Climate & Intelligence Stratagem modifiers
      if (weatherId === 'heavy_rain') {
        // Deep mud and torrential rains:
        // Heavy movement penalty (-18 power base for trudging through waterlogged mud)
        // Fire attack disabled.
        // High Intelligence (>=80) commanders devise water-gate / flood strategies (【水淹七军】), giving +26 power!
        if (genInt >= 80) {
          power = (genLdr * 0.3 + genInt * 0.6 + genFor * 0.1) + 26;
        } else if (genInt < 70) {
          power -= 24; // Mired in mud, heavy baggage and rams lost
        } else {
          power -= 14;
        }
      } else if (weatherId === 'dense_fog') {
        // Zero visibility: battle is dominated by Intelligence & Stratagems
        power = (genLdr * 0.2 + genInt * 0.7 + genFor * 0.1);
        if (genInt >= 85) {
          // Master tactician uses mist as shroud: 【八阵遁甲·借雾瞒天】
          power += 28;
        } else if (genInt < 72) {
          // Disoriented and ambushed in fog
          power -= 25;
        }
      } else if (weatherId === 'rainy') {
        power -= 8;
        if (genInt >= 80) power += 10;
      } else if (weatherId === 'foggy') {
        power = (genLdr * 0.3 + genInt * 0.55 + genFor * 0.15);
        if (genInt < 70) power -= 10;
        else if (genInt >= 85) power += 14;
      } else if (weatherId === 'windy') {
        power += (Math.random() >= 0.5 ? 10 : -6);
      } else if (weatherId === 'snow') {
        power = (genLdr * 0.5 + genFor * 0.3 + genInt * 0.2) - 16;
        if (genLdr >= 85) power += 18;
      }

      // Apply seasonal combat power, siege, and defense modifiers
      power = Math.max(
        15,
        power + seasonalPreview.powerModifier + seasonalPreview.siegeBonus - seasonalPreview.defenseBonus
      );

      const defenseDifficulty = targetControllerId === 'ronin' ? 55 : 82;
      rate = Math.min(Math.max(Math.round((power / (power + defenseDifficulty)) * 100), 8), 96);
      
      if (weatherId === 'heavy_rain') {
        if (genInt >= 80) {
          rate = Math.min(95, rate + 16); // Water strategy devastating to walls
        } else {
          rate = Math.max(8, rate - 16); // Bogged down
        }
      } else if (weatherId === 'dense_fog') {
        if (genInt >= 85) {
          rate = Math.min(96, rate + 18); // Ghost ambush guarantees penetration
        } else if (genInt < 72) {
          rate = Math.max(6, rate - 18); // Blind in fog
        }
      } else if (weatherId === 'rainy') {
        rate = Math.max(10, rate - 6);
      } else if (weatherId === 'foggy' && genInt < 75) {
        rate = Math.max(8, rate - 10);
      } else if (weatherId === 'snow' && genLdr < 78) {
        rate = Math.max(6, rate - 15);
      }

      rate = Math.min(96, Math.max(6, rate + Math.round(seasonalPreview.moraleBonus * 0.4)));
      
      setExpeditionSuccessRate(rate);
      const roll = Math.random() * 100;
      siegeWin = roll <= rate;
    } else {
      setExpeditionSuccessRate(100);
    }

    const defenderOfficer = officers.find(o => o.factionId === targetControllerId);
    setExpeditionBattleVisual({
      origId,
      targId,
      attackerFactionId: origOwner,
      defenderFactionId: targetControllerId,
      attackerFactionName: originFaction.name,
      defenderFactionName: targetControllerId === 'ronin' ? '在野守军' : targetFaction.name,
      attackerColor: origOwner === 'ronin' ? '#fb923c' : originFaction.color,
      defenderColor: targetControllerId === 'ronin' ? '#94a3b8' : targetFaction.color,
      attackerGeneralName: commandingGeneral ? commandingGeneral.name : genName,
      defenderGeneralName: defenderOfficer ? defenderOfficer.name : (targetControllerId === 'ronin' ? '郡守残部' : `${targetFaction.name}守将`),
      isSiege,
      siegeWin,
      successRate: rate,
    });

    // Step-by-Step Simulated Playback timeouts
    const weatherSlogans: Record<string, string> = {
      sunny: '☀️ 晴空丽日下旗帜招展',
      rainy: '🌧️ 细雨霏霏拍打着军盔',
      heavy_rain: '⛈️ 瓢泼豪雨如瀑，泽国泥泞难移',
      windy: '💨 怒号金风撕扯着烈色军旗',
      foggy: '🌫️ 苍迷白雾隐隐深锁军营',
      dense_fog: '🌁 弥天浓雾障目，十步莫辨人马',
      snow: '❄️ 朔雪寒风如刀，千山冰封'
    };
    setExpeditionLogs([
      `【中军帐点兵】 （${activeSeason.icon} ${activeSeason.name} · ${weatherSlogans[weatherId] || '☀️'}） 领军大将 [${genName}] (统帅 ${genLdr} | 智力 ${genInt} | 武力 ${genFor}) 校阅精锐（节令机动 ${Math.round(movementRatio * 100)}%），誓师直逼 [${targetCity.name}]！`
    ]);
    
    // 1. Stage 0: 大军启程 (Scaled with movement speed)
    setTimeout(() => {
      setExpeditionStep(1);
      let weatherMarchMod = '';
      if (weatherId === 'heavy_rain') {
        weatherMarchMod = `道路化为深泞沼池，攻城车与辎重深陷泥坑，战马打滑步伐沉重（机动力降至45%）。`;
      } else if (weatherId === 'dense_fog') {
        weatherMarchMod = `漫天浓雾如白障遮天，近在咫尺不辨敌我，三军以铜钲相呼应摸索行进（机动力降至50%）。`;
      } else if (weatherId === 'rainy') {
        weatherMarchMod = `道路如沼中乱泥，战马及攻城车行进受阻，辎重拉运略显迟缓。`;
      } else if (weatherId === 'foggy') {
        weatherMarchMod = `茫茫大雾吞噬了前哨视界，百步不见深谷，将士点起长明火，沿栈壁小心探路。`;
      } else if (weatherId === 'windy') {
        weatherMarchMod = `狂沙迎面，强风卷树，战马因啸响而受惊狂吟，大军不得不抱紧袍襟破风挺进。`;
      } else if (weatherId === 'snow') {
        weatherMarchMod = `大雪封山，积雪没膝，全军顶风冒雪艰难推进，粮秣损耗加剧。`;
      } else {
        weatherMarchMod = `天清气爽，四野视野极佳，粮道畅通无阻，士卒精气神旺盛至极。`;
      }
      const startLog = `⚔️ 【大军启程】: 领军大将 [${genName}] (统帅 ${genLdr}，武力 ${genFor}) 挂帅征伐 [${targetCity.name}]。${weatherMarchMod}大军直奔目标郡隘！`;
      setExpeditionLogs(prev => [...prev, startLog]);
    }, step1Delay);

    // 2. Stage 1: 险关行军 & 智略技能触发
    setTimeout(() => {
      setExpeditionStep(2);
      let marchLog = '';
      if (weatherId === 'heavy_rain') {
        if (genInt >= 80) {
          marchLog = `🌊 【天时水计·决水开道】: 军师 [${genName}] (智力 ${genInt}) 观天象察洪流，借漫天暴雨构筑木排轻筏，顺暴涨之溪流激荡而下，反以惊人速度穿透深沼阻碍，直达 [${targetCity.name}] 城关防线！`;
        } else if (genLdr >= 80) {
          marchLog = `🌧️ 【借水飞渡】: 暴雨使河域骤涨，大将 [${genName}] (统率 ${genLdr}) 果断变通，乘快舸竹筏顺流直下，反以惊人速度在水势咆哮中逼近敌前！`;
        } else {
          marchLog = `💦 【深陷泥泽】: 战马与辎重深陷烂泥，大军行进艰难，粮草淋湿霉变，部队士气受到严重挫伤 (-15)！`;
        }
      } else if (weatherId === 'dense_fog') {
        if (genInt >= 85) {
          marchLog = `👁️‍🗨️ 【八阵神算·借雾瞒天】: 军师 [${genName}] (智力 ${genInt}) 通晓奇门遁甲，将弥天大雾化为神鬼遮蔽，全军无声无息穿插敌军前哨死角，神不知鬼不觉包抄至 [${targetCity.name}] 背后！`;
        } else if (genInt >= 75) {
          marchLog = `🌫️ 【持锣探路】: [${genName}] (智力 ${genInt}) 点燃艾草长明炬，令精锐斥候在前探路，避开险滩暗坑，终于穿透重雾抵达目标外围。`;
        } else {
          marchLog = `🧭 【迷雾失道·误中伏击】: 主帅智力不足以识破雾障，先头部队迷失于险谷之中，遭遇敌军哨所冷箭猝然截击，伤亡颇重！`;
        }
      } else if (weatherId === 'rainy' && genLdr >= 80) {
        marchLog = `🌧️ 【借水飞渡】: 细雨促涨江水，大将 [${genName}] 乘快舸轻舟穿梭，进逼敌关！`;
      } else if (weatherId === 'foggy' && genInt >= 82) {
        marchLog = `👁️ 【重雾玄兵计】: 将军 [${genName}] 借着当空大雾屏障，巧布瞒天疑兵阵法，抄到了 [${targetCity.name}] 防线后侧！`;
      } else if (genLdr > 85) {
        marchLog = `🏔️ 【兵贵神速】: 领军将领英明强干，深谙地形攻守。大军穿林度河，长驱直入。士气如虹 (+15)！`;
      } else if (genInt > 80) {
        marchLog = `👁️ 【暗度陈仓】: 军师布下瞒天妙计。巧设疑兵掩护主力，成功避开了敌方哨卡的刺探。辎重毫无折损！`;
      } else {
        marchLog = `🌲 【翻山越岭】: 关山万重，行军栈道凶险无比。军士克服险阻，终于成功集结并安下营垒。`;
      }
      setExpeditionLogs(prev => [...prev, marchLog]);
    }, step2Delay);

    // 3. Stage 2: 激战 / 会师
    setTimeout(() => {
      setExpeditionStep(3);
      let clashLog = '';
      if (isSiege) {
        if (weatherId === 'heavy_rain') {
          if (genInt >= 80) {
            clashLog = `🌊 【水淹七军·决江破城】: 暴雨狂泻！军师 [${genName}] (智力 ${genInt}) 挥剑喝令掘开上游河堤，滔天浊浪奔涌破城！敌阵箭楼崩塌、军营化为汪洋，守军在惊涛中土崩瓦解！`;
          } else {
            clashLog = `💦 【雨中白刃死斗】: 暴雨如瀑！柴草浸透【火计彻底失效禁用】，双方在齐膝泥水中展开最原始血腥的短兵肉搏，伤亡枕藉！`;
          }
        } else if (weatherId === 'dense_fog') {
          if (genInt >= 85) {
            clashLog = `⚡ 【雾隐奇袭·乱阵斩将】: 守军完全看不见来敌！[${genName}] (智力 ${genInt}) 亲督奇兵从浓雾中悍然杀出，敌将根本不知我军虚实，全线草木皆兵陷入混乱大溃败！`;
          } else {
            clashLog = `🌫️ 【重雾盲击战】: 四野白茫茫一片，两军在重雾中盲目短兵交接，飞矢胡乱穿梭，双方陷入惨烈的拉锯厮杀！`;
          }
        } else if (weatherId === 'rainy') {
          clashLog = `💦 【雨中激斗】: 细雨连绵，柴草微湿火计削弱，双方在泥泞中交锋拼杀！`;
        } else if (weatherId === 'foggy') {
          clashLog = `🌫️ 【轻雾伏击战】: 原野薄雾朦胧，两军短兵相接，突袭与斥候交锋不断！`;
        } else if (weatherId === 'windy') {
          clashLog = `🔥 【狂风烈焰借势】: [${genName}] 巧断风向，顺风投掷火油火箭！暴烈的风势瞬间将大火送入 [${targetCity.name}] 城关！`;
        } else if (weatherId === 'snow') {
          clashLog = `❄️ 【雪海鏖战】: 狂雪席卷，白刃凝霜，双方在冰封大地中展开殊死相搏！`;
        } else {
          clashLog = `💥 【惨烈搏杀】: 两军相搏于 [${targetCity.name}] 城下！箭雨蔽日，[${genName}] 麾下施展齐射与冲撞，阵斩对方十数员军校，城脚血流漂橹！`;
        }
        if (soundEnabled) {
          playClashSound();
        }
      } else {
        clashLog = `🤝 【兵合一处】: 军民同欢！大兵团顺利开进同盟郡 [${targetCity.name}]。守将开城迎客犒赏三军，完成会师。`;
      }
      setExpeditionLogs(prev => [...prev, clashLog]);
    }, step3Delay);

    // 4. Stage 3: 凯旋战报
    setTimeout(() => {
      setExpeditionStep(4);
      let finalLog = '';
      if (isSiege) {
        if (siegeWin) {
          if (weatherId === 'heavy_rain') {
            finalLog = `🏆 【骤雨破城大捷】: 洪波破阵！大将 [${genName}] 借水势破门，[${targetFaction.name}] 守军溃散，城池正式收归 【${originFaction.name}】 治下！`;
          } else if (weatherId === 'dense_fog') {
            finalLog = `🏆 【雾散旗扬奇捷】: 神兵天降！浓雾散去之时，【${originFaction.name}】 战旗已然傲然插在 [${targetCity.name}] 城头！`;
          } else if (weatherId === 'rainy') {
            finalLog = `🏆 【雨战破门捷报】: 鏖战得胜！[${genName}] 冲垮敌卫，治权易帜为 【${originFaction.name}】！`;
          } else if (weatherId === 'windy') {
            finalLog = `🏆 【天风红莲狂捷】: 浴火大捷！狂风助长烈焰摧毁了敌守备核心，大举易帜为 【${originFaction.name}】！`;
          } else {
            finalLog = `🏆 【大获全胜】: 破门易帜！城主府陷落，[${targetCity.name}] 的城池治权正式收归 【${originFaction.name}】 麾下，名垂战史！`;
          }
          setCityOwnership(prev => ({
            ...prev,
            [targId]: origOwner
          }));
        } else {
          if (weatherId === 'heavy_rain') {
            finalLog = `❌ 【退溃深泽泥潭】: 暴雨如注，攻城车陷死泥淖，辎重尽湿，[${genName}] 因伤亡难支被迫撤师退防。`;
          } else if (weatherId === 'dense_fog') {
            finalLog = `❌ 【盲雾受挫折兵】: 浓雾阻路且遭敌多路伏击，[${genName}] 失去方向，连夜狼狈退师。`;
          } else if (weatherId === 'rainy') {
            finalLog = `❌ 【退溃泥沼】: 道路泥泞难行，攻城受阻，[${genName}] 抱憾退军。`;
          } else {
            finalLog = `❌ 【功城功亏一篑】: 折戟沉沙！[${targetCity.name}] 守备固若金汤，[${genName}] 攻势被城头礌石挫裂，抱憾退兵。`;
          }
        }
        const refugee = triggerWarRefugeeWave({
          state: migrationState,
          fromCityId: targId,
          cities: CITIES,
          cityStats,
          cityOwnership,
          activeDisasterCityIds: unresolvedDisasterCityIds,
          officers,
          currentTick: Math.max(0, currentDisasterTick),
          timestampLabel: disasterTimestamp,
        });
        if (refugee.wave) {
          setCityStats(refugee.cityStats);
          setMigrationState(refugee.state);
          setInteriorLogs(logs => [`🛡️ 【战乱流徙】${refugee.wave!.summary}`, ...logs].slice(0, 40));
        }
      } else {
        finalLog = `⭐ 【天师同德】: 战略调派与防线互联完美达成！郡郭城池大胜合流，江山千秋固若金汤。`;
      }
      setExpeditionLogs(prev => [...prev, finalLog]);
      setTimeout(() => {
        setIsExpeditionRunning(false);
        setExpeditionBattleVisual(null);
      }, 1500);
    }, step4Delay);
  };

  // Launch Battle/Expedition via manual form (faction fights open WarMode)
  const handleLaunchExpedition = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveExpeditionOriginId || !effectiveExpeditionTargetId) return;
    executeExpedition(effectiveExpeditionOriginId, effectiveExpeditionTargetId, selectedGeneralId, {
      autoDeploy: autoPlay,
      attackingTroops: selectedAttackingTroops,
      triggerSource: autoPlay ? 'autoplay' : 'manual',
    });
  };

  // AI Auto-Play: let AI autonomously command factions and expand territory
  const handleAiAutoPlay = () => {
    if (isExpeditionRunning) return;

    const activeFactions = Array.from(
      new Set(
        CITIES.map(c => cityOwnership[c.id]).filter(
          owner => Boolean(owner && owner !== 'ronin' && officers.some(o => o.factionId === owner)),
        ),
      ),
    );

    if (activeFactions.length === 0) {
      pushMapToast('天下兵势未定，尚无同时拥有掌控城池与驻将的势力。', 'warn');
      return;
    }

    const chosenFaction =
      selectNextAiFaction({
        rivals: activeFactions,
        cities: CITIES,
        cityOwnership,
        cityTroops,
        lastActedFactionId: lastRivalFactionRef.current,
      }) ?? activeFactions[0];
    lastRivalFactionRef.current = chosenFaction;

    const plan = planAiTurn({
      factionId: chosenFaction,
      cityOwnership,
      cities: CITIES,
      cityStats,
      cityTroops,
      officers,
      diplomacyState,
      seasonId: activeSeasonId,
      weatherId,
    });

    if (plan.action === 'fortify') {
      const city = CITIES.find(c => c.id === plan.cityId);
      setCityStats(prev => {
        const cur = prev[plan.cityId];
        return cur
          ? {
              ...prev,
              [plan.cityId]: {
                ...cur,
                defense: Math.min(100, cur.defense + plan.defenseGain),
                grain: cur.grain + plan.grainGain,
              },
            }
          : prev;
      });
      if (plan.troopGain > 0) {
        setCityTroops(prev => ({
          ...prev,
          [plan.cityId]: (prev[plan.cityId] ?? 0) + plan.troopGain,
        }));
      }
      setInteriorLogs(prev => [
        `🛡️ 【AI军师运筹】暂缓出征，加固 [${city?.name ?? plan.cityId}] 城防 +${plan.defenseGain} 并募兵 ${plan.troopGain.toLocaleString()}！`,
        ...prev,
      ]);
      return;
    }

    if (plan.action !== 'attack') return;

    const origin = CITIES.find(c => c.id === plan.originCityId);
    const target = CITIES.find(c => c.id === plan.targetCityId);
    const general =
      plan.attackingOfficer ??
      selectAiCommander(officers, chosenFaction, 'attack', {
        seasonId: activeSeasonId,
        weatherId,
      });

    if (!origin || !target || !general) return;

    setExpeditionOriginId(origin.id);
    setExpeditionTargetId(target.id);
    setSelectedGeneralId(general.id);
    setExpeditionTroopCount(plan.dispatchTroops);

    // Provide visual notice and execute
    setInteriorLogs(prev => [
      `🤖 【AI军师自主出征】[${origin.name}] 驻将 【${general.name}】 统兵 ${plan.dispatchTroops.toLocaleString()} 远征 [${target.name}]（胜率 ${plan.estimatedWinChance}%）！`,
      ...prev
    ]);
    setTimeout(() => {
      executeExpedition(origin.id, target.id, general.id, {
        autoDeploy: true,
        attackingTroops: plan.dispatchTroops,
        triggerSource: 'autoplay',
      });
    }, 200);
  };

  const handleResetMap = () => {
    const defaultOwnership = getScenarioDefaultOwnership(selectedScenario.id);
    setCityOwnership(defaultOwnership);
    setExpeditionLogs([]);
    setExpeditionStep(-1);
    setIsExpeditionRunning(false);
    setExpeditionBattleVisual(null);
    clearRivalAnimation();
    resetMapZoom();
    setWorldState(createWorldState(FACTIONS));
    setMigrationState(createInitialMigrationState());
    setDissolvedFactionIds([]);
    setCityHeads(
      createDefaultCityHeads({
        cities: CITIES,
        cityOwnership: defaultOwnership,
        officers,
        factions: FACTIONS,
      }),
    );
    setPoliticsNotice(null);
    setInlineCoupChallenge(null);
    setActiveWarBattle(null);
    setPendingCounterAttack(null);
    lastWorldTickKeyRef.current = '';
    lastMigrationTickKeyRef.current = '';
  };

  return (
    <div className="space-y-6">
      
      <div className="map-tabs-bar">
        <nav className="map-tabs" aria-label="地图视图">
          <Button id="tab-map-svg" aria-pressed={mapTab === 'svg-map'} onClick={() => setMapTab('svg-map')}><Compass size={15} />地图</Button>
          <Button id="tab-diplomacy" aria-pressed={mapTab === 'diplomacy'} onClick={() => setMapTab('diplomacy')}><Handshake size={15} />外交</Button>
          <Button id="tab-global-trade" aria-pressed={mapTab === 'global-trade'} onClick={() => { setTradeFaction(originControllerId); setMapTab('global-trade'); }}><Coins size={15} />商贸</Button>
          {selectedScenario.year === 2026 && (
            <Button id="tab-map-world-2026" aria-pressed={mapTab === 'world-2026'} onClick={() => setMapTab('world-2026')}>
              <Globe size={15} />事件{pending2026Events.length > 0 ? ` (${pending2026Events.length})` : ''}
            </Button>
          )}
          <Button id="tab-map-disasters" aria-pressed={mapTab === 'disasters'} onClick={() => setMapTab('disasters')}><AlertTriangle size={15} />灾疫{unresolvedActiveDisasters.length > 0 ? ` (${unresolvedActiveDisasters.length})` : ''}</Button>
          <Button id="tab-map-migrations" aria-pressed={mapTab === 'migrations'} onClick={() => setMapTab('migrations')}><Users size={15} />迁徙{migrationState.waves.length > 0 ? ` (${migrationState.waves.length})` : ''}</Button>
          {(() => {
            const tabAttacker = activeWarBattle?.attackerFactionId ?? originControllerId;
            const tabDefender =
              activeWarBattle?.defenderFactionId ?? (cityOwnership[effectiveExpeditionTargetId] || 'ronin');
            const canOpenWarTab =
              Boolean(activeWarBattle) ||
              (ownCities.length > 0 &&
                Boolean(effectiveExpeditionTargetId) &&
                tabAttacker !== tabDefender &&
                isPlayerFactionInBattle({
                  attackerFactionId: tabAttacker,
                  defenderFactionId: tabDefender,
                  playerFactionId: ownFactionId,
                  playerFactions: playerCombatantFactions,
                }));
            return (
              <Button
                id="tab-map-war-mode"
                aria-pressed={mapTab === 'war-mode'}
                disabled={!canOpenWarTab}
                title={canOpenWarTab ? '进入会战攻城' : '仅当玩家势力参战时才可进入会战'}
                onClick={() => {
                  if (canOpenWarTab) setMapTab('war-mode');
                }}
              >
                <Sword size={15} />会战
              </Button>
            );
          })()}
        </nav>

        <details className="game-disclosure game-disclosure-popover"><summary>电脑玩家与重置</summary><div className="game-settings-body">
          <Button id="btn-ai-autoplay" onClick={toggleAutoPlay} aria-pressed={autoPlay}>{autoPlay ? '停止 AI 托管' : 'AI 托管'}</Button>
          <Button id="btn-rivals" onClick={toggleRivals} aria-pressed={rivalsOn}>{rivalsOn ? '停止电脑对手' : '电脑对手'}</Button>
          <Button
            id="btn-ai-counterattack"
            onClick={() => {
              setAiCounterAttackOn(prev => {
                if (prev) setPendingCounterAttack(null);
                return !prev;
              });
            }}
            aria-pressed={aiCounterAttackOn}
          >
            {aiCounterAttackOn ? '停止 AI 反击' : 'AI 自动反击'}
          </Button>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
            <span>战事频率</span>
            <select
              id="select-war-pacing"
              value={warPacing}
              onChange={(e) => setWarPacing(e.target.value as WarPacingId)}
              className="bg-slate-900 border border-slate-700 text-slate-100 rounded-md px-2 py-1 text-xs"
            >
              {(Object.values(WAR_PACING_PRESETS) as { id: WarPacingId; label: string }[]).map(p => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <Button id="btn-reset-map" onClick={handleResetMap}><RefreshCw size={14} />重置地图</Button>
        </div></details>
      </div>
      {(autoPlay || rivalsOn) && <div className="map-activity" aria-live="polite">{autoPlay && <p>{autoStatus}</p>}{rivalsOn && <p>{rivalLogs[0]}</p>}</div>}

      {mapToast && (
        <div
          id="map-inline-toast"
          role="status"
          aria-live="polite"
          className={`map-toast is-${mapToast.tone}`}
        >
          <span>{mapToast.text}</span>
          <button
            type="button"
            onClick={() => setMapToast(null)}
            className="map-toast-close"
            aria-label="关闭通知"
          >
            ✕
          </button>
        </div>
      )}

      {selectedScenario.year === 2026 && pending2026Events.length > 0 && mapTab !== 'world-2026' && (
        <div className="world2026-alert-banner" role="status">
          <span>
            <Globe size={15} /> <strong>2026 地缘动态：</strong>
            {pending2026Events[0].title}（待决策方案）
          </span>
          <Button id="btn-jump-world2026" onClick={() => setMapTab('world-2026')}>前往局势推演</Button>
        </div>
      )}

      {unresolvedActiveDisasters.length > 0 && mapTab !== 'disasters' && (
        <div className="disaster-alert-banner" role="status">
          <span>
            <AlertTriangle size={15} /> <strong>突发历史灾疫：</strong>
            {unresolvedActiveDisasters[0].event.title}（波及 {unresolvedActiveDisasters[0].record.affectedCityNames.join('、')}）
          </span>
          <Button id="btn-jump-disasters" onClick={() => setMapTab('disasters')}>前往应急救灾</Button>
        </div>
      )}

      {pendingCounterAttack && mapTab !== 'war-mode' && (() => {
        const { plan, reasonLabel } = pendingCounterAttack;
        const aggrievedName = FACTIONS.find(f => f.id === plan.aggrievedFactionId)?.name ?? plan.aggrievedFactionId;
        const originName = CITIES.find(c => c.id === plan.originCityId)?.name ?? plan.originCityId;
        const targetName = CITIES.find(c => c.id === plan.targetCityId)?.name ?? plan.targetCityId;
        return (
          <div id="ai-counterattack-banner" className="disaster-alert-banner" role="status">
            <span>
              <Swords size={15} /> <strong>电脑 AI 发起反击：</strong>
              {aggrievedName} 因{reasonLabel}，正从【{originName}】反扑【{targetName}】！
            </span>
            <div className="flex items-center gap-2">
              <Button
                id="btn-launch-counterattack"
                onClick={() => {
                  setPendingCounterAttack(null);
                  openWarModeForBattle({
                    originCityId: plan.originCityId,
                    targetCityId: plan.targetCityId,
                    attackerFactionId: plan.aggrievedFactionId,
                    defenderFactionId: plan.targetFactionId,
                    attackingOfficerId: plan.attackingOfficerId,
                    defendingOfficerId: plan.defendingOfficerId,
                    autoDeploy: true,
                    triggerSource: 'counterattack',
                  });
                }}
              >
                ⚔️ 立即迎战反击
              </Button>
              <Button onClick={() => setPendingCounterAttack(null)}>暂缓</Button>
            </div>
          </div>
        );
      })()}

      {(() => {
        const liveRivalAnim =
          rivalBattleVisual ??
          (isExpeditionRunning && expeditionBattleVisual?.isSiege ? expeditionBattleVisual : null);
        if (!liveRivalAnim || mapTab === 'svg-map' || mapTab === 'war-mode') return null;
        const origCityName = CITIES.find(c => c.id === liveRivalAnim.origId)?.name ?? liveRivalAnim.origId;
        const targCityName = CITIES.find(c => c.id === liveRivalAnim.targId)?.name ?? liveRivalAnim.targId;
        return (
          <div id="rival-war-watch-banner" className="world2026-alert-banner" role="status">
            <span>
              <Swords size={15} /> <strong>诸侯交战实况：</strong>
              {liveRivalAnim.attackerFactionName} 正攻打 {liveRivalAnim.defenderFactionName}（{origCityName} ⚔️ {targCityName}）
            </span>
            <Button id="btn-watch-rival-war" onClick={() => setMapTab('svg-map')}>
              🗺️ 前往观战
            </Button>
          </div>
        );
      })()}

      {mapTab === 'world-2026' && selectedScenario.year === 2026 ? (
        <WorldSituation2026
          worldState={worldState}
          factions={FACTIONS}
          currentTick={currentWorldTick}
          timestampLabel={disasterTimestamp}
          onRespondEvent={handleRespondWorldEvent}
        />
      ) : mapTab === 'disasters' ? (
        <HistoricalDisastersPanel
          disasterState={disasterState}
          currentTick={currentDisasterTick}
          scenarioYear={selectedScenario.year}
          gold={playerGold}
          timestampLabel={disasterTimestamp}
          onTriggerDisaster={handleManualTriggerDisaster}
          onRespondDisaster={handleRespondToDisaster}
        />
      ) : mapTab === 'migrations' ? (
        <PeopleMigrationsPanel
          cities={CITIES}
          factions={FACTIONS}
          officers={officers}
          cityOwnership={cityOwnership}
          cityStats={cityStats}
          activeDisasterCityIds={unresolvedDisasterCityIds}
          migrationState={migrationState}
          playerFactionId={ownFactionId}
          gold={playerGold}
          timestampLabel={disasterTimestamp}
          onExecuteResettlement={handleExecuteResettlement}
          onFocusCity={cityName => {
            onSetCurrentCity?.(cityName);
            setMapTab('city-view');
          }}
        />
      ) : mapTab === 'diplomacy' ? (
        <DiplomacyPanel
          factions={FACTIONS}
          officers={officers}
          playerFactions={
            initialPlayerFactions && initialPlayerFactions.length > 0
              ? initialPlayerFactions
              : ownFactionId ? [ownFactionId] : []
          }
          playerFactionId={ownFactionId}
          diplomacyState={diplomacyState ?? createInitialDiplomacyState(FACTIONS)}
          gold={playerGold}
          timestampLabel={disasterTimestamp}
          onExecuteMission={
            onExecuteDiplomacyMission ?? (() => ({ ok: false, error: '当前页面暂未启用外交行动' }))
          }
          onCancelPact={onCancelDiplomaticPact ?? (() => {})}
        />
      ) : mapTab === 'global-trade' ? (
        <GlobalTrade cities={CITIES} ownership={cityOwnership} stores={cityStats} factions={FACTIONS}
          playerFaction={tradeFaction} gold={playerGold} logs={tradeLogs} onTrade={handleGlobalTrade}
          debts={countryDebts} diplomacyState={diplomacyState}
          disasterFreightMultiplier={disasterTradePolicy.freightMultiplier}
          activeDisasterLabels={disasterTradePolicy.activeLabels}
          getWorldTradePolicy={partnerFactionId => getTradeWorldPolicy(tradeFaction, partnerFactionId)}
          onChangeDebt={handleCountryDebt} />
      ) : mapTab === 'svg-map' ? (
        <div className="space-y-4">
          
          <div className="space-y-2">
            <div className="map-filter-bar">
              <label>战区<select aria-label="战区" value={selectedTheater} onChange={event => handleTheaterChange(event.target.value as AsiaTheater)}>{ASIA_THEATERS.map(th => <option key={th.id} value={th.id}>{th.name} · {th.id === 'all' ? CITIES.length : CITIES.filter(city => city.theater === th.id).length}</option>)}</select></label>
              <details className="game-disclosure game-disclosure-popover"><summary>地图设置</summary><div className="game-settings-body">
                <label className="game-check"><input id="toggle-faction-legend" type="checkbox" checked={showFactionLegend} onChange={event => { const next = event.target.checked; setShowFactionLegend(next); if (!next) setSelectedFactionFilter('all'); }} />势力图例</label>
                <label className="game-check"><input id="toggle-190-border" type="checkbox" checked={show190Border} onChange={event => setShow190Border(event.target.checked)} />汉境国界</label>
                <label className="game-check"><input id="toggle-trade-routes" type="checkbox" checked={showTradeRoutes} onChange={event => setShowTradeRoutes(event.target.checked)} />丝路航线</label>
                <label className="game-check"><input id="toggle-migrations" type="checkbox" checked={showMigrations} onChange={event => setShowMigrations(event.target.checked)} />人口迁徙图</label>
                <label className="game-check"><input id="toggle-topography" type="checkbox" checked={showTopography} onChange={event => setShowTopography(event.target.checked)} />山川地貌</label>
                <label className="game-check"><input id="toggle-wide-view" type="checkbox" checked={isWideView} onChange={event => setIsWideView(event.target.checked)} />全景宽屏</label>
              </div></details>
            </div>
          </div>

          <div className={`grid grid-cols-1 ${isWideView ? 'lg:grid-cols-1' : 'lg:grid-cols-12'} gap-6`}>
          
          {/* SVG Interactive Map */}
          <div className={`${isWideView ? 'w-full' : 'lg:col-span-8'} bg-slate-950 p-3.5 rounded-2xl border border-slate-900 flex flex-col justify-between relative overflow-hidden min-h-[460px]`}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 z-10">
              <div id="map-faction-legend" className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                {showFactionLegend ? (
                  <>
                    {activeMapFactions.map(({ faction: f, cityCount }) => {
                      const isFactionSelected = selectedFactionFilter === f.id;
                      return (
                        <button
                          key={f.id}
                          id={`btn-map-faction-${f.id}`}
                          type="button"
                          aria-pressed={isFactionSelected}
                          title={`${f.name} · 当前占据 ${cityCount} 城（点击高亮）`}
                          onClick={() => setSelectedFactionFilter(prev => (prev === f.id ? 'all' : f.id))}
                          className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded transition-colors cursor-pointer text-[10.5px] font-sans whitespace-nowrap shrink-0 ${
                            isFactionSelected
                              ? 'bg-slate-800 text-slate-100 ring-1 ring-amber-400/60'
                              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/70'
                          }`}
                        >
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: `var(--color-country-${f.id}, var(--color-country-ronin))` }} />
                          <span>{f.name.slice(0, 2)}</span>
                          <span className="font-mono text-[9.5px] text-slate-500 tabular-nums">{cityCount}</span>
                        </button>
                      );
                    })}
                    {neutralMapCityCount > 0 && (
                      <button
                        id="btn-map-faction-ronin"
                        type="button"
                        aria-pressed={selectedFactionFilter === 'ronin'}
                        title={`中立 / 在野城池 · 共 ${neutralMapCityCount} 城（点击高亮）`}
                        onClick={() => setSelectedFactionFilter(prev => (prev === 'ronin' ? 'all' : 'ronin'))}
                        className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded transition-colors cursor-pointer text-[10.5px] font-sans whitespace-nowrap shrink-0 ${
                          selectedFactionFilter === 'ronin'
                            ? 'bg-slate-800 text-slate-100 ring-1 ring-amber-400/60'
                            : 'text-slate-500 hover:text-slate-300 hover:bg-slate-900/70'
                        }`}
                      >
                        <span className="w-2 h-2 rounded-full bg-country-ronin shrink-0" />
                        <span>中立</span>
                        <span className="font-mono text-[9.5px] text-slate-600 tabular-nums">{neutralMapCityCount}</span>
                      </button>
                    )}
                    <button
                      id="btn-toggle-faction-legend"
                      type="button"
                      onClick={() => {
                        setShowFactionLegend(false);
                        setSelectedFactionFilter('all');
                      }}
                      title="隐藏势力图例"
                      className="text-[10px] font-mono text-slate-500 hover:text-slate-300 px-1.5 py-0.5 rounded hover:bg-slate-900 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      隐藏
                    </button>
                  </>
                ) : (
                  <button
                    id="btn-toggle-faction-legend"
                    type="button"
                    onClick={() => setShowFactionLegend(true)}
                    title="展开当前在图势力图例"
                    className="inline-flex items-center gap-1.5 text-[10.5px] font-sans text-slate-400 hover:text-slate-200 bg-slate-900/80 border border-slate-800 px-2 py-0.5 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Eye size={11} />
                    <span>显示势力 ({activeMapFactions.length})</span>
                  </button>
                )}
              </div>

              <div id="city-type-legend" className="flex flex-wrap items-center gap-1.5">
                {(['trade', 'military', 'agriculture'] as CityType[]).map(typeKey => {
                  const meta = CITY_TYPE_META[typeKey];
                  const isActive = selectedCityTypeFilter === typeKey;
                  const count = CITIES.filter(c => c.cityType === typeKey).length;
                  return (
                    <button
                      key={typeKey}
                      id={`btn-city-type-${typeKey}`}
                      type="button"
                      aria-pressed={isActive}
                      title={`${meta.label} (${count}) · ${meta.desc}`}
                      onClick={() => setSelectedCityTypeFilter(prev => (prev === typeKey ? 'all' : typeKey))}
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10.5px] font-sans transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-slate-800 border-amber-400/70 text-slate-100'
                          : 'bg-slate-900/80 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-flex items-center justify-center h-4 w-4 bg-slate-950 border ${meta.shapeClass}`}
                        style={{ borderColor: meta.accentColor }}
                      >
                        <CityTypeIcon cityType={typeKey} size={10} style={{ color: meta.accentColor }} />
                      </span>
                      <span>{meta.label}</span>
                      <span className="font-mono text-[9.5px] text-slate-500 tabular-nums">{count}</span>
                    </button>
                  );
                })}
                <div id="city-size-legend" className="hidden xl:flex items-center gap-2 pl-2 ml-0.5 border-l border-slate-800/80 text-[10px] text-slate-500">
                  <span className="inline-flex items-center gap-1" title="边邑 (< 11万)">
                    <span className="w-2 h-2 rounded-full border border-slate-500 bg-slate-950" />边邑
                  </span>
                  <span className="inline-flex items-center gap-1" title="名镇 (11万–18万)">
                    <span className="w-3 h-3 rounded-full border border-slate-400 bg-slate-950" />名镇
                  </span>
                  <span className="inline-flex items-center gap-1" title="大城 (18万–27万)">
                    <span className="w-3.5 h-3.5 rounded-full border border-slate-300 bg-slate-950" />大城
                  </span>
                  <span className="inline-flex items-center gap-1" title="巨都 (≥ 27万)">
                    <span className="w-4 h-4 rounded-full border border-amber-400/80 bg-slate-950" />巨都
                  </span>
                </div>
                <span className="text-[10px] font-mono text-slate-600 hidden sm:inline ml-1">双击缩放</span>
              </div>
            </div>

            {/* Interactive SVG Canvas */}
            <div
              onDoubleClick={handleMapZoomDblClick}
              onPointerDown={handleMapPointerDown}
              onPointerMove={handleMapPointerMove}
              onPointerUp={handleMapPointerUp}
              onPointerLeave={() => {
                setHoveredCityId(null);
                if (panStartRef.current) {
                  panStartRef.current = null;
                  setIsPanningMap(false);
                }
              }}
              className="relative w-full aspect-[50/31] bg-[#020617] rounded-xl border border-slate-800/80 overflow-hidden select-none shadow-[inset_0_0_40px_rgba(2,6,23,0.9)]"
            >
              {/* Zoomable & pannable content wrapper */}
              <div
                className={`absolute inset-0 ${
                  isPanningMap ? 'transition-none cursor-grabbing' : 'transition-transform duration-500 ease-out'
                } ${mapZoom === 1 ? 'cursor-zoom-in' : isPanningMap ? 'cursor-grabbing' : 'cursor-grab'}`}
                style={{
                  transform: `translate(${mapPan.x}%, ${mapPan.y}%) scale(${mapZoom})`,
                  transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                }}
              >
              
              {/* Ambient map grid and continental vector geometry */}
              <svg className="absolute inset-0 w-full h-full text-slate-900 pointer-events-none" viewBox="0 0 1000 620" xmlns="http://www.w3.org/2000/svg">
                <defs>
                  <clipPath id="campaign-land-clip">
                    <use href="#campaign-landmass" />
                  </clipPath>
                  {/* Subtle diagonal hatch for unowned neutral lands */}
                  <pattern id="roninHatchPattern" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <line x1="0" y1="0" x2="0" y2="8" stroke="#94a3b8" strokeWidth="1" opacity="0.22" />
                  </pattern>
                  {/* Grid */}
                  <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
                    <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#1e293b" strokeWidth="0.5" opacity="0.16" />
                  </pattern>

                  {/* Ocean Gradient */}
                  <radialGradient id="oceanGrad" cx="50%" cy="50%" r="75%">
                    <stop offset="0%" stopColor="#051026" />
                    <stop offset="50%" stopColor="#030717" />
                    <stop offset="100%" stopColor="#01030a" />
                  </radialGradient>

                  {/* Landmass Gradient */}
                  <linearGradient id="landGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#0a1527" />
                    <stop offset="45%" stopColor="#0c182c" />
                    <stop offset="80%" stopColor="#0b172a" />
                    <stop offset="100%" stopColor="#070f1e" />
                  </linearGradient>

                  {/* Water Interior Fill (for Mediterranean, Black Sea, Caspian Sea, etc.) */}
                  <linearGradient id="inlandWaterGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#040e22" />
                    <stop offset="100%" stopColor="#020716" />
                  </linearGradient>

                  {/* River Gradients */}
                  <linearGradient id="riverGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.3" />
                    <stop offset="50%" stopColor="#38bdf8" stopOpacity="0.6" />
                    <stop offset="100%" stopColor="#0284c7" stopOpacity="0.3" />
                  </linearGradient>

                  {/* Desert Stipple Pattern */}
                  <pattern id="desertPattern" width="20" height="20" patternUnits="userSpaceOnUse">
                    <circle cx="5" cy="5" r="0.75" fill="#ca8a04" opacity="0.25" />
                    <circle cx="15" cy="15" r="0.75" fill="#eab308" opacity="0.2" />
                    <circle cx="12" cy="6" r="0.6" fill="#a16207" opacity="0.15" />
                  </pattern>

                  {/* Mountain Gradient */}
                  <linearGradient id="snowPeakGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#f8fafc" stopOpacity="0.65" />
                    <stop offset="40%" stopColor="#cbd5e1" stopOpacity="0.4" />
                    <stop offset="100%" stopColor="#334155" stopOpacity="0.1" />
                  </linearGradient>
                  
                  {/* Glowing Imperial Territory Fills */}
                  <radialGradient id="hanGlow" cx="72%" cy="46%" r="25%">
                    <stop offset="0%" stopColor="#ef4444" stopOpacity="0.18" />
                    <stop offset="70%" stopColor="#eab308" stopOpacity="0.08" />
                    <stop offset="100%" stopColor="#dc2626" stopOpacity="0.01" />
                  </radialGradient>

                  <radialGradient id="romeGlow" cx="18%" cy="47%" r="20%">
                    <stop offset="0%" stopColor="#dc2626" stopOpacity="0.16" />
                    <stop offset="80%" stopColor="#b91c1c" stopOpacity="0.04" />
                    <stop offset="100%" stopColor="#7f1d1d" stopOpacity="0.0" />
                  </radialGradient>

                  <radialGradient id="persiaGlow" cx="35%" cy="48%" r="18%">
                    <stop offset="0%" stopColor="#0d9488" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="#0f766e" stopOpacity="0.0" />
                  </radialGradient>

                  <radialGradient id="kushanGlow" cx="49%" cy="50%" r="18%">
                    <stop offset="0%" stopColor="#d97706" stopOpacity="0.16" />
                    <stop offset="100%" stopColor="#b45309" stopOpacity="0.0" />
                  </radialGradient>
                  
                  {/* Glow filter for boundary lines */}
                  <filter id="glowFilter" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur stdDeviation="3.5" result="blur" />
                    <feComposite in="SourceGraphic" in2="blur" operator="over" />
                  </filter>
                </defs>

                {/* Ocean Background */}
                <rect width="100%" height="100%" fill="url(#oceanGrad)" />
                <rect width="100%" height="100%" fill="url(#grid)" />

                {/* Cartographic Latitude / Longitude Graticule */}
                <g id="map-graticule" opacity="0.22" pointerEvents="none">
                  {[124, 248, 372, 496].map(latY => (
                    <path
                      key={`lat-${latY}`}
                      d={`M 0 ${latY} Q 500 ${latY + 18} 1000 ${latY}`}
                      fill="none"
                      stroke="#334155"
                      strokeWidth="0.7"
                      strokeDasharray="4 6"
                    />
                  ))}
                  {[160, 320, 480, 640, 800].map(lonX => (
                    <line
                      key={`lon-${lonX}`}
                      x1={lonX}
                      y1="0"
                      x2={lonX}
                      y2="620"
                      stroke="#334155"
                      strokeWidth="0.6"
                      strokeDasharray="4 6"
                    />
                  ))}
                </g>

                {/* Shallow Coastal Shelf Halo under Eurasian Landmass */}
                <path
                  d="M 45 340 Q 60 280 85 240 Q 115 210 145 180 Q 165 140 230 100 Q 320 80 430 65 Q 600 55 780 50 Q 880 50 950 60 Q 970 85 940 120 Q 900 150 875 190 Q 860 220 850 250 Q 820 255 790 270 Q 770 290 805 320 Q 825 360 815 410 Q 795 440 765 470 Q 735 500 725 550 Q 720 590 695 615 Q 675 605 660 560 Q 630 500 580 460 Q 550 430 535 440 Q 515 520 485 590 Q 455 540 435 470 Q 420 440 380 425 Q 350 470 330 515 Q 300 500 280 480 Q 275 420 260 380 Q 235 370 200 380 Q 160 395 125 365 Q 75 368 45 340 Z"
                  fill="none"
                  stroke="#0e3152"
                  strokeWidth="12"
                  strokeOpacity="0.45"
                  strokeLinejoin="round"
                />
                <path
                  d="M 45 340 Q 60 280 85 240 Q 115 210 145 180 Q 165 140 230 100 Q 320 80 430 65 Q 600 55 780 50 Q 880 50 950 60 Q 970 85 940 120 Q 900 150 875 190 Q 860 220 850 250 Q 820 255 790 270 Q 770 290 805 320 Q 825 360 815 410 Q 795 440 765 470 Q 735 500 725 550 Q 720 590 695 615 Q 675 605 660 560 Q 630 500 580 460 Q 550 430 535 440 Q 515 520 485 590 Q 455 540 435 470 Q 420 440 380 425 Q 350 470 330 515 Q 300 500 280 480 Q 275 420 260 380 Q 235 370 200 380 Q 160 395 125 365 Q 75 368 45 340 Z"
                  fill="none"
                  stroke="#1d4f7a"
                  strokeWidth="4"
                  strokeOpacity="0.35"
                  strokeLinejoin="round"
                />

                {/* Eurasian Continental Landmass Silhouette */}
                <path id="campaign-landmass"
                  d="M 45 340 Q 60 280 85 240 Q 115 210 145 180 Q 165 140 230 100 Q 320 80 430 65 Q 600 55 780 50 Q 880 50 950 60 Q 970 85 940 120 Q 900 150 875 190 Q 860 220 850 250 Q 820 255 790 270 Q 770 290 805 320 Q 825 360 815 410 Q 795 440 765 470 Q 735 500 725 550 Q 720 590 695 615 Q 675 605 660 560 Q 630 500 580 460 Q 550 430 535 440 Q 515 520 485 590 Q 455 540 435 470 Q 420 440 380 425 Q 350 470 330 515 Q 300 500 280 480 Q 275 420 260 380 Q 235 370 200 380 Q 160 395 125 365 Q 75 368 45 340 Z" 
                  fill="url(#landGrad)" 
                  stroke="#3b6080" 
                  strokeWidth="1.25" 
                />

                <PoliticalTerritories
                  cities={CITIES}
                  ownership={cityOwnership}
                  factionFilter={selectedFactionFilter}
                  colorOverrides={Object.fromEntries(
                    FACTIONS.filter(f => f.id.startsWith('custom_')).map(f => [f.id, f.color]),
                  )}
                />

                {/* Inland Seas and Major Water Bodies */}
                {/* Mediterranean Sea */}
                <path 
                  d="M 48 348 Q 75 330 100 320 Q 120 310 135 315 L 140 335 Q 165 345 185 335 Q 215 320 225 300 Q 240 315 255 330 L 245 362 Q 195 372 165 385 Q 125 358 115 358 Q 75 362 48 348 Z"
                  fill="url(#inlandWaterGrad)" 
                  stroke="#1e293b" 
                  strokeWidth="0.8" 
                />

                {/* Italian Peninsula & Sicily */}
                <path d="M 128 260 L 146 288 L 158 316 L 142 322 L 132 292 L 122 268 Z" fill="#0c182c" stroke="#334155" strokeWidth="0.9" />
                <path d="M 139 330 Q 149 330 145 340 Q 135 338 139 330 Z" fill="#0c182c" stroke="#334155" strokeWidth="0.8" />

                {/* Greek Peninsula, Peloponnese & Crete */}
                <path d="M 194 275 L 208 285 L 204 308 L 194 304 Z" fill="#0c182c" stroke="#334155" strokeWidth="0.8" />
                <path d="M 205 330 Q 225 328 220 336 Q 205 336 205 330 Z" fill="#0c182c" stroke="#334155" strokeWidth="0.8" />

                {/* Cyprus */}
                <path d="M 264 322 Q 275 320 272 326 Q 262 326 264 322 Z" fill="#0c182c" stroke="#334155" strokeWidth="0.7" />

                {/* Black Sea */}
                <path 
                  d="M 240 232 Q 270 218 295 228 Q 300 252 280 262 Q 250 256 240 232 Z" 
                  fill="url(#inlandWaterGrad)" 
                  stroke="#1e293b" 
                  strokeWidth="0.9" 
                />

                {/* Caspian Sea */}
                <path 
                  d="M 342 208 Q 358 212 362 238 Q 358 268 348 288 Q 336 278 338 244 Q 338 218 342 208 Z" 
                  fill="url(#inlandWaterGrad)" 
                  stroke="#1e293b" 
                  strokeWidth="0.9" 
                />

                {/* Red Sea */}
                <path 
                  d="M 260 372 L 285 458 L 275 464 L 250 382 Z" 
                  fill="url(#inlandWaterGrad)" 
                  stroke="#1e293b" 
                  strokeWidth="0.8" 
                />

                {/* Persian Gulf */}
                <path 
                  d="M 322 362 Q 346 376 370 410 L 360 416 Q 336 386 316 366 Z" 
                  fill="url(#inlandWaterGrad)" 
                  stroke="#1e293b" 
                  strokeWidth="0.8" 
                />

                {/* Baltic Sea */}
                <path 
                  d="M 145 150 Q 160 140 170 170 Q 155 190 145 180 Z" 
                  fill="url(#inlandWaterGrad)" 
                  stroke="#1e293b" 
                  strokeWidth="0.7" 
                />

                {/* British Isles */}
                <g id="british-isles" className="opacity-90">
                  <path d="M 66 172 Q 80 162 84 190 Q 75 224 65 214 Q 60 190 66 172 Z" fill="#0c182c" stroke="#334155" strokeWidth="0.8" />
                  <path d="M 44 186 Q 54 182 52 204 Q 42 214 44 186 Z" fill="#0c182c" stroke="#334155" strokeWidth="0.7" />
                </g>

                {/* Japanese Archipelago */}
                <g id="japan-archipelago" className="opacity-90">
                  <path d="M 945 110 Q 970 100 978 128 Q 950 146 945 110 Z" fill="#0c182c" stroke="#334155" strokeWidth="1" />
                  <path d="M 915 168 Q 955 182 980 216 Q 958 264 925 244 Q 912 205 915 168 Z" fill="#0c182c" stroke="#334155" strokeWidth="1" />
                  <path d="M 902 254 Q 926 244 918 282 Q 890 278 902 254 Z" fill="#0c182c" stroke="#334155" strokeWidth="1" />
                </g>

                {/* Offshore Asian Islands */}
                <path d="M 816 448 Q 826 472 820 498 Q 808 472 816 448 Z" fill="#0c1a2f" stroke="#334155" strokeWidth="0.8" />
                <path d="M 742 516 Q 755 528 748 542 Q 734 532 742 516 Z" fill="#0c1a2f" stroke="#334155" strokeWidth="0.8" />
                <path d="M 498 596 Q 508 605 502 615 Q 492 610 498 596 Z" fill="#0c1a2f" stroke="#334155" strokeWidth="0.8" />

                {/* Subtle core rivers (always crisp, zero text clutter) */}
                <path d="M 645 300 Q 685 240 735 220 T 755 248 T 725 290 T 780 265 T 820 255" fill="none" stroke="url(#riverGradient)" strokeWidth="2.4" strokeLinecap="round" opacity="0.48" />
                <path d="M 635 365 Q 675 375 700 345 T 755 352 T 805 342 T 845 330" fill="none" stroke="url(#riverGradient)" strokeWidth="2.6" strokeLinecap="round" opacity="0.48" />

                {/* Subtle cartographic water body labels */}
                <g id="map-sea-labels" className="select-none font-serif" fill="#476c8d" opacity="0.58" pointerEvents="none">
                  <text x="195" y="362" fontSize="9.5" letterSpacing="3" textAnchor="middle">地中海</text>
                  <text x="272" y="246" fontSize="7.5" letterSpacing="1.5" textAnchor="middle">黑海</text>
                  <text x="348" y="254" fontSize="7.5" letterSpacing="1" textAnchor="middle">里海</text>
                  <text x="352" y="405" fontSize="7" letterSpacing="0.5" textAnchor="middle">波斯湾</text>
                  <text x="268" y="430" fontSize="7" letterSpacing="1" textAnchor="middle" transform="rotate(66 268 430)">红海</text>
                  <text x="890" y="340" fontSize="9.5" letterSpacing="2.5" textAnchor="middle">东海</text>
                  <text x="802" y="540" fontSize="9.5" letterSpacing="2.5" textAnchor="middle">南海</text>
                  <text x="415" y="548" fontSize="11" letterSpacing="4" textAnchor="middle">印度洋</text>
                </g>

                {/* Cartographic Compass Rose */}
                <g id="map-compass-rose" transform="translate(56, 558)" opacity="0.42" pointerEvents="none">
                  <circle r="20" fill="none" stroke="#64748b" strokeWidth="0.8" />
                  <circle r="15" fill="none" stroke="#475569" strokeWidth="0.5" strokeDasharray="2 2" />
                  <polygon points="0,-18 3.2,-3 0,0 -3.2,-3" fill="#e2e8f0" />
                  <polygon points="0,18 3.2,3 0,0 -3.2,3" fill="#475569" />
                  <polygon points="-18,0 -3,-3 0,0 -3,3" fill="#475569" />
                  <polygon points="18,0 3,-3 0,0 3,3" fill="#475569" />
                  <circle r="1.8" fill="#fbbf24" />
                  <text y="-23" textAnchor="middle" fill="#cbd5e1" fontSize="7" fontFamily="serif" fontWeight="bold">北</text>
                </g>

                {/* Strategic Neighbor Connectivity Lines for Selected City */}
                {(() => {
                  const selOwner = cityOwnership[selectedCity.id] || 'ronin';
                  const neighbors = getNearbyCitiesForOrigin(selectedCity.id, CITIES);
                  const sx = selectedCity.x * 10;
                  const sy = selectedCity.y * 6.2;
                  return (
                    <g id="selected-city-routes" pointerEvents="none">
                      {neighbors.map(nb => {
                        const nbOwner = cityOwnership[nb.id] || 'ronin';
                        const isHovered = hoveredCityId === nb.id;
                        const color =
                          nbOwner === 'ronin'
                            ? '#34d399'
                            : nbOwner === selOwner
                              ? '#fbbf24'
                              : '#fb7185';
                        return (
                          <line
                            key={`route-${selectedCity.id}-${nb.id}`}
                            x1={sx}
                            y1={sy}
                            x2={nb.x * 10}
                            y2={nb.y * 6.2}
                            stroke={color}
                            strokeWidth={isHovered ? 2.1 : 1.15}
                            strokeOpacity={isHovered ? 0.85 : 0.36}
                            strokeDasharray="4 4"
                            strokeLinecap="round"
                          />
                        );
                      })}
                    </g>
                  );
                })()}

                {/* Topography Layer: Eurasian Mountains, Deserts, Lakes, Rivers */}
                {showTopography && (
                  <g id="topography-layer" className="transition-opacity duration-300">
                    {/* Lake Baikal */}
                    <path d="M 680 82 Q 705 55 715 82 Q 695 110 680 82 Z" fill="#0284c7" opacity="0.45" stroke="#38bdf8" strokeWidth="1" />
                    {/* Mountain ranges */}
                    <path d="M 105 252 Q 130 242 155 254" fill="none" stroke="#64748b" strokeWidth="2" strokeDasharray="3 2" opacity="0.55" />
                    <path d="M 295 236 Q 320 228 340 238" fill="none" stroke="#64748b" strokeWidth="2" strokeDasharray="3 2" opacity="0.5" />
                    <path d="M 330 320 Q 350 340 365 365" fill="none" stroke="#64748b" strokeWidth="2" strokeDasharray="3 2" opacity="0.5" />
                    <ellipse cx="510" cy="235" rx="70" ry="26" fill="url(#desertPattern)" stroke="#a16207" strokeWidth="0.5" strokeDasharray="3 3" opacity="0.55" />
                    <ellipse cx="680" cy="140" rx="75" ry="22" fill="url(#desertPattern)" stroke="#a16207" strokeWidth="0.5" strokeDasharray="3 3" opacity="0.45" />
                    <polygon points="440,320 510,310 590,345 610,405 570,435 490,420 445,365" fill="#0e1e36" stroke="#334155" strokeWidth="1" />
                    <path d="M 450 360 L 475 332 L 500 350 L 530 322 L 560 345 L 585 335 L 600 370 L 575 395 L 545 375 L 515 400 L 485 385 Z" fill="url(#snowPeakGrad)" stroke="#cbd5e1" strokeWidth="0.7" opacity="0.7" />
                    <path d="M 460 220 Q 510 210 560 228" fill="none" stroke="#475569" strokeWidth="2" strokeDasharray="4 3" opacity="0.5" />
                    <path d="M 465 275 Q 520 270 575 282" fill="none" stroke="#475569" strokeWidth="2" strokeDasharray="4 3" opacity="0.5" />
                    <path d="M 645 320 Q 675 330 705 322" fill="none" stroke="#475569" strokeWidth="2" strokeDasharray="3 3" opacity="0.45" />
                    <path d="M 660 190 Q 720 180 770 195" fill="none" stroke="#475569" strokeWidth="2" strokeDasharray="4 3" opacity="0.45" />
                    {/* Secondary Rivers */}
                    <path d="M 130 225 Q 170 232 210 226 T 245 234" fill="none" stroke="url(#riverGradient)" strokeWidth="2" strokeLinecap="round" opacity="0.45" />
                    <path d="M 240 365 Q 242 410 248 460" fill="none" stroke="url(#riverGradient)" strokeWidth="2.2" strokeLinecap="round" opacity="0.45" />
                    <path d="M 285 300 Q 310 325 340 365" fill="none" stroke="url(#riverGradient)" strokeWidth="2.2" strokeLinecap="round" opacity="0.45" />
                    <path d="M 445 320 Q 435 370 422 418" fill="none" stroke="url(#riverGradient)" strokeWidth="2.2" strokeLinecap="round" opacity="0.45" />
                    <path d="M 485 365 Q 520 385 550 415" fill="none" stroke="url(#riverGradient)" strokeWidth="2.2" strokeLinecap="round" opacity="0.45" />
                    <path d="M 650 405 Q 670 450 705 500 T 725 560" fill="none" stroke="url(#riverGradient)" strokeWidth="2.2" strokeLinecap="round" opacity="0.45" />
                  </g>
                )}

                {/* 190 AD Historical Eurasian Dynasties & Empires Borders Layer */}
                {show190Border && (
                  <g id="eurasian-empires-190-border" className="transition-opacity duration-500">
                    <path d="M 655 230 L 730 200 L 805 210 L 830 240 L 810 270 Q 830 320 840 370 L 820 430 L 780 475 L 720 490 L 655 450 L 635 390 L 580 260 L 640 240 Z" fill="url(#hanGlow)" opacity="0.75" />
                    <path d="M 85 240 L 140 220 L 210 230 L 255 280 L 285 315 L 260 360 L 230 370 L 120 360 L 75 360 L 65 310 Z" fill="url(#romeGlow)" opacity="0.75" />
                    <path d="M 310 280 L 360 270 L 395 320 L 380 380 L 330 385 L 300 330 Z" fill="url(#persiaGlow)" opacity="0.7" />
                    <path d="M 430 270 L 490 260 L 535 330 L 510 400 L 440 370 Z" fill="url(#kushanGlow)" opacity="0.7" />
                    <path d="M 590 250 L 645 240 L 690 215 L 740 208 L 790 204 L 830 210" fill="none" stroke="#f59e0b" strokeWidth="2" strokeDasharray="6 4" opacity="0.6" />
                    <g id="eurasian-realm-labels" className="select-none font-serif opacity-55">
                      <text x="155" y="255" fill="#fca5a5" className="text-[9px] font-bold tracking-widest" textAnchor="middle">罗马</text>
                      <text x="350" y="330" fill="#99f6e4" className="text-[9px] font-bold tracking-widest" textAnchor="middle">波斯</text>
                      <text x="480" y="330" fill="#fef08a" className="text-[9px] font-bold tracking-widest" textAnchor="middle">贵霜</text>
                      <text x="685" y="105" fill="#c7d2fe" className="text-[9px] font-bold tracking-widest" textAnchor="middle">草原</text>
                    </g>
                  </g>
                )}

                {/* Silk Road & Eurasian Trade Routes Layer */}
                {showTradeRoutes && (
                  <g id="trade-routes-layer" className="transition-opacity duration-300 opacity-70">
                    <path d="M 140 273 L 200 285 L 280 291 L 340 310 L 400 236 L 490 248 L 600 248 L 670 273 L 710 267" fill="none" stroke="#eab308" strokeWidth="2" strokeDasharray="6 4" className="animate-dash" style={{ animation: 'dash 1.8s linear infinite' }} />
                    <path d="M 140 273 L 120 329 L 240 347 L 280 291" fill="none" stroke="#dc2626" strokeWidth="1.5" strokeDasharray="5 3" />
                    <path d="M 340 310 L 400 236 L 280 161 L 650 112 L 710 118" fill="none" stroke="#0d9488" strokeWidth="1.5" strokeDasharray="4 4" />
                    <path d="M 670 273 L 640 372 L 530 347 L 450 291" fill="none" stroke="#10b981" strokeWidth="1.5" strokeDasharray="4 3" />
                    <path d="M 800 322 Q 810 400 720 465" fill="none" stroke="#14b8a6" strokeWidth="1.6" strokeDasharray="5 4" />
                    <path d="M 740 229 L 830 174 Q 880 210 940 248" fill="none" stroke="#f472b6" strokeWidth="1.5" strokeDasharray="5 4" />
                  </g>
                )}

                {/* Draw animated Two-Faction War Clash & Campaign March on SVG */}
                {(() => {
                  const activeBattle = isExpeditionRunning && expeditionBattleVisual
                    ? { ...expeditionBattleVisual, step: expeditionStep }
                    : (rivalBattleVisual ?? initialBattleVisual ?? null);
                  if (!activeBattle) return null;

                  const origCity = CITIES.find(c => c.id === activeBattle.origId);
                  const targCity = CITIES.find(c => c.id === activeBattle.targId);
                  if (!origCity || !targCity) return null;

                  const x1 = origCity.x * 10;
                  const y1 = origCity.y * 6.2;
                  const x2 = targCity.x * 10;
                  const y2 = targCity.y * 6.2;
                  const dx = x2 - x1;
                  const dy = y2 - y1;
                  const dist = Math.hypot(dx, dy) || 1;
                  const ux = dx / dist;
                  const uy = dy / dist;
                  const px = -uy;
                  const py = ux;
                  const angleDeg = Math.atan2(dy, dx) * (180 / Math.PI);

                  // Place clash point slightly ahead of target city so both factions face off visibly
                  const clashRatio = activeBattle.isSiege
                    ? (dist > 95 ? Math.min(0.76, (dist - 36) / dist) : 0.56)
                    : 0.72;
                  const cx = x1 + dx * clashRatio;
                  const cy = y1 + dy * clashRatio;
                  const gap = Math.min(20, Math.max(11, dist * 0.14));
                  const ax = cx - ux * gap;
                  const ay = cy - uy * gap;
                  const bx = cx + ux * gap;
                  const by = cy + uy * gap;

                  const step = activeBattle.step;
                  const isClashing = activeBattle.isSiege && (step === 2 || step === 3);
                  const isResolved = step >= 4;
                  const atkColor = activeBattle.attackerColor;
                  const defColor = activeBattle.defenderColor;

                  const marchAnimDuration = weatherId === 'heavy_rain' ? '3.2s'
                    : weatherId === 'dense_fog' ? '2.4s'
                    : weatherId === 'snow' ? '2.8s'
                    : weatherId === 'rainy' ? '1.8s'
                    : weatherId === 'windy' ? '1.4s' : '1.0s';

                  return (
                    <g id="expedition-march-path">
                      {/* Attacker advance trajectory */}
                      <line
                        x1={x1}
                        y1={y1}
                        x2={activeBattle.isSiege ? ax : x2}
                        y2={activeBattle.isSiege ? ay : y2}
                        stroke={atkColor}
                        strokeWidth="6"
                        strokeOpacity="0.22"
                        strokeLinecap="round"
                      />
                      <line
                        x1={x1}
                        y1={y1}
                        x2={activeBattle.isSiege ? ax : x2}
                        y2={activeBattle.isSiege ? ay : y2}
                        stroke={atkColor}
                        strokeWidth="3"
                        strokeDasharray={weatherId === 'heavy_rain' ? '4 8' : weatherId === 'dense_fog' ? '6 6' : '8 5'}
                        className="animate-dash"
                        style={{
                          strokeDashoffset: 100,
                          animation: `dash ${marchAnimDuration} linear infinite`,
                        }}
                      />

                      {/* Defender sortie line from target city to clash front */}
                      {activeBattle.isSiege && (
                        <>
                          <line
                            x1={x2}
                            y1={y2}
                            x2={bx}
                            y2={by}
                            stroke={defColor}
                            strokeWidth="5"
                            strokeOpacity="0.22"
                            strokeLinecap="round"
                          />
                          <line
                            x1={x2}
                            y1={y2}
                            x2={bx}
                            y2={by}
                            stroke={defColor}
                            strokeWidth="2.5"
                            strokeDasharray="6 4"
                            className="animate-dash"
                            style={{
                              strokeDashoffset: 80,
                              animation: 'dash 0.9s linear infinite',
                            }}
                          />
                        </>
                      )}

                      {/* Origin & target mobilization halos */}
                      <circle
                        cx={x1}
                        cy={y1}
                        r="14"
                        fill="none"
                        stroke={atkColor}
                        strokeWidth="1.8"
                        strokeOpacity="0.65"
                        className="animate-ping"
                      />
                      <circle
                        cx={x2}
                        cy={y2}
                        r={isResolved && activeBattle.siegeWin ? '20' : '14'}
                        fill={isResolved && activeBattle.siegeWin ? atkColor : 'none'}
                        fillOpacity={isResolved && activeBattle.siegeWin ? '0.18' : '0'}
                        stroke={isResolved && activeBattle.siegeWin ? atkColor : defColor}
                        strokeWidth="2"
                        className="animate-ping"
                      />

                      {/* Two opposing faction battle formations fighting each other */}
                      {activeBattle.isSiege && step >= 1 && (
                        <g id="faction-war-clash-svg">
                          {/* Attacker 3-unit spearhead wedge lunging toward defender */}
                          <motion.g
                            animate={
                              isClashing
                                ? {
                                    x: [0, ux * 11, -ux * 3, ux * 9, 0],
                                    y: [0, uy * 11, -uy * 3, uy * 9, 0],
                                  }
                                : isResolved && activeBattle.siegeWin
                                  ? { x: x2 - ax, y: y2 - ay, scale: 1.15 }
                                  : isResolved && !activeBattle.siegeWin
                                    ? { x: -ux * 22, y: -uy * 22, opacity: 0.45 }
                                    : { x: 0, y: 0 }
                            }
                            transition={
                              isClashing
                                ? { duration: 0.72, repeat: Infinity, ease: 'easeInOut' }
                                : { duration: 0.55, ease: 'easeOut' }
                            }
                          >
                            {[-1, 0, 1].map(wing => {
                              const wx = ax + px * wing * 9 - ux * Math.abs(wing) * 5;
                              const wy = ay + py * wing * 9 - uy * Math.abs(wing) * 5;
                              return (
                                <g key={`atk-unit-${wing}`} transform={`translate(${wx}, ${wy}) rotate(${angleDeg})`}>
                                  <circle r="7.5" fill={atkColor} fillOpacity="0.25" />
                                  <polygon
                                    points="9,0 -6,-5.5 -3,0 -6,5.5"
                                    fill={atkColor}
                                    stroke="#ffffff"
                                    strokeWidth="1.1"
                                  />
                                </g>
                              );
                            })}
                          </motion.g>

                          {/* Defender 3-unit shield/counter-charge formation striking back */}
                          <motion.g
                            animate={
                              isClashing
                                ? {
                                    x: [0, -ux * 10, ux * 3, -ux * 8, 0],
                                    y: [0, -uy * 10, uy * 3, -uy * 8, 0],
                                  }
                                : isResolved && activeBattle.siegeWin
                                  ? { x: ux * 14, y: uy * 14, opacity: 0.3 }
                                  : isResolved && !activeBattle.siegeWin
                                    ? { x: -ux * 6, y: -uy * 6, scale: 1.18 }
                                    : { x: 0, y: 0 }
                            }
                            transition={
                              isClashing
                                ? { duration: 0.72, repeat: Infinity, ease: 'easeInOut', delay: 0.14 }
                                : { duration: 0.55, ease: 'easeOut' }
                            }
                          >
                            {[-1, 0, 1].map(wing => {
                              const wx = bx + px * wing * 9 + ux * Math.abs(wing) * 5;
                              const wy = by + py * wing * 9 + uy * Math.abs(wing) * 5;
                              return (
                                <g key={`def-unit-${wing}`} transform={`translate(${wx}, ${wy}) rotate(${angleDeg + 180})`}>
                                  <circle r="7.5" fill={defColor} fillOpacity="0.25" />
                                  <polygon
                                    points="8,0 -5,-6 -5,6"
                                    fill={defColor}
                                    stroke="#ffffff"
                                    strokeWidth="1.1"
                                  />
                                </g>
                              );
                            })}
                          </motion.g>

                          {/* Crossfire arrow & fire volleys flying back and forth between factions */}
                          {isClashing && (
                            <g id="faction-war-volleys">
                              {[-6, 0, 6].map((offset, idx) => (
                                <React.Fragment key={`volley-${idx}`}>
                                  {/* Attacker -> Defender volley */}
                                  <motion.line
                                    x1={ax + px * offset}
                                    y1={ay + py * offset}
                                    x2={ax + px * offset + ux * 10}
                                    y2={ay + py * offset + uy * 10}
                                    stroke={weatherId === 'windy' ? '#fb923c' : '#fde047'}
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    animate={{
                                      x1: [ax + px * offset, bx + px * offset],
                                      y1: [ay + py * offset, by + py * offset],
                                      x2: [ax + px * offset + ux * 8, bx + px * offset + ux * 8],
                                      y2: [ay + py * offset + uy * 8, by + py * offset + uy * 8],
                                      opacity: [0.2, 1, 0],
                                    }}
                                    transition={{
                                      duration: 0.52,
                                      repeat: Infinity,
                                      delay: idx * 0.16,
                                      ease: 'linear',
                                    }}
                                  />
                                  {/* Defender -> Attacker counter-volley */}
                                  <motion.line
                                    x1={bx - px * offset}
                                    y1={by - py * offset}
                                    x2={bx - px * offset - ux * 10}
                                    y2={by - py * offset - uy * 10}
                                    stroke={defColor}
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    animate={{
                                      x1: [bx - px * offset, ax - px * offset],
                                      y1: [by - py * offset, ay - py * offset],
                                      x2: [bx - px * offset - ux * 8, ax - px * offset - ux * 8],
                                      y2: [by - py * offset - uy * 8, ay - py * offset - uy * 8],
                                      opacity: [0.2, 1, 0],
                                    }}
                                    transition={{
                                      duration: 0.56,
                                      repeat: Infinity,
                                      delay: idx * 0.18 + 0.08,
                                      ease: 'linear',
                                    }}
                                  />
                                </React.Fragment>
                              ))}

                              {/* Center Clash Shockwave & Crossed Slash Sparks */}
                              <motion.circle
                                cx={cx}
                                cy={cy}
                                r="5"
                                fill="none"
                                stroke="#fbbf24"
                                strokeWidth="2.2"
                                animate={{ r: [4, 24], opacity: [0.95, 0] }}
                                transition={{ duration: 0.7, repeat: Infinity, ease: 'easeOut' }}
                              />
                              <motion.circle
                                cx={cx}
                                cy={cy}
                                r="5"
                                fill="none"
                                stroke="#ffffff"
                                strokeWidth="1.6"
                                animate={{ r: [3, 17], opacity: [0.9, 0] }}
                                transition={{ duration: 0.7, repeat: Infinity, delay: 0.35, ease: 'easeOut' }}
                              />
                              <motion.g
                                transform={`translate(${cx}, ${cy})`}
                                animate={{ scale: [0.8, 1.3, 0.85], opacity: [0.7, 1, 0.7] }}
                                transition={{ duration: 0.45, repeat: Infinity, ease: 'easeInOut' }}
                              >
                                <path d="M -9 -9 L 9 9 M 9 -9 L -9 9" stroke="#fde047" strokeWidth="2.5" strokeLinecap="round" />
                                <circle r="4" fill="#fffbeb" />
                              </motion.g>
                            </g>
                          )}
                        </g>
                      )}
                    </g>
                  );
                })()}

                {/* Live People Migration Arcs Layer */}
                {showMigrations && migrationState.waves.length > 0 && (
                  <g id="migration-flows-layer" className="pointer-events-none">
                    {migrationState.waves.slice(0, 5).map(wave => {
                      const fromCity = CITIES.find(c => c.id === wave.fromCityId);
                      const toCity = CITIES.find(c => c.id === wave.toCityId);
                      if (!fromCity || !toCity) return null;
                      const x1 = fromCity.x * 10;
                      const y1 = fromCity.y * 6.2;
                      const x2 = toCity.x * 10;
                      const y2 = toCity.y * 6.2;
                      const ctrlX = (x1 + x2) / 2;
                      const ctrlY = Math.min(y1, y2) - Math.max(24, Math.hypot(x2 - x1, y2 - y1) * 0.2);
                      const meta = MIGRATION_CAUSE_META[wave.cause];
                      return (
                        <g key={wave.id}>
                          <path
                            d={`M ${x1} ${y1} Q ${ctrlX} ${ctrlY} ${x2} ${y2}`}
                            fill="none"
                            stroke={meta.color}
                            strokeWidth="2.2"
                            strokeDasharray="6 4"
                            className="animate-dash"
                            style={{ animation: 'dash 1.8s linear infinite' }}
                            opacity="0.88"
                          />
                          <circle cx={x2} cy={y2} r="4.5" fill={meta.color} opacity="0.8" />
                          <text
                            x={ctrlX}
                            y={Math.max(14, ctrlY + 12)}
                            textAnchor="middle"
                            fill={meta.color}
                            fontSize="7.5"
                            fontWeight="bold"
                          >
                            {meta.shortLabel} +{wave.count.toLocaleString()}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                )}
              </svg>

              {/* Render All Strategic City Nodes (proportional dot sizes, metropolis halos & distinct city-type icons) */}
              {CITIES.map(city => {
                const controllerId = cityOwnership[city.id] || 'ronin';
                const faction = FACTIONS.find(f => f.id === controllerId) || FACTIONS[5];
                const countryColor = `var(--color-country-${controllerId}, var(--color-country-ronin))`;
                const isSelected = selectedCity.id === city.id;
                const isMetropolis = city.tier === 'metropolis';
                const typeMeta = CITY_TYPE_META[city.cityType];
                const sizeMeta = getCityDotMetrics(city, cityStats[city.id]?.population);
                
                const isOrig = effectiveExpeditionOriginId === city.id;
                const isTarg = effectiveExpeditionTargetId === city.id;
                
                const isStationedNum = officers.filter(o => o.factionId === controllerId).length;
                const isFocusedTheater = selectedTheater === 'all' || city.theater === selectedTheater;
                const isFocusedType = selectedCityTypeFilter === 'all' || city.cityType === selectedCityTypeFilter;
                const isFocusedFaction = selectedFactionFilter === 'all' || controllerId === selectedFactionFilter;
                const isHighlighted = isFocusedTheater && isFocusedType && isFocusedFaction;

                return (
                  <div 
                    id={`city-node-${city.id}`}
                    data-city-tier={isMetropolis ? 'metropolis' : 'city'}
                    data-city-type={city.cityType}
                    data-city-size-tier={sizeMeta.sizeTier}
                    data-city-dot-px={sizeMeta.dotPx}
                    key={city.id}
                    style={{ left: `${city.x}%`, top: `${city.y}%` }}
                    title={`${isMetropolis ? '大都城 · ' : ''}${sizeMeta.sizeLabel} · ${typeMeta.label} · ${city.name} (${sizeMeta.population.toLocaleString()}人) · ${city.region} · ${faction.name}${isStationedNum > 0 ? ` (${isStationedNum}将)` : ''}`}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 group cursor-pointer transition-all duration-200 ${
                      isSelected || isOrig || isTarg ? 'z-30' : isMetropolis || sizeMeta.sizeTier === 'major' ? 'z-25 hover:z-30' : 'z-20 hover:z-30'
                    } ${
                      isHighlighted ? 'opacity-100 scale-100' : 'opacity-35 hover:opacity-95 scale-90'
                    }`}
                    onMouseEnter={() => setHoveredCityId(city.id)}
                    onMouseLeave={() => setHoveredCityId(prev => (prev === city.id ? null : prev))}
                    onClick={() => {
                      onSetCurrentCity?.(city.name);
                      setMapTab('city-view');
                    }}
                  >
                    <div className="relative flex items-center justify-center">
                      {(isSelected || isOrig || isTarg || isMetropolis) && (
                        <span
                          className={`absolute inline-flex pointer-events-none ${typeMeta.shapeClass} ${
                            isMetropolis ? 'h-6 w-6' : 'h-5 w-5'
                          } ${isSelected || isOrig || isTarg ? 'opacity-85' : 'opacity-45 group-hover:opacity-80'}`}
                          style={{
                            width: `${sizeMeta.ringPx}px`,
                            height: `${sizeMeta.ringPx}px`,
                            border: `1.5px solid ${
                              isOrig ? '#10b981' : isTarg ? '#f43f5e' : isSelected ? '#fbbf24' : countryColor
                            }`,
                          }}
                        />
                      )}

                      {/* Typed City Emblem Marker scaled proportionally by city population/size */}
                      <div
                        data-testid={`city-icon-${city.cityType}-${city.id}`}
                        className={`flex items-center justify-center bg-slate-950/95 border-2 transition-transform duration-200 shadow-sm ${typeMeta.shapeClass} ${
                          isMetropolis ? 'h-4 w-4 ring-1 ring-white/25' : ''
                        } ${
                          isSelected ? 'ring-2 ring-amber-400 scale-125' : 'group-hover:scale-125'
                        }`}
                        style={{
                          width: `${sizeMeta.dotPx}px`,
                          height: `${sizeMeta.dotPx}px`,
                          borderColor: isSelected ? '#fbbf24' : countryColor,
                        }}
                      >
                        <CityTypeIcon
                          cityType={city.cityType}
                          size={sizeMeta.iconPx}
                          style={{ color: typeMeta.accentColor }}
                        />
                      </div>

                      {/* Clean Single-Line City Label positioned cleanly below dot */}
                      <span
                        style={{ top: `${sizeMeta.labelTopPx}px` }}
                        className={`absolute left-1/2 -translate-x-1/2 rounded font-serif leading-tight whitespace-nowrap border transition-colors ${
                          isMetropolis ? 'px-2 py-0.5 text-[10.5px] font-bold' : sizeMeta.sizeTier === 'major' ? 'px-1.5 py-px text-[10px] font-semibold' : 'px-1.5 py-px text-[9.5px]'
                        } ${
                          isSelected 
                            ? 'bg-amber-400 text-slate-950 border-amber-400 font-bold' 
                            : isOrig
                              ? 'bg-emerald-950/95 text-emerald-300 border-emerald-500/60 font-semibold'
                              : isTarg
                                ? 'bg-rose-950/95 text-rose-300 border-rose-500/60 font-semibold'
                                : isMetropolis
                                  ? 'bg-slate-950/95 text-slate-100 border-slate-700 group-hover:text-amber-300 group-hover:border-amber-500/60'
                                  : 'bg-slate-950/85 text-slate-300 border-slate-800/80 group-hover:text-amber-300 group-hover:border-slate-600'
                        }`}>
                        {city.name}
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* Two-Faction Fighting HUD Overlay on Targeted Map Canvas */}
              {(() => {
                const activeBattle = isExpeditionRunning && expeditionBattleVisual
                  ? { ...expeditionBattleVisual, step: expeditionStep }
                  : (rivalBattleVisual ?? initialBattleVisual ?? null);
                if (!activeBattle || !activeBattle.isSiege || activeBattle.step < 0) return null;

                const origCity = CITIES.find(c => c.id === activeBattle.origId);
                const targCity = CITIES.find(c => c.id === activeBattle.targId);
                if (!origCity || !targCity) return null;

                const dx = targCity.x - origCity.x;
                const dy = targCity.y - origCity.y;
                const dist = Math.hypot(dx, dy) || 1;
                const ux = dx / dist;
                const uy = dy / dist;
                const clashRatio = dist > 9.5 ? Math.min(0.76, (dist - 3.6) / dist) : 0.56;
                const cx = origCity.x + dx * clashRatio;
                const cy = origCity.y + dy * clashRatio;
                const offset = Math.min(4.2, Math.max(2.4, dist * 0.22));
                const ax = cx - ux * offset;
                const ay = cy - uy * offset;
                const bx = cx + ux * offset;
                const by = cy + uy * offset;

                const isClashing = activeBattle.step === 2 || activeBattle.step === 3;
                const isResolved = activeBattle.step >= 4;
                const atkShort = activeBattle.attackerFactionName.slice(0, 2);
                const defShort = activeBattle.defenderFactionName.slice(0, 2);
                const tugRatio = isResolved
                  ? (activeBattle.siegeWin ? 86 : 16)
                  : activeBattle.successRate;
                const hudLeft = Math.min(82, Math.max(18, cx));
                const hudTop = Math.max(8, cy - 8.5);
                const phaseText = isResolved
                  ? (activeBattle.siegeWin ? `${atkShort} 破城` : `${defShort} 守胜`)
                  : isClashing
                    ? '两军激战'
                    : '接战前夕';

                return (
                  <div id="faction-war-hud-overlay" className="absolute inset-0 z-35 pointer-events-none select-none">
                    {/* Attacker Faction Army Marker */}
                    <motion.div
                      data-testid="war-anim-attacker"
                      className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 px-1.5 py-0.5 rounded border shadow-lg text-[9.5px] font-serif font-bold text-white whitespace-nowrap"
                      style={{
                        left: `${ax}%`,
                        top: `${ay}%`,
                        backgroundColor: 'rgba(2, 6, 23, 0.92)',
                        borderColor: activeBattle.attackerColor,
                      }}
                      animate={
                        isClashing
                          ? { x: [0, ux * 10, -ux * 3, ux * 8, 0], y: [0, uy * 6, -uy * 2, uy * 5, 0], scale: [1, 1.12, 0.98, 1.1, 1] }
                          : { x: 0, y: 0, scale: isResolved && !activeBattle.siegeWin ? 0.85 : 1 }
                      }
                      transition={isClashing ? { duration: 0.72, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.35 }}
                    >
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: activeBattle.attackerColor }} />
                      <span>⚔️ {atkShort}</span>
                    </motion.div>

                    {/* Center Clash Spark */}
                    <motion.div
                      data-testid="war-anim-clash"
                      className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center w-6 h-6 rounded-full bg-slate-950/90 border border-amber-400/70 shadow-[0_0_12px_rgba(251,191,36,0.6)] text-xs"
                      style={{ left: `${cx}%`, top: `${cy}%` }}
                      animate={
                        isClashing
                          ? { scale: [0.9, 1.3, 0.95], rotate: [-14, 14, -14] }
                          : { scale: 1, rotate: 0 }
                      }
                      transition={isClashing ? { duration: 0.48, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.3 }}
                    >
                      {isResolved ? (activeBattle.siegeWin ? '🏆' : '🛡️') : '⚔️'}
                    </motion.div>

                    {/* Defender Faction Army Marker */}
                    <motion.div
                      data-testid="war-anim-defender"
                      className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 px-1.5 py-0.5 rounded border shadow-lg text-[9.5px] font-serif font-bold text-white whitespace-nowrap"
                      style={{
                        left: `${bx}%`,
                        top: `${by}%`,
                        backgroundColor: 'rgba(2, 6, 23, 0.92)',
                        borderColor: activeBattle.defenderColor,
                      }}
                      animate={
                        isClashing
                          ? { x: [0, -ux * 9, ux * 3, -ux * 7, 0], y: [0, -uy * 6, uy * 2, -uy * 5, 0], scale: [1, 1.1, 0.96, 1.08, 1] }
                          : { x: 0, y: 0, opacity: isResolved && activeBattle.siegeWin ? 0.45 : 1 }
                      }
                      transition={isClashing ? { duration: 0.72, repeat: Infinity, ease: 'easeInOut', delay: 0.14 } : { duration: 0.35 }}
                    >
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: activeBattle.defenderColor }} />
                      <span>🛡️ {defShort}</span>
                    </motion.div>

                    {/* Live Two-Faction Clash Tug-of-War Banner */}
                    <div
                      data-testid="war-anim-scoreboard"
                      className="absolute -translate-x-1/2 -translate-y-full bg-slate-950/95 border border-slate-700/80 rounded-lg px-2 py-1 shadow-xl min-w-[146px]"
                      style={{ left: `${hudLeft}%`, top: `${hudTop}%` }}
                    >
                      <div className="flex items-center justify-between gap-2 text-[9px] font-serif font-bold whitespace-nowrap">
                        <span style={{ color: activeBattle.attackerColor }}>{activeBattle.attackerFactionName}</span>
                        <span className="text-amber-400 font-mono text-[8.5px]">{phaseText}</span>
                        <span style={{ color: activeBattle.defenderColor }}>{activeBattle.defenderFactionName}</span>
                      </div>
                      <div className="mt-1 h-1.5 w-full rounded-full overflow-hidden bg-slate-900 flex border border-slate-800">
                        <motion.div
                          className="h-full"
                          style={{ backgroundColor: activeBattle.attackerColor }}
                          animate={{
                            width: isClashing
                              ? [`${Math.max(20, tugRatio - 8)}%`, `${Math.min(80, tugRatio + 8)}%`, `${tugRatio}%`]
                              : `${tugRatio}%`,
                          }}
                          transition={isClashing ? { duration: 1.1, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.4 }}
                        />
                        <div className="h-full flex-1" style={{ backgroundColor: activeBattle.defenderColor }} />
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* CSS Animation Keyframes Inject for SVG March */}
              <style dangerouslySetInnerHTML={{__html: `
                @keyframes dash {
                  to {
                    stroke-dashoffset: 0;
                  }
                }
                .animate-dash {
                  animation: dash 1.4s linear infinite;
                }
                @keyframes rainEffect {
                  0% { background-position: 0px 0px; }
                  100% { background-position: -120px 240px; }
                }
                @keyframes heavyRainEffect {
                  0% { background-position: 0px 0px; }
                  100% { background-position: -180px 360px; }
                }
                @keyframes lightningFlash {
                  0%, 92%, 96%, 100% { opacity: 0; }
                  93%, 95% { opacity: 0.35; }
                }
                @keyframes windEffect {
                  0% { background-position: 0px 0px; }
                  100% { background-position: 300px 0px; }
                }
                @keyframes fogEffect {
                  0% { opacity: 0.15; transform: scale(1) translate(0px, 0px); }
                  50% { opacity: 0.35; transform: scale(1.05) translate(6px, -4px); }
                  100% { opacity: 0.15; transform: scale(1) translate(0px, 0px); }
                }
                @keyframes denseFogEffect {
                  0% { opacity: 0.4; transform: scale(1) translate(0px, 0px); }
                  50% { opacity: 0.85; transform: scale(1.1) translate(-20px, 10px); }
                  100% { opacity: 0.4; transform: scale(1) translate(0px, 0px); }
                }
                @keyframes snowEffect {
                  0% { background-position: 0px 0px; }
                  100% { background-position: 80px 240px; }
                }
                .animate-rain {
                  animation: rainEffect 1s linear infinite;
                }
                .animate-heavy-rain {
                  animation: heavyRainEffect 0.55s linear infinite;
                }
                .animate-lightning {
                  animation: lightningFlash 5s infinite;
                }
                .animate-wind {
                  animation: windEffect 2.8s linear infinite;
                }
                .animate-fog {
                  animation: fogEffect 7s ease-in-out infinite;
                }
                .animate-dense-fog {
                  animation: denseFogEffect 9s ease-in-out infinite;
                }
                .animate-snow {
                  animation: snowEffect 2.4s linear infinite;
                }
              `}} />

              {/* Dynamic Ambient Weather Canvas Overlays */}
              {weatherId === 'rainy' && (
                <div id="weather-overlay-rain" className="absolute inset-0 pointer-events-none z-10 overflow-hidden bg-blue-950/10 mix-blend-color-burn">
                  <svg className="w-full h-full opacity-65" xmlns="http://www.w3.org/2000/svg">
                    <defs>
                      <pattern id="rain-pattern" width="120" height="120" patternUnits="userSpaceOnUse">
                        <line x1="10" y1="0" x2="0" y2="40" stroke="#a5f3fc" strokeWidth="1.5" strokeLinecap="round" opacity="0.45" />
                        <line x1="50" y1="20" x2="40" y2="60" stroke="#a5f3fc" strokeWidth="1.5" strokeLinecap="round" opacity="0.35" />
                        <line x1="90" y1="10" x2="80" y2="50" stroke="#a5f3fc" strokeWidth="1.2" strokeLinecap="round" opacity="0.55" />
                        <line x1="30" y1="70" x2="20" y2="110" stroke="#a5f3fc" strokeWidth="1.2" strokeLinecap="round" opacity="0.45" />
                        <line x1="70" y1="60" x2="60" y2="100" stroke="#a5f3fc" strokeWidth="1.5" strokeLinecap="round" opacity="0.35" />
                      </pattern>
                    </defs>
                    <rect width="100%" height="100%" fill="url(#rain-pattern)" className="animate-rain" />
                  </svg>
                </div>
              )}

              {weatherId === 'heavy_rain' && (
                <div id="weather-overlay-heavy-rain" className="absolute inset-0 pointer-events-none z-10 overflow-hidden bg-sky-950/25">
                  {/* Lightning flash flicker */}
                  <div className="absolute inset-0 bg-white/20 pointer-events-none animate-lightning" />
                  <svg className="w-full h-full opacity-80" xmlns="http://www.w3.org/2000/svg">
                    <defs>
                      <pattern id="heavy-rain-pattern" width="140" height="140" patternUnits="userSpaceOnUse">
                        <line x1="15" y1="0" x2="0" y2="50" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" opacity="0.75" />
                        <line x1="45" y1="10" x2="30" y2="60" stroke="#e0f2fe" strokeWidth="2.2" strokeLinecap="round" opacity="0.8" />
                        <line x1="85" y1="0" x2="70" y2="50" stroke="#7dd3fc" strokeWidth="1.8" strokeLinecap="round" opacity="0.65" />
                        <line x1="120" y1="20" x2="105" y2="70" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" opacity="0.75" />
                        <line x1="25" y1="70" x2="10" y2="120" stroke="#7dd3fc" strokeWidth="1.8" strokeLinecap="round" opacity="0.65" />
                        <line x1="65" y1="80" x2="50" y2="130" stroke="#e0f2fe" strokeWidth="2.4" strokeLinecap="round" opacity="0.85" />
                        <line x1="105" y1="70" x2="90" y2="120" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" opacity="0.75" />
                        <circle cx="10" cy="120" r="3" fill="none" stroke="#7dd3fc" strokeWidth="0.8" opacity="0.4" />
                        <circle cx="50" cy="130" r="4" fill="none" stroke="#e0f2fe" strokeWidth="1" opacity="0.5" />
                        <circle cx="90" cy="120" r="3" fill="none" stroke="#7dd3fc" strokeWidth="0.8" opacity="0.4" />
                      </pattern>
                    </defs>
                    <rect width="100%" height="100%" fill="url(#heavy-rain-pattern)" className="animate-heavy-rain" />
                  </svg>
                </div>
              )}

              {weatherId === 'windy' && (
                <div id="weather-overlay-wind" className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
                  <svg className="w-full h-full opacity-45" xmlns="http://www.w3.org/2000/svg">
                    <defs>
                      <pattern id="wind-pattern" width="300" height="150" patternUnits="userSpaceOnUse">
                        <path d="M 0 30 Q 50 15 100 30 T 200 30" fill="none" stroke="#2dd4bf" strokeWidth="1.2" strokeDasharray="30, 200" opacity="0.6" />
                        <path d="M 50 70 Q 100 85 150 70 T 300 70" fill="none" stroke="#2dd4bf" strokeWidth="1.2" strokeDasharray="40, 180" opacity="0.5" />
                        <path d="M 120 110 Q 170 95 220 110 T 350 110" fill="none" stroke="#d9f99d" strokeWidth="1" strokeDasharray="50, 220" opacity="0.7" />
                      </pattern>
                    </defs>
                    <rect width="100%" height="100%" fill="url(#wind-pattern)" className="animate-wind" />
                  </svg>
                </div>
              )}

              {weatherId === 'foggy' && (
                <div id="weather-overlay-fog" className="absolute inset-0 pointer-events-none z-10 overflow-hidden bg-slate-900/15 mix-blend-overlay">
                  <div className="absolute inset-0 bg-gradient-to-tr from-slate-200/10 via-transparent to-slate-200/10 animate-fog" />
                  <div className="absolute inset-0 mix-blend-color-dodge opacity-25">
                    <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
                      <filter id="fog-filter">
                        <feTurbulence type="fractalNoise" baseFrequency="0.015" numOctaves="3" result="noise" />
                        <feColorMatrix type="matrix" values="1 0 0 0 1  0 1 0 0 1  0 0 1 0 1  0 0 0 0.25 0" />
                      </filter>
                      <rect width="100%" height="100%" filter="url(#fog-filter)" />
                    </svg>
                  </div>
                </div>
              )}

              {weatherId === 'dense_fog' && (
                <div id="weather-overlay-dense-fog" className="absolute inset-0 pointer-events-none z-10 overflow-hidden bg-indigo-950/35">
                  <div className="absolute inset-0 bg-gradient-to-r from-slate-300/20 via-indigo-200/25 to-slate-300/20 animate-dense-fog" />
                  <div className="absolute inset-0 mix-blend-color-dodge opacity-45">
                    <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
                      <filter id="dense-fog-filter">
                        <feTurbulence type="fractalNoise" baseFrequency="0.008" numOctaves="4" result="noise" />
                        <feColorMatrix type="matrix" values="1 0 0 0 0.8  0 1 0 0 0.85  0 0 1 0 1  0 0 0 0.55 0" />
                      </filter>
                      <rect width="100%" height="100%" filter="url(#dense-fog-filter)" />
                    </svg>
                  </div>
                </div>
              )}

              {weatherId === 'snow' && (
                <div id="weather-overlay-snow" className="absolute inset-0 pointer-events-none z-10 overflow-hidden bg-cyan-950/15">
                  <svg className="w-full h-full opacity-70" xmlns="http://www.w3.org/2000/svg">
                    <defs>
                      <pattern id="snow-pattern" width="100" height="100" patternUnits="userSpaceOnUse">
                        <circle cx="15" cy="15" r="2.5" fill="#e0f2fe" opacity="0.8" />
                        <circle cx="45" cy="35" r="1.8" fill="#bae6fd" opacity="0.7" />
                        <circle cx="80" cy="20" r="3" fill="#ffffff" opacity="0.9" />
                        <circle cx="25" cy="65" r="2" fill="#bae6fd" opacity="0.6" />
                        <circle cx="60" cy="80" r="3.2" fill="#ffffff" opacity="0.85" />
                        <circle cx="90" cy="70" r="1.5" fill="#e0f2fe" opacity="0.75" />
                      </pattern>
                    </defs>
                    <rect width="100%" height="100%" fill="url(#snow-pattern)" className="animate-snow" />
                  </svg>
                </div>
              )}
              
              </div>

              {/* Floating City Hover Preview Card */}
              {(() => {
                const hoveredCity = hoveredCityId ? CITIES.find(c => c.id === hoveredCityId) : null;
                if (!hoveredCity) return null;
                const hOwner = cityOwnership[hoveredCity.id] || 'ronin';
                const hFaction = FACTIONS.find(f => f.id === hOwner) || FACTIONS[FACTIONS.length - 1];
                const hStats = cityStats[hoveredCity.id];
                const hTroops = cityTroops[hoveredCity.id] ?? 0;
                const hMeta = CITY_TYPE_META[hoveredCity.cityType];
                const hSize = getCityDotMetrics(hoveredCity, hStats?.population);
                const placeLeft = hoveredCity.x > 62;
                return (
                  <div
                    id="map-city-hover-card"
                    className={`pointer-events-none absolute top-3 ${placeLeft ? 'left-3' : 'right-3'} z-40 w-56 rounded-xl border border-slate-700/80 bg-slate-950/92 p-3 shadow-2xl backdrop-blur-md`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-200 truncate">
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: `var(--color-country-${hOwner}, var(--color-country-ronin))` }}
                        />
                        {hFaction.name}
                      </span>
                      <span className="shrink-0">{hMeta.label} · {hSize.sizeLabel}</span>
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className="font-serif text-sm font-bold text-slate-100">{hoveredCity.name}</span>
                      <span className="text-[10px] text-slate-500">{hoveredCity.region}</span>
                    </div>
                    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-slate-800/80 pt-2 text-[10px] tabular-nums">
                      <div className="flex justify-between">
                        <dt className="text-slate-500">人口</dt>
                        <dd className="font-mono text-slate-200">{hSize.population.toLocaleString()}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">防备</dt>
                        <dd className="font-mono text-slate-200">{hStats?.defense ?? 70}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">驻兵</dt>
                        <dd className="font-mono text-amber-300">{hTroops.toLocaleString()}</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-slate-500">粮草</dt>
                        <dd className="font-mono text-emerald-300">{(hStats?.grain ?? 0).toLocaleString()}</dd>
                      </div>
                    </dl>
                    <p className="mt-1.5 text-[9.5px] text-slate-500">点击进入城内政略与军务</p>
                  </div>
                );
              })()}

              {/* Corner Zoom & Pan Toolbar */}
              <div
                id="map-zoom-controls"
                className="absolute bottom-2.5 right-2.5 z-30 flex items-center gap-1 rounded-lg border border-slate-800/90 bg-slate-950/85 p-1 backdrop-blur-sm"
              >
                <button
                  id="btn-map-zoom-out"
                  type="button"
                  onClick={() => adjustMapZoom(-0.5)}
                  disabled={mapZoom <= 1}
                  aria-label="缩小地图"
                  title="缩小地图"
                  className="h-6 w-6 rounded text-xs font-mono font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  −
                </button>
                <span className="min-w-[34px] text-center text-[10px] font-mono text-slate-300 tabular-nums">
                  {mapZoom.toFixed(1)}×
                </span>
                <button
                  id="btn-map-zoom-in"
                  type="button"
                  onClick={() => adjustMapZoom(0.5)}
                  disabled={mapZoom >= 3}
                  aria-label="放大地图"
                  title="放大地图"
                  className="h-6 w-6 rounded text-xs font-mono font-bold text-slate-200 hover:bg-slate-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  +
                </button>
                {mapZoom > 1 && (
                  <button
                    id="btn-map-zoom-reset"
                    type="button"
                    onClick={resetMapZoom}
                    className="ml-0.5 rounded border border-amber-500/40 px-2 py-0.5 text-[10px] font-mono font-bold text-amber-300 hover:bg-slate-900 hover:border-amber-400 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    复位
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Selected City Command details panel */}
          <div className={`${isWideView ? 'w-full' : 'lg:col-span-4'} flex flex-col gap-5`}>
            
            {/* Selected City Command Board */}
            <div className="bg-slate-950 border border-slate-900 rounded-2xl p-5 space-y-4">
              <div
                key={selectedCity.id}
                id="city-command-header"
                className="city-header-interactive group flex justify-between items-start border border-transparent border-b-slate-900 rounded-xl px-2.5 -mx-2.5 pt-2 -mt-2 pb-3"
              >
                <div>
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-400 flex-wrap">
                    <span className="font-bold" style={{ color: selectedCityController.color }}>
                      {selectedCity.region}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {ASIA_THEATERS.find(t => t.id === selectedCity.theater)?.name || selectedCity.theater}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={`inline-flex items-center gap-1 font-medium ${CITY_TYPE_META[selectedCity.cityType].textClass}`}>
                      <CityTypeIcon cityType={selectedCity.cityType} size={11} />
                      {CITY_TYPE_META[selectedCity.cityType].label}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-300">
                      {getCityDotMetrics(selectedCity, cityStats[selectedCity.id]?.population).sizeLabel}
                    </span>
                  </div>
                  <h3
                    title={selectedCity.description}
                    className="text-xl font-serif font-black text-slate-100 mt-1 flex items-center gap-2 transition-colors duration-200 group-hover:text-amber-200"
                  >
                    <span className="inline-flex transition-transform duration-200 group-hover:scale-110">
                      <CityTypeIcon
                        cityType={selectedCity.cityType}
                        size={18}
                        style={{ color: CITY_TYPE_META[selectedCity.cityType].accentColor }}
                      />
                    </span>
                    {selectedCity.name}
                  </h3>
                </div>

                {/* Contextual city political action selector: Coup (enemy), Claim (unowned), Dissolve (leader) */}
                <div className="text-right space-y-1.5">
                  <label htmlFor="select-city-controller" className="text-[9px] font-mono text-slate-500 block">
                    势力政略
                  </label>
                  <div className="flex flex-wrap justify-end gap-1">
                    {cityActionState.canCoup && (
                      <button
                        id="btn-city-coup"
                        type="button"
                        onClick={() => handleCoupCity(selectedCity.id)}
                        className="px-2 py-0.5 text-[10px] font-mono font-bold rounded border border-rose-500/40 bg-rose-950/70 text-rose-200 hover:bg-rose-900/80 transition-colors cursor-pointer"
                        title={`发动政变夺取 ${selectedCity.name} 归入 ${bannerFaction.name}`}
                      >
                        政变
                      </button>
                    )}
                    {cityActionState.canClaim && (() => {
                      const canExecuteClaim =
                        cityActionState.isNeighborOfOwnFaction && cityActionState.hasFactionHead;
                      const claimTitle = !cityActionState.isNeighborOfOwnFaction && !cityActionState.hasFactionHead
                        ? `${selectedCity.name} 并非 ${bannerFaction.name} 邻近城池，且尚未任命本势力太守，暂不可占领`
                        : !cityActionState.isNeighborOfOwnFaction
                          ? `${selectedCity.name} 并非 ${bannerFaction.name} 邻近城池，暂不可占领`
                          : !cityActionState.hasFactionHead
                            ? `${selectedCity.name} 需至少一名 ${bannerFaction.name} 将领出任太守，方可宣称占领`
                            : `宣称占领无主之城 ${selectedCity.name} 归入 ${bannerFaction.name}`;
                      return (
                        <button
                          id="btn-city-claim"
                          type="button"
                          disabled={!canExecuteClaim}
                          onClick={() => handleClaimCity(selectedCity.id)}
                          className={`px-2 py-0.5 text-[10px] font-mono font-bold rounded border transition-colors ${
                            canExecuteClaim
                              ? 'border-emerald-500/40 bg-emerald-950/70 text-emerald-200 hover:bg-emerald-900/80 cursor-pointer'
                              : 'border-slate-700/60 bg-slate-900/60 text-slate-500 opacity-45 grayscale cursor-not-allowed'
                          }`}
                          title={claimTitle}
                        >
                          占领
                        </button>
                      );
                    })()}
                    {cityActionState.canDissolve && (
                      <button
                        id="btn-city-dissolve-faction"
                        type="button"
                        onClick={handleDissolveOwnFaction}
                        className="px-2 py-0.5 text-[10px] font-mono font-bold rounded border border-amber-500/40 bg-amber-950/70 text-amber-200 hover:bg-amber-900/80 transition-colors cursor-pointer"
                        title={`作为君主解散 ${activePlayerFaction.name}，释放旗下全部城池为无主`}
                      >
                        解散势力
                      </button>
                    )}
                    {cityActionState.isOwnCity && !cityActionState.isLeader && (
                      <span
                        id="city-controller-nonleader-note"
                        className="text-[9px] font-mono text-slate-500"
                      >
                        仅君主可解散势力
                      </span>
                    )}
                  </div>
                </div>
              </div>
              {politicsNotice && (
                <div
                  id="city-politics-notice"
                  className={`flex items-center justify-between gap-2 text-[10.5px] font-sans px-2.5 py-1.5 rounded-lg border ${
                    politicsNotice.kind === 'claim'
                      ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-200'
                      : politicsNotice.kind === 'coup'
                        ? 'bg-rose-950/40 border-rose-500/30 text-rose-200'
                        : 'bg-amber-950/40 border-amber-500/30 text-amber-200'
                  }`}
                >
                  <span>{politicsNotice.text}</span>
                  <button
                    type="button"
                    onClick={() => setPoliticsNotice(null)}
                    className="text-[10px] opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                    aria-label="关闭提示"
                  >
                    ✕
                  </button>
                </div>
              )}

              {/* Selected city demographic & stockpile summary */}
              {cityStats[selectedCity.id] && (
                <div
                  id="selected-city-stats"
                  className="grid grid-cols-4 gap-2 bg-slate-900/60 border border-slate-900 rounded-xl p-2.5 text-center tabular-nums"
                >
                  <div>
                    <span className="text-[10px] font-mono text-slate-400 block">户籍人口</span>
                    <strong className="text-xs font-mono text-sky-300">
                      {cityStats[selectedCity.id].population.toLocaleString()}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] font-mono text-slate-400 block">仓粮</span>
                    <strong className="text-xs font-mono text-emerald-300">
                      {cityStats[selectedCity.id].grain.toLocaleString()}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] font-mono text-slate-400 block">繁荣</span>
                    <strong className="text-xs font-mono text-amber-300">
                      {cityStats[selectedCity.id].prosperity}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[10px] font-mono text-slate-400 block">城防</span>
                    <strong className="text-xs font-mono text-slate-200">
                      {cityStats[selectedCity.id].defense}
                    </strong>
                  </div>
                </div>
              )}

              {cityActionState.activePlayerFactionId !== 'ronin' && (
                <div
                  id="city-governance-card"
                  className="bg-slate-900/45 border border-slate-900 rounded-xl px-3.5 py-2.5 space-y-2 text-xs"
                >
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400 font-mono inline-flex items-center gap-1">
                      <Flag size={11} className="text-amber-500" />
                      执政
                    </span>
                    <span className="font-serif font-bold" style={{ color: selectedCityController.color }}>
                      {selectedCityController.name} · {selectedCityController.ruler}
                    </span>
                  </div>
                  {(cityActionState.isUnowned || cityActionState.isOwnCity) && claimFactionId !== 'ronin' ? (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
                      <label htmlFor="select-city-head" className="text-slate-400 font-mono shrink-0">
                        太守
                      </label>
                      <div className="flex items-center gap-1.5 min-w-0 flex-1 justify-end">
                        <select
                          id="select-city-head"
                          value={
                            selectedCityHeadOfficer && selectedCityHeadOfficer.factionId === claimFactionId
                              ? selectedCityHeadOfficer.id
                              : ''
                          }
                          onChange={e => handleAssignCityHead(selectedCity.id, e.target.value)}
                          className="max-w-[190px] w-full bg-slate-950/90 border border-slate-700/80 rounded-md px-2 py-1 text-[11px] font-sans text-slate-200 focus:outline-none focus:border-amber-500/60"
                          title={
                            cityActionState.isUnowned
                              ? `任命一名 ${bannerFaction.name} 将领出任太守后方可占领`
                              : `指定 ${bannerFaction.name} 将领担任城池太守`
                          }
                        >
                          <option value="">
                            {selectedCityHeadOfficer && selectedCityHeadOfficer.factionId !== claimFactionId
                              ? `${selectedCityHeadOfficer.name}（非本势力，请改任）`
                              : claimFactionOfficers.length === 0
                                ? '暂无空闲太守'
                                : cityActionState.isUnowned
                                  ? '未任命（占领需太守）'
                                  : '未任命（将脱离本势力）'}
                          </option>
                          {claimFactionOfficers.map(o => (
                            <option key={o.id} value={o.id}>
                              {o.name} (统{o.stats.leadership} 政{o.stats.politics})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ) : (
                    <div className="flex justify-between items-center pt-2 border-t border-slate-800/70">
                      <span className="text-slate-400 font-mono">太守</span>
                      <span
                        id="city-head-display"
                        className="font-serif font-semibold"
                        style={{ color: selectedCityHeadOfficer ? selectedCityController.color : undefined }}
                      >
                        {selectedCityHeadOfficer ? selectedCityHeadOfficer.name : '暂无'}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Stationed officers listing */}
              <div className="space-y-2">
                <span className="text-[10px] font-mono text-slate-400 tracking-wider flex items-center gap-1.5">
                  <Users size={12} />
                  驻将 ({stationedOfficers.length})
                </span>

                {stationedOfficers.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2 max-h-[140px] overflow-y-auto pr-1">
                    {stationedOfficers.map(o => (
                      <button
                        id={`btn-map-officer-${o.id}`}
                        key={o.id}
                        onClick={() => onSelectOfficer?.(o)}
                        className="group flex items-center gap-2 bg-slate-900/60 hover:bg-slate-900/90 hover:border-slate-800 p-2 rounded-xl text-left border border-slate-950 transition-all cursor-pointer"
                      >
                        <div className="w-6 h-6 rounded-full bg-slate-950 flex items-center justify-center font-serif text-[11px] text-amber-500 font-black border border-slate-800">
                          {o.name.slice(0, 1)}
                        </div>
                        <div className="overflow-hidden">
                          <p className="text-[11.5px] font-serif text-slate-200 truncate group-hover:text-amber-400 transition-colors">{o.name}</p>
                          <p className="text-[9px] font-mono text-slate-500">武 {o.stats.force}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="text-center py-3 text-[10.5px] text-slate-500 bg-slate-900/10 border border-dashed border-slate-900 rounded-xl">
                    暂无驻将
                  </div>
                )}
              </div>

              {/* Map tab quick setting button */}
              <div className="pt-2 border-t border-slate-900 flex gap-2">
                <button
                  id="btn-set-exp-origin"
                  type="button"
                  onClick={() => setExpeditionOriginId(selectedCity.id)}
                  className="flex-1 text-[10px] font-mono py-1.5 bg-emerald-950 hover:bg-emerald-900 text-emerald-400 border border-emerald-800 rounded font-bold transition duration-200"
                >
                  📍 设为发兵源
                </button>
                <button
                  id="btn-set-exp-target"
                  type="button"
                  onClick={() => setExpeditionTargetId(selectedCity.id)}
                  className="flex-1 text-[10px] font-mono py-1.5 bg-rose-950 hover:bg-rose-900 text-rose-450 border border-rose-900 rounded font-bold transition duration-200"
                >
                  🎯 设为攻伐地
                </button>
              </div>

            </div>
          </div>
        </div>
      </div>
      ) : mapTab === 'city-view' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Center Column: Interactive City Blueprint Map (Span 5) */}
          <div className="lg:col-span-5 bg-slate-950 border border-slate-900 p-5 rounded-2xl flex flex-col justify-between min-h-[500px] relative overflow-hidden">
            
            <div>
              <div className="flex justify-between items-center border-b border-slate-900 pb-3 mb-4">
                <div className="space-y-0.5">
                  <span className="text-[11.5px] font-mono font-bold uppercase tracking-widest text-slate-300 flex items-center gap-1.5">
                    🏯 {selectedCity.name}・内城军事布防舆图
                  </span>
                  <p className="text-[10px] text-slate-500 font-sans">
                    点击下方城防重地绘块，即可直连右侧行营发布政令和军务调遣。
                  </p>
                </div>
                <span className="text-[10px] font-serif px-2.5 py-0.5 bg-slate-900 border border-slate-800 text-amber-500 rounded font-black font-mono">
                  内苑规制
                </span>
              </div>

              {/* Quick tab triggers (maintained for accessibility & automated tests) */}
              <div className="grid grid-cols-5 gap-1.5 mb-4">
                {[
                  { id: 'palace', name: '官府', icon: Flag },
                  { id: 'market', name: '坊市', icon: Coins },
                  { id: 'tavern', name: '酒馆', icon: Dices },
                  { id: 'barracks', name: '军营', icon: Users },
                  { id: 'gate', name: '城防', icon: Shield }
                ].map(item => {
                  const isCur = selectedFacility === item.id;
                  const IconComp = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      id={`btn-facility-tab-${item.id}`}
                      onClick={() => setSelectedFacility(item.id as any)}
                      className={`flex flex-col items-center justify-center py-1.5 rounded-lg border transition-all cursor-pointer ${
                        isCur
                          ? 'bg-emerald-950 text-emerald-400 border-emerald-800 shadow-md font-bold'
                          : 'bg-slate-900/40 text-slate-400 border-slate-800 hover:text-slate-200 hover:bg-slate-900'
                      }`}
                    >
                      <IconComp size={13} />
                      <span className="text-[9.5px] font-serif mt-0.5">{item.name}</span>
                    </button>
                  );
                })}
              </div>

              {/* Visual Interactive SVG City Layout Blueprint Map */}
              <div className="relative border border-slate-900 bg-slate-950/85 rounded-xl overflow-hidden mb-4 shadow-inner">
                <svg viewBox="0 0 500 380" className="w-full h-[340px] select-none block">
                  {/* Grid Lines to simulate engineering plans */}
                  <defs>
                    <pattern id="city-blueprint-grid" width="25" height="25" patternUnits="userSpaceOnUse">
                      <rect width="25" height="25" fill="none" stroke="#1e293b" strokeWidth="0.5" opacity="0.45" />
                    </pattern>
                  </defs>
                  <rect width="100%" height="100%" fill="url(#city-blueprint-grid)" />

                  <circle cx="250" cy="180" r="170" fill="none" stroke="#1e293b" strokeWidth="1" strokeDasharray="3 5" className="opacity-45" />
                  <circle cx="250" cy="180" r="100" fill="none" stroke="#1e293b" strokeWidth="0.8" strokeDasharray="4 6" className="opacity-55" />

                  {/* Outer crenellated perimeter fortress walls layout */}
                  <rect x="50" y="45" width="400" height="270" rx="20" ry="20" fill="none" stroke="#334155" strokeWidth="2" strokeDasharray="8 6" className="opacity-60" />
                  <circle cx="50" cy="45" r="9" fill="#0f172a" stroke="#475569" strokeWidth="1.2" />
                  <circle cx="450" cy="45" r="9" fill="#0f172a" stroke="#475569" strokeWidth="1.2" />
                  <circle cx="50" cy="315" r="9" fill="#0f172a" stroke="#475569" strokeWidth="1.2" />
                  <circle cx="450" cy="315" r="9" fill="#0f172a" stroke="#475569" strokeWidth="1.2" />

                  {/* Connected road tracks */}
                  <path d="M 130 110 L 250 170" fill="none" stroke="#334155" strokeWidth="1.5" strokeDasharray="4 4" className="opacity-45" />
                  <path d="M 130 260 L 250 170" fill="none" stroke="#334155" strokeWidth="1.5" strokeDasharray="4 4" className="opacity-45" />
                  <path d="M 370 260 L 250 170" fill="none" stroke="#334155" strokeWidth="1.5" strokeDasharray="4 4" className="opacity-45" />
                  <path d="M 250 315 L 250 170" fill="none" stroke="#334155" strokeWidth="1.5" strokeDasharray="4 4" className="opacity-45" />

                  {/* Ambient Weather Particles inside City Map SVG overlay */}
                  {weatherId === 'rainy' && (
                    <g className="opacity-50">
                      <line x1="50" y1="20" x2="40" y2="50" stroke="#7dd3fc" strokeWidth="1" className="animate-pulse" />
                      <line x1="160" y1="40" x2="150" y2="70" stroke="#7dd3fc" strokeWidth="1" className="animate-pulse" />
                      <line x1="320" y1="10" x2="310" y2="40" stroke="#7dd3fc" strokeWidth="1" className="animate-pulse" />
                      <line x1="420" y1="70" x2="410" y2="100" stroke="#7dd3fc" strokeWidth="1" className="animate-pulse" />
                      <line x1="80" y1="150" x2="70" y2="180" stroke="#7dd3fc" strokeWidth="1" className="animate-pulse" />
                      <line x1="280" y1="160" x2="270" y2="190" stroke="#7dd3fc" strokeWidth="1" className="animate-pulse" />
                      <line x1="390" y1="180" x2="380" y2="210" stroke="#7dd3fc" strokeWidth="1" className="animate-pulse" />
                    </g>
                  )}
                  {weatherId === 'heavy_rain' && (
                    <g className="opacity-75">
                      <line x1="40" y1="10" x2="25" y2="55" stroke="#38bdf8" strokeWidth="1.8" className="animate-pulse" />
                      <line x1="110" y1="30" x2="95" y2="75" stroke="#e0f2fe" strokeWidth="2.2" className="animate-pulse" />
                      <line x1="200" y1="15" x2="185" y2="60" stroke="#38bdf8" strokeWidth="1.8" className="animate-pulse" />
                      <line x1="290" y1="40" x2="275" y2="85" stroke="#e0f2fe" strokeWidth="2" className="animate-pulse" />
                      <line x1="380" y1="20" x2="365" y2="65" stroke="#38bdf8" strokeWidth="2" className="animate-pulse" />
                      <line x1="440" y1="50" x2="425" y2="95" stroke="#e0f2fe" strokeWidth="1.8" className="animate-pulse" />
                      <line x1="70" y1="130" x2="55" y2="175" stroke="#38bdf8" strokeWidth="2" className="animate-pulse" />
                      <line x1="150" y1="170" x2="135" y2="215" stroke="#e0f2fe" strokeWidth="1.8" className="animate-pulse" />
                      <line x1="240" y1="140" x2="225" y2="185" stroke="#38bdf8" strokeWidth="2.2" className="animate-pulse" />
                      <line x1="330" y1="190" x2="315" y2="235" stroke="#38bdf8" strokeWidth="1.8" className="animate-pulse" />
                      <line x1="410" y1="160" x2="395" y2="205" stroke="#e0f2fe" strokeWidth="2" className="animate-pulse" />
                    </g>
                  )}
                  {weatherId === 'windy' && (
                    <g className="opacity-40">
                      <path d="M 20 60 Q 60 50 100 60" fill="none" stroke="#2dd4bf" strokeWidth="1" className="animate-pulse" />
                      <path d="M 380 80 Q 420 70 460 80" fill="none" stroke="#2dd4bf" strokeWidth="1" className="animate-pulse" />
                      <path d="M 150 290 Q 200 280 250 290" fill="none" stroke="#2dd4bf" strokeWidth="1" className="animate-pulse" />
                    </g>
                  )}
                  {weatherId === 'foggy' && (
                    <g className="opacity-30">
                      <ellipse cx="250" cy="180" rx="140" ry="80" fill="none" stroke="#94a3b8" strokeWidth="12" strokeDasharray="30 15" className="animate-pulse" />
                      <ellipse cx="120" cy="110" rx="60" ry="30" fill="none" stroke="#94a3b8" strokeWidth="6" strokeDasharray="10 20" />
                      <ellipse cx="380" cy="250" rx="70" ry="35" fill="none" stroke="#94a3b8" strokeWidth="8" strokeDasharray="20 10" />
                    </g>
                  )}
                  {weatherId === 'dense_fog' && (
                    <g className="opacity-55">
                      <ellipse cx="250" cy="180" rx="180" ry="110" fill="#6366f1" fillOpacity="0.12" stroke="#818cf8" strokeWidth="18" strokeDasharray="25 15" className="animate-pulse" />
                      <ellipse cx="130" cy="120" rx="90" ry="50" fill="#6366f1" fillOpacity="0.1" stroke="#a5b4fc" strokeWidth="12" strokeDasharray="15 20" />
                      <ellipse cx="370" cy="230" rx="100" ry="60" fill="#6366f1" fillOpacity="0.1" stroke="#818cf8" strokeWidth="14" strokeDasharray="20 15" />
                    </g>
                  )}
                  {weatherId === 'snow' && (
                    <g className="opacity-60">
                      <circle cx="80" cy="50" r="3" fill="#e0f2fe" className="animate-pulse" />
                      <circle cx="170" cy="80" r="2.5" fill="#ffffff" className="animate-pulse" />
                      <circle cx="280" cy="40" r="3.2" fill="#e0f2fe" className="animate-pulse" />
                      <circle cx="390" cy="70" r="2.2" fill="#ffffff" className="animate-pulse" />
                      <circle cx="120" cy="200" r="3" fill="#ffffff" className="animate-pulse" />
                      <circle cx="230" cy="250" r="2.5" fill="#e0f2fe" className="animate-pulse" />
                      <circle cx="340" cy="220" r="3.5" fill="#ffffff" className="animate-pulse" />
                      <circle cx="430" cy="270" r="2" fill="#e0f2fe" className="animate-pulse" />
                    </g>
                  )}

                  {/* ==================== DISTRICTS SECTORS ==================== */}

                  {/* 1. PALACE / 官府 (250, 170) */}
                  <g 
                    onClick={() => setSelectedFacility('palace')}
                    onMouseEnter={() => setHoveredFacility('palace')}
                    onMouseLeave={() => setHoveredFacility(null)}
                    className="cursor-pointer group"
                  >
                    {/* Ring highlight if selected */}
                    {selectedFacility === 'palace' && (
                      <g>
                        <circle cx="250" cy="165" r="46" fill="none" stroke="#f59e0b" strokeWidth="2" strokeDasharray="6 3" className="animate-spin" style={{ transformOrigin: '250px 165px', animationDuration: '10s' }} />
                        <circle cx="250" cy="165" r="46" fill="none" stroke="#f59e0b" strokeWidth="1" className="animate-ping opacity-15" style={{ transformOrigin: '250px 165px' }} />
                      </g>
                    )}
                    {/* Building body background */}
                    <circle cx="250" cy="165" r="32" className={`transition-all duration-300 ${selectedFacility === 'palace' ? 'fill-slate-900 stroke-amber-500/80 stroke-2' : 'fill-slate-950 stroke-slate-800 hover:fill-slate-900 group-hover:stroke-slate-600'}`} />
                    
                    {/* Pagoda-styled roof */}
                    <polygon points="230,165 270,165 264,152 236,152" fill={selectedCityController.color || '#ef4444'} className="opacity-90" />
                    <polygon points="236,152 264,152 258,142 242,142" fill="#1e293b" stroke={selectedCityController.color || '#ef4444'} strokeWidth="1" />
                    
                    {/* Banner flagpole flying ruling banner */}
                    <line x1="250" y1="142" x2="250" y2="124" stroke="#94a3b8" strokeWidth="2" />
                    <polygon points="250,124 274,131 250,138" fill={selectedCityController.color || '#ef4444'} />
                    <text x="254" y="132" fill="#ffffff" fontSize="7" fontWeight="black" fontFamily="serif">{selectedCityController.name.slice(0, 1)}</text>

                    {/* Captions */}
                    <text x="250" y="185" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="bold" fontFamily="serif" className="group-hover:fill-amber-400 transition-colors">中军郡衙</text>
                    <text x="250" y="210" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontFamily="monospace" className="opacity-80">政务中枢</text>
                  </g>

                  {/* 2. BARRACKS / 军营 (130, 110) */}
                  <g 
                    onClick={() => setSelectedFacility('barracks')}
                    onMouseEnter={() => setHoveredFacility('barracks')}
                    onMouseLeave={() => setHoveredFacility(null)}
                    className="cursor-pointer group"
                  >
                    {/* Ring highlight if selected */}
                    {selectedFacility === 'barracks' && (
                      <g>
                        <circle cx="130" cy="110" r="42" fill="none" stroke="#f59e0b" strokeWidth="2" strokeDasharray="5 3" className="animate-spin" style={{ transformOrigin: '130px 110px', animationDuration: '8s' }} />
                        <circle cx="130" cy="110" r="42" fill="none" stroke="#f59e0b" strokeWidth="1" className="animate-ping opacity-15" style={{ transformOrigin: '130px 110px' }} />
                      </g>
                    )}
                    {/* Background */}
                    <circle cx="130" cy="110" r="30" className={`transition-all duration-300 ${selectedFacility === 'barracks' ? 'fill-slate-900 stroke-amber-500/80 stroke-2' : 'fill-slate-950 stroke-slate-800 hover:fill-slate-900 group-hover:stroke-slate-600'}`} />
                    
                    {/* Camp Tents layout */}
                    <polygon points="110,114 130,114 120,94" fill="#334155" stroke="#64748b" strokeWidth="1" />
                    <polygon points="124,116 144,116 134,98" fill="#1e293b" stroke="#475569" strokeWidth="1" />
                    <line x1="120" y1="94" x2="134" y2="98" stroke="#ef4444" strokeWidth="1.2" className="opacity-75" />

                    {/* Captions */}
                    <text x="130" y="129" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="bold" fontFamily="serif" className="group-hover:fill-amber-400 transition-colors">辕门军营</text>
                    <text x="130" y="152" textAnchor="middle" fill="#64748b" fontSize="8" fontFamily="sans-serif" className="font-bold">
                      Garrison: {stationedOfficers.length} 将
                    </text>
                  </g>

                  {/* 3. MARKET / 坊市 (130, 260) */}
                  <g 
                    onClick={() => setSelectedFacility('market')}
                    onMouseEnter={() => setHoveredFacility('market')}
                    onMouseLeave={() => setHoveredFacility(null)}
                    className="cursor-pointer group"
                  >
                    {/* Ring highlight if selected */}
                    {selectedFacility === 'market' && (
                      <g>
                        <circle cx="130" cy="260" r="42" fill="none" stroke="#f59e0b" strokeWidth="2" strokeDasharray="5 3" className="animate-spin" style={{ transformOrigin: '130px 260px', animationDuration: '8s' }} />
                        <circle cx="130" cy="260" r="42" fill="none" stroke="#f59e0b" strokeWidth="1" className="animate-ping opacity-15" style={{ transformOrigin: '130px 260px' }} />
                      </g>
                    )}
                    {/* Background */}
                    <circle cx="130" cy="260" r="30" className={`transition-all duration-300 ${selectedFacility === 'market' ? 'fill-slate-900 stroke-amber-500/80 stroke-2' : 'fill-slate-950 stroke-slate-800 hover:fill-slate-900 group-hover:stroke-slate-600'}`} />
                    
                    {/* Market stalls representation */}
                    <rect x="114" y="248" width="32" height="10" fill="#0284c7" stroke="#38bdf8" strokeWidth="1" rx="1" />
                    <rect x="112" y="258" width="16" height="8" fill="#d97706" rx="0.5" />
                    <rect x="132" y="258" width="16" height="8" fill="#15803d" rx="0.5" />
                    <circle cx="130" cy="245" r="3" fill="#eab308" className="animate-pulse" />

                    {/* Captions */}
                    <text x="130" y="279" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="bold" fontFamily="serif" className="group-hover:fill-amber-400 transition-colors">九市商坊</text>
                    <text x="130" y="302" textAnchor="middle" fill="#0284c7" fontSize="8" fontFamily="sans-serif" className="font-bold">
                      繁荣: {(cityStats[selectedCity.id] || { prosperity: 75 }).prosperity}%
                    </text>
                  </g>

                  {/* 4. TAVERN / 酒馆 (370, 260) */}
                  <g 
                    onClick={() => setSelectedFacility('tavern')}
                    onMouseEnter={() => setHoveredFacility('tavern')}
                    onMouseLeave={() => setHoveredFacility(null)}
                    className="cursor-pointer group"
                  >
                    {/* Ring highlight if selected */}
                    {selectedFacility === 'tavern' && (
                      <g>
                        <circle cx="370" cy="260" r="42" fill="none" stroke="#f59e0b" strokeWidth="2" strokeDasharray="5 3" className="animate-spin" style={{ transformOrigin: '370px 260px', animationDuration: '8s' }} />
                        <circle cx="370" cy="260" r="42" fill="none" stroke="#f59e0b" strokeWidth="1" className="animate-ping opacity-15" style={{ transformOrigin: '370px 260px' }} />
                      </g>
                    )}
                    {/* Background */}
                    <circle cx="370" cy="260" r="30" className={`transition-all duration-300 ${selectedFacility === 'tavern' ? 'fill-slate-900 stroke-amber-500/80 stroke-2' : 'fill-slate-950 stroke-slate-800 hover:fill-slate-900 group-hover:stroke-slate-600'}`} />
                    
                    {/* Inn pavilion roof */}
                    <polygon points="350,252 390,252 382,240 358,240" fill="#ea580c" />
                    {/* Wine flag */}
                    <rect x="345" y="254" width="11" height="14" fill="#fbbf24" stroke="#d97706" strokeWidth="0.8" />
                    <text x="350.5" y="264" fill="#000000" fontSize="8" fontWeight="black" fontFamily="serif">酒</text>

                    {/* Captions */}
                    <text x="370" y="279" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="bold" fontFamily="serif" className="group-hover:fill-amber-400 transition-colors">豪杰酒客</text>
                    <text x="370" y="302" textAnchor="middle" fill="#d97706" fontSize="8" fontFamily="sans-serif" className="font-bold">
                      客满寻访
                    </text>
                  </g>

                  {/* 5. GATES / 城防 (250, 315) */}
                  <g 
                    onClick={() => setSelectedFacility('gate')}
                    onMouseEnter={() => setHoveredFacility('gate')}
                    onMouseLeave={() => setHoveredFacility(null)}
                    className="cursor-pointer group"
                  >
                    {/* Ring highlight if selected */}
                    {selectedFacility === 'gate' && (
                      <g>
                        <circle cx="250" cy="315" r="40" fill="none" stroke="#f59e0b" strokeWidth="2" strokeDasharray="5 3" className="animate-spin" style={{ transformOrigin: '250px 315px', animationDuration: '8s' }} />
                        <circle cx="250" cy="315" r="40" fill="none" stroke="#f59e0b" strokeWidth="1" className="animate-ping opacity-15" style={{ transformOrigin: '250px 315px' }} />
                      </g>
                    )}
                    {/* Background */}
                    <circle cx="250" cy="315" r="28" className={`transition-all duration-300 ${selectedFacility === 'gate' ? 'fill-slate-900 stroke-amber-500/80 stroke-2' : 'fill-slate-950 stroke-slate-800 hover:fill-slate-900 group-hover:stroke-slate-600'}`} />
                    
                    {/* Fortress brick arch gate */}
                    <rect x="236" y="306" width="28" height="18" fill="#1e293b" stroke="#475569" strokeWidth="1" rx="1" />
                    <path d="M 244 324 L 244 316 Q 250 312 256 316 L 256 324" fill="#0f172a" stroke="#475569" strokeWidth="1px" />

                    {/* Captions */}
                    <text x="250" y="333" textAnchor="middle" fill="#ffffff" fontSize="10.5" fontWeight="bold" fontFamily="serif" className="group-hover:fill-amber-400 transition-colors">城防要隘</text>
                    <text x="250" y="352" textAnchor="middle" fill="#10b981" fontSize="8" fontFamily="sans-serif" className="font-bold">
                      垒防: {(cityStats[selectedCity.id] || { defense: 75 }).defense}/100
                    </text>
                  </g>
                </svg>

                {/* Ambient dynamic compass / weather widget floated in blueprint */}
                <div className="absolute top-2.5 right-2.5 bg-slate-950/80 backdrop-blur border border-slate-900 rounded-lg p-1.5 flex gap-1.5 items-center z-10 select-none shadow">
                  <span className="text-[10px] font-mono text-amber-300">{activeSeason.icon} {activeSeason.name}</span>
                  <span className="text-xs">{WEATHERS.find(w => w.id === weatherId)?.icon}</span>
                  <span className="text-[10px] font-serif font-black text-slate-300 pr-1">{WEATHERS.find(w => w.id === weatherId)?.nameCn}气象</span>
                </div>
              </div>

              {/* Dynamic HUD Banner showing details of highlighted / active building */}
              <div className="bg-slate-900/50 p-3.5 rounded-xl border border-slate-900 flex justify-between items-center text-xs">
                <div className="flex items-center gap-2.5 overflow-hidden">
                  <div className="w-8 h-8 rounded-lg bg-slate-950 flex items-center justify-center border border-slate-800 shadow-inner text-base shrink-0 select-none">
                    {hoveredFacility === 'palace' || (hoveredFacility === null && selectedFacility === 'palace') ? '🏯' :
                     hoveredFacility === 'market' || (hoveredFacility === null && selectedFacility === 'market') ? '🪙' :
                     hoveredFacility === 'tavern' || (hoveredFacility === null && selectedFacility === 'tavern') ? '🍺' :
                     hoveredFacility === 'barracks' || (hoveredFacility === null && selectedFacility === 'barracks') ? '⚔️' : '🛡️'}
                  </div>
                  <div className="space-y-0.5 truncate">
                    <h5 className="font-serif font-bold text-slate-100 flex items-center gap-1.5 truncate">
                      {hoveredFacility === 'palace' || (hoveredFacility === null && selectedFacility === 'palace') ? '【行政区・中军郡衙】' :
                       hoveredFacility === 'market' || (hoveredFacility === null && selectedFacility === 'market') ? '【百业区・通商坊市】' :
                       hoveredFacility === 'tavern' || (hoveredFacility === null && selectedFacility === 'tavern') ? '【民务区・豪客酒肆】' :
                       hoveredFacility === 'barracks' || (hoveredFacility === null && selectedFacility === 'barracks') ? '【统军区・辕门军营】' : '【天堑区・瓮城防隘】'}
                      {hoveredFacility && <span className="text-[8.5px] text-amber-500 font-mono animate-pulse uppercase pr-1">[移步探规]</span>}
                    </h5>
                    <p className="text-[10px] text-slate-400 font-sans leading-relaxed truncate">
                      {hoveredFacility === 'palace' || (hoveredFacility === null && selectedFacility === 'palace') ? '郡内政治决策中心。处理政务，朝觐主君，签发大阅军令或赈济万民。' :
                       hoveredFacility === 'market' || (hoveredFacility === null && selectedFacility === 'market') ? '经济贸易往来的胡商六坊大街。可招商引资商业，囤米屯粮，或淘购传世重宝。' :
                       hoveredFacility === 'tavern' || (hoveredFacility === null && selectedFacility === 'tavern') ? '酒逢知己，结交在野将领，打探四海群雄军势秘闻，斗酒博戏骰点对局。' :
                       hoveredFacility === 'barracks' || (hoveredFacility === null && selectedFacility === 'barracks') ? '统帅大军大训演兵！增强守御机动，或者花重金募呼各大史实势力王牌精锐王牌兵种。' : '坚护城楼，燃点烽火增加御敌能力；校场高挂帅旗直接派遣起兵，远征进围天盘要塞！'}
                    </p>
                  </div>
                </div>
                <span className="text-[9.5px] font-mono text-slate-400 border border-slate-800 px-2 py-0.5 rounded-md bg-slate-950 shadow-inner select-none uppercase shrink-0">
                  {hoveredFacility || selectedFacility}
                </span>
              </div>

            </div>

            {/* Exit to Sandtable button */}
            <div className="pt-4 border-t border-slate-900 mt-4 flex gap-2">
              <button
                id="btn-interior-return"
                type="button"
                onClick={() => setMapTab('svg-map')}
                className="flex-1 text-xs font-mono font-bold py-2.5 bg-slate-900 hover:bg-slate-800 hover:text-slate-200 text-slate-300 border border-slate-800 rounded-xl transition duration-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Compass size={12} /> ← 返回沙盘
              </button>
            </div>

          </div>

          {/* Right Column: Combined Administrative Dashboard & Local Chronicles (Span 4) */}
          <div className="lg:col-span-4 flex flex-col gap-6">
            
            {/* Active Selected Facility Operations Board */}
            <div className="bg-slate-950 border border-slate-900 p-5 rounded-2xl flex flex-col justify-between min-h-[360px] relative overflow-hidden">
              <div>
                <div className="flex justify-between items-center border-b border-slate-900 pb-2 mb-3">
                  <span className="text-[11px] font-mono font-black text-amber-500">
                    {selectedFacility === 'palace' ? '官府' : selectedFacility === 'market' ? '坊市' : selectedFacility === 'tavern' ? '酒馆' : selectedFacility === 'barracks' ? '军营' : '城防'}
                  </span>
                </div>

                <div className="space-y-4">
                  {/* Palace Panel */}
                  {selectedFacility === 'palace' && (
                    <div className="space-y-3">
                      <div className="bg-slate-900/50 border border-slate-900 p-3 rounded-xl flex items-center justify-between gap-2">
                        <h3 className="text-[13px] font-serif font-black text-slate-200">🏯 官府大堂</h3>
                        <Flag size={20} className="text-slate-700 shrink-0" />
                      </div>

                      <div className="space-y-2">
                        <button
                          id="btn-palace-mobilize"
                          type="button"
                          onClick={handleMobilization}
                          className="w-full text-[11px] font-serif font-bold text-slate-200 bg-slate-900 hover:bg-slate-850 border border-slate-800 py-2.5 px-3 rounded-lg flex items-center justify-between transition-all group active:scale-98 cursor-pointer text-left"
                        >
                          <span className="flex items-center gap-1.5">🏰 签发工商业调配令</span>
                          <span className="text-[9.5px] text-amber-500 font-mono group-hover:underline">消耗 150 金</span>
                        </button>

                        <button
                          id="btn-palace-relieve"
                          type="button"
                          onClick={handleRelievePoverty}
                          className="w-full text-[11px] font-serif font-bold text-slate-200 bg-slate-900 hover:bg-slate-850 border border-slate-800 py-2.5 px-3 rounded-lg flex items-center justify-between transition-all group active:scale-98 cursor-pointer text-left"
                        >
                          <span className="flex items-center gap-1.5">🌾 开仓大施平仓抗赈</span>
                          <span className="text-[9.5px] text-emerald-400 font-mono group-hover:underline">消耗 300 军粮</span>
                        </button>

                        <button
                          id="btn-palace-consult"
                          type="button"
                          onClick={handleConsultRuler}
                          className="w-full text-[11px] font-serif font-bold text-slate-200 bg-slate-900 hover:bg-slate-850 border border-slate-800 py-2.5 px-3 rounded-lg flex items-center justify-between transition-all group active:scale-98 cursor-pointer text-left"
                        >
                          <span className="flex items-center gap-1.5">👑 朝礼朝觐势力主君</span>
                          <span className="text-[9.5px] text-sky-400 font-mono">免金资</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Market Panel */}
                  {selectedFacility === 'market' && (
                    <div className="space-y-3">
                      <div className="bg-slate-900/50 border border-slate-900 p-3 rounded-xl flex items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <h3 className="text-[13px] font-serif font-black text-slate-200">🪙 九市六肆大街</h3>
                          <p className="text-[10px] text-slate-500 leading-normal">
                            投资振兴商业经济，或于胡商大阁海淘传世秘刃、烈马等奇物重保。
                          </p>
                        </div>
                        <Coins size={24} className="text-slate-800 shrink-0" />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          id="btn-market-invest"
                          type="button"
                          onClick={handleInvestCommerce}
                          className="bg-slate-900 hover:bg-slate-850 border border-slate-800 p-2 rounded-xl block text-center transition-all cursor-pointer active:scale-95"
                        >
                          <span className="text-[10.5px] font-serif font-bold text-slate-200 block">🚜 招商兴市兴水利</span>
                          <span className="text-[9px] font-mono text-amber-500 block mt-0.5">100 金 (繁荣+10%)</span>
                        </button>

                        <button
                          id="btn-market-provisions"
                          type="button"
                          onClick={handleBuyGrain}
                          className="bg-slate-900 hover:bg-slate-850 border border-slate-800 p-2 rounded-xl block text-center transition-all cursor-pointer active:scale-95"
                        >
                          <span className="text-[10.5px] font-serif font-bold text-slate-200 block">🌾 批购平准屯兵粮</span>
                          <span className="text-[9px] font-mono text-emerald-400 block mt-0.5">120 金 (粮+800石)</span>
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-[9.5px] font-mono text-slate-500 block">大朝胡客宝物货架</span>
                        <div className="max-h-[120px] overflow-y-auto space-y-1.5 pr-1 border border-slate-900/80 p-1.5 rounded-lg">
                          {MARKET_ITEMS.map((item, idx) => {
                            const possessed = playerInventory.includes(item.name);
                            return (
                              <div key={idx} className="bg-slate-900 border border-slate-850 p-1.5 rounded-lg flex items-center justify-between text-[11px] transition duration-300">
                                <div className="space-y-0.5">
                                  <h4 className="font-serif font-bold text-slate-300">{item.name.split(' (')[0]}</h4>
                                  <p className="text-[8.5px] text-slate-500">{item.desc} ({item.bonus})</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleBuyTreasure(item)}
                                  disabled={possessed}
                                  className={`px-2 py-0.5 rounded text-[8.5px] font-mono font-bold transition-all active:scale-95 ${
                                    possessed
                                      ? 'bg-slate-900 text-slate-600 border border-slate-850 cursor-not-allowed'
                                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer shadow'
                                  }`}
                                >
                                  {possessed ? '已藏' : `${item.cost}金`}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Tavern Panel */}
                  {selectedFacility === 'tavern' && (
                    <div className="space-y-3">
                      <div className="bg-slate-900/50 border border-slate-900 p-3 rounded-xl flex items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <h3 className="text-[13px] font-serif font-black text-slate-200">🍺 豪饮酒肆</h3>
                          <p className="text-[10px] text-slate-550 leading-normal">
                            烛下寻贤探在野之才，探听诸家军势力，斗骰搏乐筹码搏金。
                          </p>
                        </div>
                        <Dices size={24} className="text-slate-800 shrink-0" />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          id="btn-tavern-scout"
                          type="button"
                          onClick={handleScoutGenerals}
                          className="bg-slate-900 hover:bg-slate-850 border border-slate-800 p-2.5 rounded-xl block text-center transition-all cursor-pointer active:scale-95"
                        >
                          <span className="text-[10.5px] font-serif font-bold text-slate-200 block">👥 秉烛寻奇访名宿</span>
                          <span className="text-[8.5px] font-mono text-emerald-500 block mt-0.5">结识招揽在野之将</span>
                        </button>

                        <button
                          id="btn-tavern-rumor"
                          type="button"
                          onClick={handleListenRumors}
                          className="bg-slate-900 hover:bg-slate-850 border border-slate-800 p-2.5 rounded-xl block text-center transition-all cursor-pointer active:scale-95"
                        >
                          <span className="text-[10.5px] font-serif font-bold text-slate-200 block">🗺️ 探听四海战略书</span>
                          <span className="text-[8.5px] font-mono text-sky-400 block mt-0.5">查阅势力密卷斥信</span>
                        </button>
                      </div>

                      <div className="bg-slate-900 border border-slate-850 p-2.5 rounded-xl space-y-2">
                        <div className="flex justify-between items-center pb-1 border-b border-slate-850">
                          <span className="text-[9.5px] font-mono text-slate-400 flex items-center gap-1">
                            🎲 肆馆斗酒博弈堂
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRollDice(stationedOfficers[0]?.name || '老酒友')}
                            className="bg-purple-600 hover:bg-purple-500 text-slate-100 text-[9px] font-mono px-2 py-0.5 rounded cursor-pointer transition-colors active:scale-95"
                          >
                            挑战对赌
                          </button>
                        </div>

                        {diceGameResult ? (
                          <div className="space-y-0.5">
                            <p className="text-[10px] text-slate-350 whitespace-pre-line leading-relaxed">
                              {diceGameResult.message}
                            </p>
                            <div className="flex justify-between items-center text-[8.5px] font-mono text-slate-500 pt-1 border-t border-slate-850">
                              <span>玩家骰: <strong className="text-slate-300">{diceGameResult.playerRolls.join(', ')}</strong></span>
                              <span>将军骰: <strong className="text-slate-300">{diceGameResult.opponentRolls.join(', ')}</strong></span>
                            </div>
                          </div>
                        ) : (
                          <p className="text-[9.5px] text-slate-500 text-center py-1.5 italic">
                            本郡大将候陪。博局投掷胜局可进账 150 黄金筹码。
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Barracks Panel */}
                  {selectedFacility === 'barracks' && (
                    <div className="space-y-3">
                      <div className="bg-slate-900/50 border border-slate-900 p-3 rounded-xl flex items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <h3 className="text-[13px] font-serif font-black text-slate-200">⚔️ 辕门射训营</h3>
                          <p className="text-[10px] text-slate-550 leading-normal">
                            厉兵大操统兵防务，聘选各大名篇势力之王牌王队协守。
                          </p>
                        </div>
                        <Users size={24} className="text-slate-800 shrink-0" />
                      </div>

                      <button
                        id="btn-barracks-drill"
                        type="button"
                        onClick={handleTroopDrill}
                        className="w-full text-[11px] font-serif font-bold text-slate-200 bg-slate-900 hover:bg-slate-850 border border-slate-800 p-2.5 rounded-lg flex items-center justify-between transition-all group active:scale-98 cursor-pointer text-left"
                      >
                        <span className="flex items-center gap-1.5">⚔️ 亲登点将台大演兵 (Drill)</span>
                        <span className="text-[9.5px] text-amber-500 font-mono">免费 (防备+5%)</span>
                      </button>

                      <div className="space-y-1">
                        <span className="text-[9.5px] font-mono text-slate-500 block">大阅王牌精锐禁卫</span>
                        <div className="grid grid-cols-2 gap-1.5 max-h-[125px] overflow-y-auto pr-1">
                          {[
                            { name: '西凉白马义从', cost: 300, desc: '幽燕极速义从轻哨骑。' },
                            { name: '曹魏虎豹重骑', cost: 400, desc: '重恺精锐冲击铁骑。' },
                            { name: '白耳兵侍卫队', cost: 350, desc: '刘先主直辖结死雄兵。' },
                            { name: '江东解烦精兵', cost: 300, desc: '水陆突营翻江猛士。' }
                          ].map((reg, idx) => (
                            <div key={idx} className="bg-slate-900 border border-slate-850 p-2 rounded-lg flex flex-col justify-between text-left">
                              <div>
                                <h4 className="text-[10.5px] font-serif font-black text-slate-200 truncate">{reg.name}</h4>
                                <p className="text-[8.5px] text-slate-500 font-sans mt-0.5 leading-tight">{reg.desc}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRecruitSpecialRegiment(reg.name, reg.cost)}
                                className="w-full mt-1.5 bg-emerald-950 hover:bg-emerald-900 text-emerald-400 text-[9px] font-mono font-bold py-0.5 rounded transition-colors cursor-pointer"
                              >
                                募: {reg.cost}金
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Gate Panel */}
                  {selectedFacility === 'gate' && (
                    <div className="space-y-3">
                      <div className="bg-slate-900/50 border border-slate-900 p-3 rounded-xl flex items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <h3 className="text-[13px] font-serif font-black text-slate-200">🛡️ 边塞关隘瓮城</h3>
                          <p className="text-[10px] text-slate-550 leading-normal">
                            燃点烽火强化防塞，签令调兵，长驱直入攻打江山敌郡。
                          </p>
                        </div>
                        <Shield size={24} className="text-slate-800 shrink-0" />
                      </div>

                      <div className="space-y-1.5">
                        <button
                          id="btn-gate-toggle"
                          type="button"
                          onClick={handleToggleBeacon}
                          className="w-full text-[11px] font-serif font-bold text-slate-200 bg-slate-900 hover:bg-slate-850 border border-slate-800 py-2.5 px-3 rounded-lg flex items-center justify-between transition-all group active:scale-98 cursor-pointer text-left"
                        >
                          <span className="flex items-center gap-1.5">🚨 燃点长天戍边烽火哨警</span>
                          <span className="text-[9.5px] text-sky-400 font-mono">免费 (防备+7)</span>
                        </button>

                        <button
                          id="btn-gate-expedition"
                          type="button"
                          onClick={handleEmbarkConquest}
                          className="w-full text-[11px] font-serif font-black text-slate-950 bg-amber-500 hover:bg-amber-400 py-2.5 px-3 rounded-lg flex items-center justify-between transition-all group active:scale-98 shadow-md cursor-pointer text-left"
                        >
                          <span className="flex items-center gap-1.5 font-bold">⚔️ 帅旗高悬・大发征师战略兵团</span>
                          <span className="text-[9px] text-slate-900 font-mono font-bold uppercase tracking-wider">远征调配</span>
                        </button>
                      </div>

                      <p className="text-[9.5px] text-slate-500 leading-normal border-l border-slate-800 pl-2">
                        军务提点: 点击 [大发兵团] 按钮后，系统会自动指定所处 <strong>{selectedCity.name}</strong> 辖郡为行营出征地 (ORIG)，并自降降返宏观沙盘以便瞄准敌城。
                      </p>
                    </div>
                  )}
                </div>

              </div>
            </div>
          </div>

          {/* Right Column: Garrison list and live local news log (Span 3) */}
          <div className="lg:col-span-3 space-y-6">
            
            {/* Local stationed general list */}
            <div className="bg-slate-950 p-5 rounded-2xl border border-slate-900 space-y-3">
              <span className="text-xs font-mono font-bold tracking-widest text-slate-400 uppercase block">
                🚩 本郡镇防在职群雄
              </span>
              
              <div className="bg-slate-900/40 p-3 rounded-xl border border-slate-800 flex justify-between items-center text-xs font-mono">
                <span className="text-slate-400">在驻武将员数:</span>
                <span className="text-slate-200 font-bold tabular-nums">{stationedOfficers.length} 员将领</span>
              </div>

              {stationedOfficers.length > 0 ? (
                <div className="space-y-2 max-h-[200px] overflow-y-auto pr-1">
                  {stationedOfficers.map(o => (
                    <button
                      key={o.id}
                      id={`btn-city-view-officer-spotlight-${o.id}`}
                      type="button"
                      onClick={() => onSelectOfficer?.(o)}
                      className="w-full bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 p-2.5 rounded-xl transition duration-150 text-left cursor-pointer flex justify-between items-center"
                    >
                      <div>
                        <span className="font-serif font-black text-amber-500 block text-[13px]">{o.name}</span>
                        <span className="text-[9px] font-mono text-slate-400 leading-none tabular-nums">五维总和: {o.stats.leadership + o.stats.force + o.stats.intelligence + o.stats.politics + o.stats.charisma}</span>
                      </div>
                      <span className="text-[10px] font-serif font-bold px-2 py-0.5 bg-slate-950 border border-slate-800 rounded" style={{ color: selectedCityController.color }}>
                        {selectedCityController.name}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400 leading-relaxed">当前暂无常驻将领，可前往“武将”招募英杰或“创建武将”新增幕僚。</p>
              )}
            </div>

            {/* Simulated Live City Activity Logs */}
            <div className="bg-slate-950 p-5 rounded-2xl border border-slate-900 space-y-3.5 flex flex-col justify-between min-h-[260px]">
              <div>
                <span className="text-xs font-mono font-bold tracking-widest text-teal-400 uppercase block">
                  📜 郡县要务实时公告
                </span>
                
                <div className="mt-3 space-y-2.5 max-h-[195px] overflow-y-auto text-[10.5px] font-mono leading-relaxed pr-1 text-slate-300">
                  {interiorLogs.map((log, idx) => (
                    <div key={idx} className="border-l border-slate-800 pl-2 py-0.5">
                      {log}
                    </div>
                  ))}
                </div>
              </div>
              
              <div className="text-[9.5px] text-slate-500 font-mono text-center">
                实时郡县政务动态
              </div>
            </div>

          </div>

        </div>
      ) : mapTab === '3d-viewer' ? (
        <Scene3DViewer
          cities={CITIES}
          factions={FACTIONS}
          officers={officers}
          selectedCityId={selectedCity.id}
          onSelectCity={cityId => {
            const target = CITIES.find(c => c.id === cityId);
            if (target) {
              setLocalCityName(target.name);
              onSetCurrentCity?.(target.name);
            }
          }}
          onInspectCityDetail={cityId => {
            const target = CITIES.find(c => c.id === cityId);
            if (target) {
              setLocalCityName(target.name);
              onSetCurrentCity?.(target.name);
            }
            setMapTab('city-view');
          }}
          cityOwnership={cityOwnership}
          cityStats={cityStats}
          seasonId={activeSeasonId}
          weatherId={weatherId}
        />
      ) : mapTab === 'war-mode' ? (() => {
        const battleOriginId = activeWarBattle?.originCityId ?? effectiveExpeditionOriginId;
        const battleTargetId = activeWarBattle?.targetCityId ?? effectiveExpeditionTargetId;
        const battleAttackerFactionId = activeWarBattle?.attackerFactionId ?? originControllerId;
        const battleDefenderFactionId =
          activeWarBattle?.defenderFactionId ?? (cityOwnership[battleTargetId] || 'ronin');
        const battleAttackingOfficerId = activeWarBattle?.attackingOfficerId ?? selectedGeneralId;
        const battleDefendingOfficerId = activeWarBattle?.defendingOfficerId ?? null;
        const playerIsCombatant =
          battleAttackerFactionId !== battleDefenderFactionId &&
          (Boolean(activeWarBattle) || ownCities.length > 0) &&
          isPlayerFactionInBattle({
            attackerFactionId: battleAttackerFactionId,
            defenderFactionId: battleDefenderFactionId,
            playerFactionId: ownFactionId,
            playerFactions: playerCombatantFactions,
          });
        if (!playerIsCombatant) {
          return (
            <div
              id="war-mode-blocked"
              className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-3"
            >
              <h3 className="text-base font-serif font-bold text-amber-400">
                ⚔️ 仅玩家参战时开启会战模式
              </h3>
              <p className="text-xs text-slate-400">
                电脑势力彼此交锋将在大地图自动推演，不会强行切换进入会战；仅当玩家所属势力为攻方或守方时才会开启会战模式。
              </p>
              <div className="flex justify-center">
                <Button id="btn-war-return-map" onClick={() => setMapTab('svg-map')}>
                  返回战略地图
                </Button>
              </div>
            </div>
          );
        }
        return (
          <WarMode
            originCity={CITIES.find(c => c.id === battleOriginId) || CITIES[0]}
            targetCity={CITIES.find(c => c.id === battleTargetId) || CITIES[1]}
            attackerFaction={FACTIONS.find(f => f.id === battleAttackerFactionId) || FACTIONS[5]}
            defenderFaction={FACTIONS.find(f => f.id === battleDefenderFactionId) || FACTIONS[5]}
            attackingOfficer={officers.find(o => o.id === battleAttackingOfficerId) || null}
            defendingOfficer={
              (battleDefendingOfficerId
                ? officers.find(o => o.id === battleDefendingOfficerId)
                : officers.filter(o => o.factionId === battleDefenderFactionId)[0]) || null
            }
            originCityTroops={cityTroops[battleOriginId] ?? 0}
            attackingTroops={clampAttackingTroops(
              activeWarBattle?.attackingTroops ?? expeditionTroopCount,
              cityTroops[battleOriginId] ?? 0,
            )}
            defendingTroops={cityTroops[battleTargetId] ?? 0}
            targetCityDefense={cityStats[battleTargetId]?.defense ?? 70}
            playerFactionId={ownFactionId || playerFactionId}
            weatherId={weatherId}
            seasonId={activeSeasonId}
            soundEnabled={soundEnabled}
            autoDeploy={Boolean(activeWarBattle?.autoDeploy)}
            isCounterAttack={activeWarBattle?.triggerSource === 'counterattack'}
            battleNonce={activeWarBattle?.nonce ?? 0}
            warCost={activeWarBattle?.warCost}
            onBattleComplete={handleBattleComplete}
            onClose={() => {
              setActiveWarBattle(null);
              setMapTab('svg-map');
            }}
          />
        );
      })() : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {CITIES.map(city => {
            const controllerId = cityOwnership[city.id] || 'ronin';
            const faction = FACTIONS.find(f => f.id === controllerId) || FACTIONS[5];
            const stationed = officers.filter(o => o.factionId === controllerId);
            const isOrig = effectiveExpeditionOriginId === city.id;
            const isTarg = effectiveExpeditionTargetId === city.id;
            const isSelected = selectedCity.id === city.id;
            
            // Strategic metadata tags & info
            let tag = '';
            let defenseScore = 40;
            let defenseName = '在野荒屯';
            let defenseClass = 'text-slate-500 bg-slate-900/40 border-slate-800/60';
            
            // Strategic metadata tags & info for all Eurasian cities
            if (city.id === 'rome') { tag = '帝国之冠'; }
            else if (city.id === 'carthage') { tag = '北非铁关'; }
            else if (city.id === 'pella') { tag = '马其顿卫'; }
            else if (city.id === 'alexandria') { tag = '尼罗明珠'; }
            else if (city.id === 'antioch') { tag = '近东咽喉'; }
            else if (city.id === 'ctesiphon') { tag = '波斯圣都'; }
            else if (city.id === 'samarkand') { tag = '粟特翡翠'; }
            else if (city.id === 'purushapura') { tag = '贵霜佛关'; }
            else if (city.id === 'pataliputra') { tag = '恒河古邑'; }
            else if (city.id === 'pontic_steppe') { tag = '黑海草原'; }
            else if (city.id === 'longcheng') { tag = '瀚海龙城'; }
            else if (city.id === 'xianbei') { tag = '漠北穹庐'; }
            else if (city.id === 'beiping') { tag = '幽燕边塞'; }
            else if (city.id === 'ye') { tag = '河北要冲'; }
            else if (city.id === 'changan') { tag = '秦关重堑'; }
            else if (city.id === 'luoyang') { tag = '司隶帝都'; }
            else if (city.id === 'xuchang') { tag = '许昌屯田'; }
            else if (city.id === 'xiapi') { tag = '徐州古镇'; }
            else if (city.id === 'hanzhong') { tag = '汉中大门'; }
            else if (city.id === 'chengdu') { tag = '巴蜀天府'; }
            else if (city.id === 'jingzhou') { tag = '荆襄水路'; }
            else if (city.id === 'jianye') { tag = '虎啸江东'; }
            else if (city.id === 'dunhuang') { tag = '丝路阳关'; }
            else if (city.id === 'shule') { tag = '葱岭玉门'; }
            else if (city.id === 'xiangping') { tag = '辽东公孙'; }
            else if (city.id === 'yamatai') { tag = '亲魏倭国'; }
            else if (city.id === 'jiaozhi') { tag = '交州百越'; }

            if (controllerId === 'wei') {
              defenseScore = 90;
              defenseName = '重峦堡壁';
              defenseClass = 'text-amber-400 bg-amber-950/20 border-amber-500/30';
            } else if (controllerId === 'shu') {
              defenseScore = 88;
              defenseName = '天堑雄关';
              defenseClass = 'text-emerald-400 bg-emerald-950/20 border-emerald-500/30';
            } else if (controllerId === 'wu') {
              defenseScore = 85;
              defenseName = '艨艟铁壁';
              defenseClass = 'text-teal-400 bg-teal-950/20 border-teal-500/30';
            } else if (controllerId === 'rome') {
              defenseScore = 93;
              defenseName = '重装军团';
              defenseClass = 'text-rose-400 bg-rose-950/20 border-rose-500/30';
            } else if (controllerId === 'macedon') {
              defenseScore = 90;
              defenseName = '方阵坚壁';
              defenseClass = 'text-sky-400 bg-sky-950/20 border-sky-500/30';
            } else if (controllerId === 'persia') {
              defenseScore = 89;
              defenseName = '萨珊金殿';
              defenseClass = 'text-teal-400 bg-teal-950/20 border-teal-500/30';
            } else if (controllerId === 'kushan') {
              defenseScore = 88;
              defenseName = '佛光圣关';
              defenseClass = 'text-amber-400 bg-amber-950/20 border-amber-500/30';
            } else if (controllerId === 'carthage') {
              defenseScore = 87;
              defenseName = '巨象营垒';
              defenseClass = 'text-amber-500 bg-amber-950/20 border-amber-600/30';
            } else if (controllerId === 'steppe') {
              defenseScore = 84;
              defenseName = '控弦王庭';
              defenseClass = 'text-indigo-400 bg-indigo-950/20 border-indigo-500/30';
            } else if (controllerId === 'yamatai') {
              defenseScore = 82;
              defenseName = '瀛洲神砦';
              defenseClass = 'text-pink-400 bg-pink-950/20 border-pink-500/30';
            } else if (controllerId === 'lubu') {
              defenseScore = 82;
              defenseName = '战神狼砦';
              defenseClass = 'text-purple-400 bg-purple-950/20 border-purple-500/30';
            } else if (controllerId === 'yuanshao') {
              defenseScore = 80;
              defenseName = '名门高墉';
              defenseClass = 'text-yellow-400 bg-yellow-950/20 border-yellow-500/30';
            } else {
              defenseScore = 60;
              defenseName = '在野关隘';
              defenseClass = 'text-slate-400 bg-slate-900/40 border-slate-800';
            }

            return (
              <div 
                id={`all-cities-card-${city.id}`}
                key={city.id} 
                className={`bg-slate-950/90 border rounded-2xl p-5 hover:scale-[1.01] transition-all relative flex flex-col justify-between overflow-hidden gap-4 shadow-xl ${
                  isSelected ? 'border-amber-500 ring-1 ring-amber-500/30' : 'border-slate-900/85 hover:border-slate-800'
                }`}
              >
                {/* Visual origin/target beacons */}
                {(isOrig || isTarg) && (
                  <div className="absolute top-0 right-12 flex gap-1 z-10">
                    {isOrig && (
                      <span className="bg-emerald-500 text-slate-950 font-mono text-[8px] font-black px-1.5 py-0.5 rounded-b border-x border-b border-emerald-400">
                        ORIG 起
                      </span>
                    )}
                    {isTarg && (
                      <span className="bg-rose-500 text-slate-100 font-mono text-[8px] font-black px-1.5 py-0.5 rounded-b border-x border-b border-rose-400">
                        TARG 迄
                      </span>
                    )}
                  </div>
                )}

                {/* Top Title Section */}
                <div>
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400">
                        <span className="text-slate-300 font-bold">{city.region}</span>
                        <span aria-hidden="true">·</span>
                        <span className={defenseClass.split(' ').find(c => c.startsWith('text-')) ?? 'text-slate-300'}>
                          {tag}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={`inline-flex items-center gap-1 ${CITY_TYPE_META[city.cityType].textClass}`}>
                          <CityTypeIcon cityType={city.cityType} size={10} />
                          {CITY_TYPE_META[city.cityType].label}
                        </span>
                      </div>
                      <h4 className="text-base font-serif font-black text-slate-200 mt-1.5 flex items-center gap-1.5">
                        <CityTypeIcon
                          cityType={city.cityType}
                          size={15}
                          style={{ color: CITY_TYPE_META[city.cityType].accentColor }}
                        />
                        {city.name}
                        <span className="text-[10px] font-mono text-slate-500 font-light uppercase">
                          {city.pinyin}
                        </span>
                      </h4>
                    </div>

                    {/* Controller Picker */}
                    <div className="text-right">
                      <label htmlFor={`picker-${city.id}`} className="text-[8.5px] font-mono text-slate-500 block mb-0.5">主政势力</label>
                      <select
                        id={`picker-${city.id}`}
                        value={controllerId}
                        onChange={(e) => handleModifyController(city.id, e.target.value)}
                        className="bg-slate-900 border border-slate-800 text-[10px] text-slate-300 rounded font-serif px-1.5 py-0.5 focus:outline-none focus:border-slate-700 cursor-pointer"
                      >
                        {FACTIONS.map(f => (
                          <option key={f.id} value={f.id}>{f.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Lore Description */}
                  <p className="text-[11.5px] text-slate-400 leading-relaxed font-sans mt-3 border-l-2 border-slate-900 pl-2.5">
                    {city.description}
                  </p>
                </div>

                {/* Strategic stats & force structure */}
                <div className="space-y-3.5 border-t border-slate-900/60 pt-3.5">
                  {(() => {
                    const isFogState = (weatherId === 'dense_fog' || weatherId === 'foggy') && !isOrig && !isSelected && controllerId !== originControllerId;
                    const activeCommander = officers.find(o => o.id === selectedGeneralId);
                    const isPiercedByIntel = activeCommander && activeCommander.stats.intelligence >= 85;

                    if (isFogState && !isPiercedByIntel) {
                      return weatherId === 'dense_fog' ? (
                        <div className="bg-indigo-950/60 p-3 rounded-xl border border-dashed border-indigo-500/40 space-y-2 text-center py-5 shadow-inner">
                          <p className="text-[18px] leading-none animate-pulse">🌁</p>
                          <h5 className="text-[10.5px] font-serif font-black text-indigo-300">弥天浓雾・防务全锁</h5>
                          <p className="text-[9px] font-sans text-indigo-200/70 leading-normal max-w-xs mx-auto">
                            十步之内难辨人兽，探马斥候尽皆迷途！需于左侧委任【智力 ≥ 85】绝代谋士（如诸葛亮、司马懿、周瑜等），方可神机识破虚实。
                          </p>
                        </div>
                      ) : (
                        <div className="bg-slate-950/60 p-3 rounded-xl border border-dashed border-slate-900 space-y-2 text-center py-5">
                          <p className="text-[14px] leading-none animate-pulse">🌫️</p>
                          <h5 className="text-[10px] font-serif font-bold text-slate-400">重雾漫布・视界受阻</h5>
                          <p className="text-[9px] font-sans text-slate-500 leading-normal">
                            非我军拥兵、起发或点选的城池防务，由于晨雾弥漫，探子已被阻隔，无法搜集细则情报。
                          </p>
                        </div>
                      );
                    }

                    return (
                      <>
                        {isFogState && isPiercedByIntel && (
                          <div className="bg-indigo-950/70 border border-indigo-500/50 rounded-lg px-2.5 py-1 text-[9.5px] font-serif font-bold text-indigo-300 flex items-center justify-between shadow-sm">
                            <span className="flex items-center gap-1">
                              <Sparkles size={11} className="text-amber-400" />
                              【神机识破】{activeCommander.name} (智力 {activeCommander.stats.intelligence})
                            </span>
                            <span className="text-[8.5px] font-mono text-emerald-400 font-bold">洞若观火</span>
                          </div>
                        )}
                        <div className="flex justify-between items-center text-[10.5px] font-mono">
                          <span className="text-slate-500 flex items-center gap-1">
                            <Shield size={11.5} className="text-amber-500" />
                            治权防备度
                          </span>
                          <span className="text-slate-300">
                            <strong>{defenseScore}</strong>/100 ({defenseName})
                          </span>
                        </div>

                      {/* Faction Controller display details */}
                      <div className="bg-slate-900/40 p-2.5 rounded-xl border border-slate-900/80 flex justify-between items-center text-[10.5px]">
                        <span className="text-slate-500 font-mono flex items-center gap-1">
                          <Flag size={11.5} className="text-amber-500" />
                          势力主君
                        </span>
                        <span className="font-serif font-bold" style={{ color: faction.color }}>
                          {faction.name} ({faction.ruler})
                        </span>
                      </div>

                      {/* Stationed Generals sublist */}
                      <div className="space-y-1.5">
                        <span className="text-[10px] font-mono text-slate-400 uppercase flex items-center gap-1">
                          <Users size={11.5} />
                          镇防武将名录 ({stationed.length})
                        </span>

                        {stationed.length > 0 ? (
                          <div className="flex flex-wrap gap-1 max-h-[60px] overflow-y-auto pr-1">
                            {stationed.map(o => (
                              <button
                                id={`btn-city-grid-officer-${o.id}`}
                                key={o.id}
                                type="button"
                                onClick={() => onSelectOfficer?.(o)}
                                className="text-[10px] bg-slate-900 hover:bg-slate-850 border border-slate-800 hover:border-slate-700 px-2 py-0.5 rounded text-amber-500 font-serif font-bold cursor-pointer transition-colors active:scale-95"
                              >
                                {o.name}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[10px] text-slate-650 italic">空虚无驻 (可自立招募或调配)</p>
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>

                {/* Local Action Triggers */}
                <div className="space-y-2 border-t border-slate-900/60 pt-3">
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      id={`btn-all-cities-set-orig-${city.id}`}
                      type="button"
                      onClick={() => {
                        setExpeditionOriginId(city.id);
                        onSetCurrentCity?.(city.name);
                      }}
                      className={`text-[10px] font-mono py-1 rounded-lg border transition-all cursor-pointer text-center ${
                        isOrig 
                          ? 'bg-emerald-950/45 text-emerald-400 border-emerald-500/30' 
                          : 'bg-slate-900/80 text-slate-400 border-slate-850 hover:text-emerald-400 hover:bg-emerald-950/20'
                      }`}
                    >
                      📍 出发地
                    </button>
                    <button
                      id={`btn-all-cities-set-targ-${city.id}`}
                      type="button"
                      onClick={() => {
                        setExpeditionTargetId(city.id);
                        onSetCurrentCity?.(city.name);
                      }}
                      className={`text-[10px] font-mono py-1 rounded-lg border transition-all cursor-pointer text-center ${
                        isTarg 
                          ? 'bg-rose-950/45 text-rose-400 border-rose-500/30' 
                          : 'bg-slate-900/80 text-slate-400 border-slate-850 hover:text-rose-400 hover:bg-rose-950/20'
                      }`}
                    >
                      🎯 攻伐地
                    </button>
                    <button
                      id={`btn-all-cities-focus-${city.id}`}
                      type="button"
                      onClick={() => {
                        onSetCurrentCity?.(city.name);
                        setMapTab('svg-map');
                      }}
                      className="text-[10px] font-mono py-1 rounded-lg bg-slate-900/80 text-amber-500 border border-slate-850 hover:bg-slate-800 hover:text-amber-400 text-center cursor-pointer transition-all active:scale-95 flex items-center justify-center gap-1"
                    >
                      <Eye size={10} /> 聚焦
                    </button>
                  </div>

                  <button
                    id={`btn-all-cities-interior-${city.id}`}
                    type="button"
                    onClick={() => {
                      onSetCurrentCity?.(city.name);
                      setMapTab('city-view');
                    }}
                    className="w-full text-xs font-serif font-bold py-1.5 bg-emerald-950 hover:bg-emerald-900 text-emerald-400 border border-emerald-800/50 hover:border-emerald-700/80 rounded-lg text-center cursor-pointer transition-all active:scale-95 flex items-center justify-center gap-1.5"
                  >
                    <Home size={12} /> 进入城筑
                  </button>
                </div>

              </div>
            );
          })}
        </div>
      )}

      {/* Compact Expedition Dispatch Bar (only on strategic map view) */}
      {mapTab === 'svg-map' && (() => {
        const currWeather = WEATHERS.find(w => w.id === weatherId) || WEATHERS[0];
        const rawSelectedGen = officers.find(o => o.id === selectedGeneralId);
        const selectedGen = rawSelectedGen ? applySeasonalOfficerModifiers(rawSelectedGen, activeSeasonId) : undefined;
        const seasonalPreview = getSeasonalTacticalPreview(activeSeasonId, currWeather.movementSpeedRatio);
        const combinedPct = Math.round(seasonalPreview.combinedMovementRatio * 100);
        const genInt = selectedGen?.stats.intelligence || 50;
        const genLdr = selectedGen?.stats.leadership || 50;
        const isInternalTransfer = originControllerId === (cityOwnership[effectiveExpeditionTargetId] || 'ronin');
        const isHostileTarget = Boolean(effectiveExpeditionTargetId && !isInternalTransfer);
        const expeditionWarCost = isHostileTarget
          ? calculateWarGoldCost({
              attackingTroops: selectedAttackingTroops,
              defendingTroops: cityTroops[effectiveExpeditionTargetId] ?? 0,
              isPlayerAttacker: true,
            })
          : 0;
        const insufficientWarGold = isHostileTarget && playerGold < expeditionWarCost;

        const stratagemHint =
          weatherId === 'heavy_rain'
            ? genInt >= 80
              ? '水淹七军激活：破城杀伤 +80%'
              : '暴雨泥沼：火攻禁用，攻城折损提升'
            : weatherId === 'dense_fog'
              ? genInt >= 85
                ? '八阵遁甲激活：无视防务直击要冲'
                : genInt >= 75
                  ? '结阵探道：机动 -50%'
                  : '大雾易中伏：智力不足 75 风险极高'
              : weatherId === 'windy'
                ? '顺风助威：火攻杀伤翻倍 (+100%)'
                : weatherId === 'snow'
                  ? genLdr >= 80
                    ? '雪夜坚军：统帅 ≥ 80 稳住士气'
                    : '严寒封冻：机动力降为 40%'
                  : weatherId === 'rainy'
                    ? '细雨湿柴：移速 -20%，火计微降'
                    : '晴朗平川：100% 机动，弓火齐发';

        return (
          <div className="bg-slate-950 border border-slate-900 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-900 pb-2.5">
              <div className="flex items-center gap-2">
                <Swords size={15} className="text-amber-500" />
                <h3 className="text-sm font-serif font-black text-amber-500 tracking-wider">发兵调度</h3>
                <span className={`text-[11px] font-mono ${isInternalTransfer ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {isInternalTransfer ? '内部调配' : '主动攻城'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-slate-400">
                <span title={activeSeason.statSummary}>
                  {activeSeason.icon} {activeSeason.name} · {currWeather.icon} {currWeather.nameCn}
                </span>
                <span>
                  机动{' '}
                  <strong className={seasonalPreview.combinedMovementRatio < 0.6 ? 'text-rose-400' : 'text-emerald-400'}>
                    {combinedPct}%
                  </strong>
                </span>
                <details className="game-disclosure game-disclosure-popover">
                  <summary>天候谋略</summary>
                  <div className="game-settings-body">
                    <span className="text-[11px] text-slate-200">{stratagemHint}</span>
                    <span className="text-[10px] text-slate-400">{currWeather.movementPenaltyLabel} · {activeSeason.tacticalSummary}</span>
                    <span className="text-[10px] text-amber-300/85">{activeSeason.statSummary}</span>
                  </div>
                </details>
              </div>
            </div>

            <form onSubmit={handleLaunchExpedition} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
              <div className="md:col-span-2">
                <label className="text-[10px] font-mono text-slate-400 block mb-1">
                  出发地{ownFactionId ? ` (${ownCities.length})` : ''}
                </label>
                <select
                  id="select-exp-origin"
                  value={effectiveExpeditionOriginId}
                  onChange={(e) => setExpeditionOriginId(e.target.value)}
                  disabled={isExpeditionRunning || ownCities.length === 0}
                  className="w-full bg-slate-900 border border-slate-800 text-slate-100 rounded-xl px-2.5 py-2 text-xs disabled:opacity-50"
                >
                  {ownCities.length === 0 ? (
                    <option value="">当前所属势力暂无城池</option>
                  ) : (
                    ASIA_THEATERS.filter(t => t.id !== 'all').map(th => {
                      const thCities = ownCities.filter(c => c.theater === th.id);
                      if (thCities.length === 0) return null;
                      return (
                        <optgroup key={th.id} label={`${th.icon} ${th.name}`}>
                          {thCities.map(c => {
                            const owner = cityOwnership[c.id] || 'ronin';
                            const fact = FACTIONS.find(f => f.id === owner)?.name || '在野';
                            return (
                              <option key={c.id} value={c.id}>{c.name} · {fact}</option>
                            );
                          })}
                        </optgroup>
                      );
                    })
                  )}
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="text-[10px] font-mono text-slate-400 block mb-1">
                  目标地{effectiveExpeditionOriginId ? ` (${nearbyTargetCities.length})` : ''}
                </label>
                <select
                  id="select-exp-target"
                  value={effectiveExpeditionTargetId}
                  onChange={(e) => setExpeditionTargetId(e.target.value)}
                  disabled={isExpeditionRunning || nearbyTargetCities.length === 0}
                  className="w-full bg-slate-900 border border-slate-800 text-slate-100 rounded-xl px-2.5 py-2 text-xs disabled:opacity-50"
                >
                  {nearbyTargetCities.length === 0 ? (
                    <option value="">请先选择起源城池</option>
                  ) : (
                    ASIA_THEATERS.filter(t => t.id !== 'all').map(th => {
                      const thCities = nearbyTargetCities.filter(c => c.theater === th.id);
                      if (thCities.length === 0) return null;
                      return (
                        <optgroup key={th.id} label={`${th.icon} ${th.name}`}>
                          {thCities.map(c => {
                            const owner = cityOwnership[c.id] || 'ronin';
                            const fact = FACTIONS.find(f => f.id === owner)?.name || '在野';
                            return (
                              <option key={c.id} value={c.id}>{c.name} · {fact}</option>
                            );
                          })}
                        </optgroup>
                      );
                    })
                  )}
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="text-[10px] font-mono text-slate-400 block mb-1">主帅</label>
                {leadersAvailable.length > 0 ? (
                  <select
                    id="select-exp-general"
                    value={selectedGeneralId}
                    onChange={(e) => setSelectedGeneralId(e.target.value)}
                    disabled={isExpeditionRunning}
                    className="w-full bg-slate-900 border border-slate-800 text-slate-100 rounded-xl px-2.5 py-2 text-xs font-serif"
                  >
                    {leadersAvailable.map(o => (
                      <option key={o.id} value={o.id}>
                        {o.name} (武{o.stats.force} 统{o.stats.leadership})
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="text-[10.5px] px-2.5 py-2 text-rose-400 bg-rose-950/20 border border-rose-950/30 rounded-xl truncate" title="此起源城池暂无可用驻将，请先调遣或登用武将">
                    暂无可用主帅
                  </div>
                )}
              </div>

              <div className="md:col-span-3">
                <label htmlFor="input-exp-troops" className="text-[10px] font-mono text-slate-400 block mb-1">
                  出兵兵力（城驻 {originAvailableTroops.toLocaleString()}）
                </label>
                <input
                  id="input-exp-troops"
                  type="number"
                  min={0}
                  max={originAvailableTroops}
                  step={1000}
                  value={selectedAttackingTroops}
                  onChange={e => setExpeditionTroopCount(Number(e.target.value))}
                  disabled={isExpeditionRunning || originAvailableTroops <= 0}
                  className="w-full bg-slate-900 border border-slate-800 text-slate-100 rounded-xl px-2.5 py-2 text-xs font-mono disabled:opacity-50"
                  aria-describedby="exp-troops-limit"
                />
                {isHostileTarget && expeditionWarCost > 0 && (
                  <p
                    data-testid="expedition-war-cost"
                    className={`mt-1 text-[10px] font-mono ${insufficientWarGold ? 'text-rose-400' : 'text-amber-300'}`}
                  >
                    {insufficientWarGold
                      ? `战费 ${expeditionWarCost.toLocaleString()} 金（库银仅 ${playerGold.toLocaleString()} 金，不足）`
                      : `预计战费 ${expeditionWarCost.toLocaleString()} 金`}
                  </p>
                )}
                <span id="exp-troops-limit" className="sr-only">
                  出兵数量不能超过出发城池的驻兵数量
                </span>
              </div>

              <div className="md:col-span-3 flex gap-2">
                <button
                  id="btn-launch-exp"
                  type="submit"
                  disabled={isExpeditionRunning || leadersAvailable.length === 0 || !effectiveExpeditionTargetId || selectedAttackingTroops <= 0 || insufficientWarGold}
                  title={insufficientWarGold ? `军费不足，需 ${expeditionWarCost} 金` : undefined}
                  className="flex-1 bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-black py-2 px-3 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Play size={12} fill="currentColor" />
                  {isExpeditionRunning ? '推演中...' : isHostileTarget ? '发兵会战' : '内部调兵'}
                </button>

                {isHostileTarget &&
                  isPlayerFactionInBattle({
                    attackerFactionId: originControllerId,
                    defenderFactionId: cityOwnership[effectiveExpeditionTargetId] || 'ronin',
                    playerFactionId: ownFactionId,
                    playerFactions: playerCombatantFactions,
                  }) && (
                  <button
                    id="btn-launch-war-mode-direct"
                    type="button"
                    onClick={() =>
                      openWarModeForBattle({
                        originCityId: effectiveExpeditionOriginId,
                        targetCityId: effectiveExpeditionTargetId,
                        attackerFactionId: originControllerId,
                        defenderFactionId: cityOwnership[effectiveExpeditionTargetId] || 'ronin',
                        attackingOfficerId: selectedGeneralId || null,
                        attackingTroops: selectedAttackingTroops,
                        defendingOfficerId:
                          officers.find(
                            o => o.factionId === (cityOwnership[effectiveExpeditionTargetId] || 'ronin'),
                          )?.id ?? null,
                        autoDeploy: false,
                        triggerSource: 'manual',
                      })
                    }
                    disabled={isExpeditionRunning || leadersAvailable.length === 0 || selectedAttackingTroops <= 0 || insufficientWarGold}
                    title={insufficientWarGold ? `军费不足，需 ${expeditionWarCost} 金` : '亲自指挥攻城（进入会战）'}
                    className="bg-[linear-gradient(135deg,#e11d48,_#be123c)] hover:bg-[linear-gradient(135deg,#f43f5e,_#e11d48)] disabled:opacity-45 text-slate-50 text-xs font-black py-2 px-3 rounded-xl transition flex items-center justify-center gap-1 cursor-pointer border border-rose-500/30 whitespace-nowrap"
                  >
                    <Sword size={12} />
                    <span>合战</span>
                  </button>
                )}
              </div>
            </form>

            {(isExpeditionRunning || expeditionLogs.length > 0) && (
              <div className="border-t border-slate-900 pt-2.5 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span className="inline-flex items-center gap-1 text-teal-400">
                    <Hourglass size={11} className={isExpeditionRunning ? 'animate-spin' : ''} />
                    战报
                  </span>
                  {isExpeditionRunning && (
                    <span>胜算 <strong className="text-slate-100">{expeditionSuccessRate}%</strong></span>
                  )}
                </div>

                {isExpeditionRunning && (
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { name: '誓师', step: 0 },
                      { name: '急行', step: 1 },
                      { name: '搏杀', step: 2 },
                      { name: '克城', step: 3 }
                    ].map((item, idx) => (
                      <div key={idx} className="space-y-1">
                        <div className="h-1 rounded bg-slate-900 overflow-hidden">
                          <div
                            className={`h-full rounded transition-all duration-500 ${
                              expeditionStep >= item.step
                                ? idx === 3 && expeditionLogs.some(l => l.includes('攻城受阻'))
                                  ? 'bg-rose-500'
                                  : 'bg-emerald-500'
                                : 'bg-slate-900'
                            }`}
                            style={{ width: expeditionStep >= item.step ? '100%' : '0%' }}
                          />
                        </div>
                        <p className={`text-[9.5px] font-sans text-center ${
                          expeditionStep >= item.step ? 'text-amber-400 font-bold' : 'text-slate-500'
                        }`}>
                          {item.name}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {expeditionLogs.length > 0 && (
                  <div className="bg-slate-900/50 px-3 py-2 rounded-xl border border-slate-900 font-mono text-[11px] text-slate-300 max-h-[120px] overflow-y-auto space-y-1">
                    {expeditionLogs.map((log, idx) => (
                      <p key={idx} className="leading-relaxed">{log}</p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {inlineCoupChallenge && (
        <div
          id="inline-coup-duel-modal"
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm overflow-y-auto p-4 md:p-8"
        >
          <div className="max-w-6xl mx-auto">
            <DuelArena
              officers={officers}
              playerFactionId={inlineCoupChallenge.attackerFactionId}
              playerFactionName={inlineCoupChallenge.attackerFactionName}
              currentCityId={inlineCoupChallenge.cityName}
              soundEnabled={soundEnabled}
              seasonId={activeSeasonId}
              coupChallenge={inlineCoupChallenge}
              onCoupDuelComplete={applyResolvedCoupResult}
              playClashSound={playClashSound}
              playDrumSound={playDrumSound}
              onClose={() => setInlineCoupChallenge(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
