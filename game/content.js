export const CONTENT_VERSION = 2;

export const TTS_VOICES = Object.freeze({
  default: 'Chinese (Mandarin)_News_Anchor',
  admin: 'Chinese (Mandarin)_News_Anchor',
  starCore: 'female-yujie',
  heavyWall: 'male-qn-jingying',
});

export const FACTIONS = {
  starCore: {
    id: 'starCore',
    name: '海帕科技',
    shortName: '海帕',
    motive: '科研网络与能源连续性',
    tone: '冷静、程序化，优先保存数据与人员记录',
    voice: TTS_VOICES.starCore,
  },
  heavyWall: {
    id: 'heavyWall',
    name: '陆巡重工',
    shortName: '陆巡',
    motive: '航道安全与工业秩序',
    tone: '直接、务实，优先保障产能与要塞通行',
    voice: TTS_VOICES.heavyWall,
  },
};

export const PLANETS = [
  {
    id: 'tide-3',
    name: '潮汐-3',
    page: 1,
    tier: 1,
    originOwner: 'unowned',
    flavor: '旧潮汐站仍在记录第一批殖民者的生活。',
    output: { population: 35, energy: 40, alloy: 18 },
    research: 0,
    stability: 65,
    colonizationShips: 40,
    recommended: 0,
    spatial: { yaw: -48, pitch: 2, tier: 1, shape: 'dotted-ring', symbol: '◇' },
    aliases: ['潮汐-3', '潮汐3', '潮汐'],
  },
  {
    id: 'red-sand-9',
    name: '赤砂-9',
    page: 1,
    tier: 1,
    originOwner: 'unowned',
    flavor: '三座地表电站隔着沙暴向星区输电。',
    output: { population: 18, energy: 60, alloy: 22 },
    research: 0,
    stability: 60,
    colonizationShips: 40,
    recommended: 0,
    spatial: { yaw: -34, pitch: -12, tier: 1, shape: 'dotted-ring', symbol: '◇' },
    aliases: ['赤砂-9', '赤砂9', '赤砂', '赤沙-9', '赤沙9', '赤沙'],
  },
  {
    id: 'frost-ring-2',
    name: '霜环-2',
    page: 1,
    tier: 1,
    originOwner: 'unowned',
    flavor: '冰环科研站留下了一份未完成的舰船研究。',
    output: { population: 16, energy: 34, alloy: 52 },
    research: 25,
    stability: 60,
    colonizationShips: 40,
    recommended: 0,
    spatial: { yaw: -38, pitch: 12, tier: 1, shape: 'dotted-ring', symbol: '◇' },
    aliases: ['霜环-2', '霜环2', '霜环'],
  },
  {
    id: 'moon-mirror-port',
    name: '月镜港',
    page: 2,
    tier: 2,
    originOwner: 'starCore',
    flavor: '镜子阵列负责校准深空中继，也保存着最初一段求救信号。',
    output: { population: 26, energy: 58, alloy: 22 },
    research: 50,
    stability: 70,
    hostile: true,
    recommended: 100,
    spatial: { yaw: -18, pitch: 2, tier: 2, shape: 'dashed-ring', symbol: '◈' },
    aliases: ['月镜港', '月镜'],
  },
  {
    id: 'anvil',
    name: '铁砧',
    page: 2,
    tier: 2,
    originOwner: 'heavyWall',
    flavor: '退役舰坞仍在替过路舰队提供维修和补给。',
    output: { population: 22, energy: 26, alloy: 56 },
    research: 0,
    stability: 70,
    hostile: true,
    recommended: 110,
    spatial: { yaw: -8, pitch: -12, tier: 2, shape: 'dashed-square', symbol: '▣' },
    aliases: ['铁砧'],
  },
  {
    id: 'star-mesh',
    name: '星络',
    page: 2,
    tier: 2,
    originOwner: 'starCore',
    flavor: '轨道数据节点连接着星区残余科研网络。',
    output: { population: 48, energy: 44, alloy: 26 },
    research: 50,
    stability: 75,
    hostile: true,
    recommended: 160,
    spatial: { yaw: 14, pitch: 4, tier: 2, shape: 'dashed-ring', symbol: '◈' },
    aliases: ['星络'],
  },
  {
    id: 'red-bastion',
    name: '赤垒',
    page: 3,
    tier: 3,
    originOwner: 'heavyWall',
    flavor: '军事工业城把秩序和产量写进了同一套配给制度。',
    output: { population: 40, energy: 40, alloy: 70 },
    research: 25,
    stability: 75,
    hostile: true,
    recommended: 180,
    spatial: { yaw: 22, pitch: -11, tier: 3, shape: 'dashed-square', symbol: '▣' },
    aliases: ['赤垒'],
  },
  {
    id: 'white-night-array',
    name: '白夜阵列',
    page: 3,
    tier: 3,
    originOwner: 'starCore',
    flavor: '面向恒星的长期阵列让这里几乎没有真正的夜晚。',
    output: { population: 22, energy: 70, alloy: 30 },
    research: 75,
    stability: 65,
    hostile: true,
    recommended: 240,
    spatial: { yaw: -4, pitch: 13, tier: 3, shape: 'dashed-ring', symbol: '◈' },
    aliases: ['白夜阵列', '白夜'],
  },
  {
    id: 'zero-boundary-core',
    name: '零界核心',
    page: 3,
    tier: 3,
    originOwner: 'starCore',
    flavor: '核心实验室保存着旧殖民网络失效前的最后记录。',
    output: { population: 56, energy: 78, alloy: 48 },
    research: 100,
    stability: 80,
    hostile: true,
    recommended: 340,
    spatial: { yaw: 32, pitch: 2, tier: 3, shape: 'dashed-ring', symbol: '◈' },
    aliases: ['零界核心', '零界'],
  },
  {
    id: 'heavy-wall-fortress',
    name: '陆巡要塞',
    page: 4,
    tier: 4,
    originOwner: 'heavyWall',
    flavor: '要塞控制整个星区的航道，是征服终点也是权力交接点。',
    output: { population: 52, energy: 64, alloy: 90 },
    research: 25,
    stability: 85,
    hostile: true,
    recommended: 500,
    finalFortress: true,
    spatial: { yaw: 46, pitch: 12, tier: 4, shape: 'double-dashed-square', symbol: '◆' },
    aliases: ['陆巡要塞', '要塞'],
  },
];

export const TRADE_OFFERS = [
  {
    id: 'core-energy-for-people',
    faction: 'starCore',
    name: '能源换人口',
    give: { resource: 'energy', amount: 40 },
    receive: { resource: 'population', amount: 25 },
  },
  {
    id: 'core-people-for-alloy',
    faction: 'starCore',
    name: '人口换合金',
    give: { resource: 'population', amount: 30 },
    receive: { resource: 'alloy', amount: 20 },
  },
  {
    id: 'wall-alloy-for-energy',
    faction: 'heavyWall',
    name: '合金换能源',
    give: { resource: 'alloy', amount: 40 },
    receive: { resource: 'energy', amount: 30 },
  },
  {
    id: 'wall-energy-for-alloy',
    faction: 'heavyWall',
    name: '能源换合金',
    give: { resource: 'energy', amount: 60 },
    receive: { resource: 'alloy', amount: 30 },
  },
];

export const EVENT_TEMPLATES = [
  {
    id: 'mining-shortage',
    source: '殖民地行政',
    title: '矿区能源短缺',
    shortBody: '骨干矿区即将停摆，是否立即拨款稳住供电？',
    body: '骨干矿区即将停摆。行政官要求现在拨款，或让居民先承受一轮限电。',
    ttsText: '殖民地行政来信：矿区能源短缺，骨干矿区即将停摆。选一拨款应急，消耗八十能源，绑定行星稳定加四；选二暂缓处理，获得二十能源，稳定减三。',
    voice: TTS_VOICES.admin,
    options: [
      {
        label: '拨款应急',
        preview: '能源 -80 / 稳定 +4',
        voiceKeywords: ['选一', '第一个', '拨款', '应急'],
        effects: { resources: { energy: -80 }, stability: 4 },
      },
      {
        label: '暂缓处理',
        preview: '能源 +20 / 稳定 -3',
        voiceKeywords: ['选二', '第二个', '暂缓', '限电'],
        effects: { resources: { energy: 20 }, stability: -3 },
      },
    ],
  },
  {
    id: 'star-core-escort',
    source: '海帕科技',
    title: '科研船请求护航',
    shortBody: '采样船偏航，海帕求援护航，陆巡建议保持矿区警戒。',
    body: '一艘采样船偏离航线。海帕科技请求抽调人员，陆巡重工则建议优先维持矿区警戒。',
    ttsText: '海帕科技来信：科研船偏离航线请求护航。选一接受护航，消耗四十人口，海帕好感加六；选二维持警戒，陆巡好感加三，海帕好感减二。',
    voice: TTS_VOICES.starCore,
    options: [
      {
        label: '接受护航',
        preview: '人口 -40 / 海帕好感 +6',
        voiceKeywords: ['选一', '第一个', '接受', '护航'],
        effects: { resources: { population: -40 }, relation: { starCore: 6 } },
      },
      {
        label: '维持警戒',
        preview: '陆巡好感 +3 / 海帕好感 -2',
        voiceKeywords: ['选二', '第二个', '警戒', '拒绝'],
        effects: { relation: { heavyWall: 3, starCore: -2 } },
      },
    ],
  },
  {
    id: 'frost-budget',
    source: '霜环科研组',
    title: '科研组申请预算',
    shortBody: '霜环-2 舰体试验临近收尾，批准预算或驳回回收合金？',
    body: '霜环-2 的研究组只差最后一组舰体试验。批准预算能加快研究，驳回则能回收一批储备合金。',
    ttsText: '霜环科研组来信：请求最后一组舰体试验预算。选一批准预算，消耗六十合金，霜环科研值加二十；选二驳回申请，回收三十合金，稳定减二。',
    voice: TTS_VOICES.starCore,
    requiresPlanet: 'frost-ring-2',
    options: [
      {
        label: '批准预算',
        preview: '合金 -60 / 科研值 +20',
        voiceKeywords: ['选一', '第一个', '批准', '预算'],
        effects: { resources: { alloy: -60 }, research: 20 },
      },
      {
        label: '驳回申请',
        preview: '合金 +30 / 稳定 -2',
        voiceKeywords: ['选二', '第二个', '驳回', '拒绝'],
        effects: { resources: { alloy: 30 }, stability: -2 },
      },
    ],
  },
  {
    id: 'lost-freighter',
    source: '航路调度',
    title: '旧货船在轨道失联',
    shortBody: '旧货船于废弃轨道失联，组织搜救或直接回收残骸？',
    body: '失联船只最后出现在废弃轨道环。搜救可能带回幸存者，也可能只找回一船残骸。',
    ttsText: '紧急航路调度：旧货船在废弃轨道失联。选一组织搜救，消耗五十能源，人口增加三十五；选二回收残骸，获得五十五合金，稳定减二。',
    voice: TTS_VOICES.admin,
    alarm: true,
    options: [
      {
        label: '组织搜救',
        preview: '能源 -50 / 人口 +35',
        voiceKeywords: ['选一', '第一个', '搜救', '救人'],
        effects: { resources: { energy: -50, population: 35 } },
      },
      {
        label: '回收残骸',
        preview: '合金 +55 / 稳定 -2',
        voiceKeywords: ['选二', '第二个', '回收', '残骸'],
        effects: { resources: { alloy: 55 }, stability: -2 },
      },
    ],
  },
  {
    id: 'hyper-signal-capsule',
    source: '海帕科研船队',
    title: '漂流实验舱发回信号',
    shortBody: '失联实验舱上线，海帕请求归档数据，陆巡提议当场拆解。',
    body: '失联实验舱重新上线。海帕科技希望完整回收数据，陆巡航运则提出可以当场拆解。',
    ttsText: '海帕科研船队来信：漂流实验舱发回信号。选一归档数据，消耗三十五能源，科研加二十，海帕好感加四；选二拆解实验舱，获得三十五合金，稳定减二，陆巡加二，海帕减二。',
    voice: TTS_VOICES.starCore,
    options: [
      {
        label: '归档实验数据',
        preview: '能源 -35 / 科研值 +20 / 海帕 +4',
        voiceKeywords: ['选一', '第一个', '归档', '数据'],
        effects: { resources: { energy: -35 }, research: 20, relation: { starCore: 4 } },
      },
      {
        label: '拆解实验舱',
        preview: '合金 +35 / 稳定 -2 / 海帕 -2 / 陆巡 +2',
        voiceKeywords: ['选二', '第二个', '拆解'],
        effects: { resources: { alloy: 35 }, stability: -2, relation: { heavyWall: 2, starCore: -2 } },
      },
    ],
  },
  {
    id: 'luxun-convoy-passage',
    source: '陆巡重工',
    title: '运输船队请求护航',
    shortBody: '滤芯运输队请求过境矿区，开放护航或征收通行费？',
    body: '一支运送备用滤芯的船队请求穿过矿区。陆巡重工愿意补充能源，但要求优先安排护航。',
    ttsText: '陆巡重工来信：运输船队请求护航通过矿区。选一开放护航航道，消耗二十五能源，稳定加三，陆巡好感加四；选二征收通行费，获得二十五合金，稳定减二，陆巡减二。',
    voice: TTS_VOICES.heavyWall,
    options: [
      {
        label: '开放护航航道',
        preview: '能源 -25 / 稳定 +3 / 陆巡 +4',
        voiceKeywords: ['选一', '第一个', '开放', '护航'],
        effects: { resources: { energy: -25 }, stability: 3, relation: { heavyWall: 4 } },
      },
      {
        label: '征收通行费',
        preview: '合金 +25 / 稳定 -2 / 陆巡 -2',
        voiceKeywords: ['选二', '第二个', '收费', '通行费'],
        effects: { resources: { alloy: 25 }, stability: -2, relation: { heavyWall: -2 } },
      },
    ],
  },
];

export const TICKER_TEMPLATES = [
  {
    id: 'supply-early',
    kind: 'good',
    text: '补给抵达，能源增加',
    effect: { resource: 'energy', requested: 6, cappedAtOnePercent: true },
  },
  {
    id: 'rationing',
    kind: 'warning',
    text: '临时配给，人口下降',
    effect: { resource: 'population', requested: -4, cappedAtOnePercent: true },
  },
  {
    id: 'debris-cleared',
    kind: 'good',
    text: '碎片清理，合金增加',
    effect: { resource: 'alloy', requested: 5, cappedAtOnePercent: false },
  },
  {
    id: 'mirror-weather',
    kind: 'plain',
    text: '月镜港发布气象警告',
    effect: null,
  },
  {
    id: 'relay-noise',
    kind: 'plain',
    text: '深空中继短暂失稳',
    effect: null,
  },
  {
    id: 'armor-alloy',
    kind: 'good',
    text: '旧装甲回炉，合金增加',
    effect: { resource: 'alloy', requested: 4, cappedAtOnePercent: false },
  },
  {
    id: 'power-draw',
    kind: 'warning',
    text: '殖民区用电短时上升',
    effect: { resource: 'energy', requested: -5, cappedAtOnePercent: true },
  },
  {
    id: 'research-transfer',
    kind: 'good',
    text: '实验成果通过异地校验',
    effect: { research: 2 },
  },
  {
    id: 'stability-recovery',
    kind: 'good',
    text: '殖民区秩序回升',
    effect: { stability: 2 },
  },
  {
    id: 'archive-sync',
    kind: 'plain',
    text: '旧殖民档案完成异地校验',
    effect: null,
  },
  {
    id: 'route-lamps',
    kind: 'plain',
    text: '旧航路信标重新点亮',
    effect: null,
  },
];

export const RESOURCE_LABELS = {
  population: '人口',
  energy: '能源',
  alloy: '合金',
  ships: '舰船',
};

export const RESOURCE_SHORT_LABELS = {
  population: '人',
  energy: '能',
  alloy: '合',
  ships: '舰',
};

export const MAINTENANCE_OVERDUE_TTS = '警告：维持资源不足，建造与维修已锁定。';
export const CAMPAIGN_COMPLETE_TTS = '全部十颗行星已接管，英仙座远征任务达成。';

export function formatExpeditionDepartureTts(targetName, seconds) {
  return `舰队已向${targetName}出征，预计${seconds}秒抵达。`;
}

export function formatBattleResultTts(result, completed = false) {
  if (!result) return '';
  if (completed && result.won) {
    return CAMPAIGN_COMPLETE_TTS;
  }
  if (result.kind === 'colonize') {
    return result.won
      ? `${result.targetName}殖民成功，损耗${result.lostShips}舰。`
      : `${result.targetName}强行殖民失败，舰队撤回，战损${result.lostShips}舰。`;
  }
  if (result.outcomeType === 'great-victory') {
    return `抵达${result.targetName}，大胜接管，战损${result.lostShips}舰。`;
  }
  if (result.won) {
    return `抵达${result.targetName}，${result.title}占领，战损${result.lostShips}舰。`;
  }
  return `${result.targetName}远征${result.title}，舰队撤回，战损${result.lostShips}舰。`;
}
