export const CONTENT_VERSION = 2;

export const TTS_VOICES = Object.freeze({
  default: 'Chinese (Mandarin)_News_Anchor',
  admin: 'Chinese (Mandarin)_News_Anchor',
  secretary: 'female-tianmei',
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

export const TUTORIAL_SLIDES = Object.freeze([
  Object.freeze({
    id: 'background',
    index: 0,
    code: '01/07',
    title: '游戏背景',
    image: '/assets/tutorial/slide-01.png',
    voice: TTS_VOICES.secretary,
    ttsText: '舰长，欢迎登上英仙座远征舰桥。故乡航线已沉寂，我们将从一颗边缘殖民星起步，在海帕科技与陆巡重工之间经营殖民、壮大舰队，最终接管全部十颗行星。',
  }),
  Object.freeze({
    id: 'controls',
    index: 1,
    code: '02/07',
    title: '三种操作模式',
    image: '/assets/tutorial/slide-02.png',
    voice: TTS_VOICES.secretary,
    ttsText: '舰桥支持三种操作模式。默认镜腿操控，上下滑切焦点、单击确认、双击返回。也可以切换为视线控制，转头瞄准目标停留一圈即可确认。语音指令在两种模式下都能随时唤醒直达，完整的语音指令列表可在系统菜单随时重查。现在可以在下方直接选择您习惯的操作方式。',
  }),
  Object.freeze({
    id: 'zone-left',
    index: 2,
    code: '03/07',
    title: '区域一：左舷总览',
    image: '/assets/tutorial/slide-03.png',
    voice: TTS_VOICES.secretary,
    ttsText: '接下来介绍舰桥各区域用途。首先是左舷总览，负责殖民内政与情报。这里查看己方行星每十秒自动入库的产出与日常维持，也是殖民邮件入口，处理来信抉择会直接影响资源、稳定度与两大阵营好感。',
  }),
  Object.freeze({
    id: 'zone-center',
    index: 3,
    code: '04/07',
    title: '区域二：中枢星盘',
    image: '/assets/tutorial/slide-04.png',
    voice: TTS_VOICES.secretary,
    ttsText: '第二处是中枢星盘，也是战略指挥核心，汇总占领进度、可用舰船与下一目标。展开全息星域即可切换近域与深空星区，侦察全部十颗行星，并直接下达殖民或轨道远征命令。',
  }),
  Object.freeze({
    id: 'zone-right',
    index: 4,
    code: '05/07',
    title: '区域三：右舷舰队',
    image: '/assets/tutorial/slide-05.png',
    voice: TTS_VOICES.secretary,
    ttsText: '第三处是右舷舰队，掌管造船、维修与后勤贸易。持续注视建造或维修可快速补齐战力，高科研行星会降低造船开销。资源失衡时，可进入阵营贸易按好感折扣置换紧缺物资。',
  }),
  Object.freeze({
    id: 'zone-canopy',
    index: 5,
    code: '06/07',
    title: '区域四：顶舱中控',
    image: '/assets/tutorial/slide-06.png',
    voice: TTS_VOICES.secretary,
    ttsText: '第四处是上舷顶舱中控区。左侧进入系统菜单，可切换操控模式、播报档位，并随时重新查看语音指令列表与新手教程。右侧触发语音指令，舰队远征在途时会自动变为航行详情入口。',
  }),
  Object.freeze({
    id: 'farewell',
    index: 6,
    code: '07/07',
    title: '远征启航',
    image: '/assets/tutorial/slide-07.png',
    voice: TTS_VOICES.secretary,
    ttsText: '全舰系统自检完毕！请先选定第一座殖民地作为起航据点，随后即可环视全息舰桥展开征途。愿星轨为您指引航向，祝舰长一路顺风！',
  }),
]);

export const VOICE_COMMAND_PAGES = Object.freeze([
  Object.freeze({
    id: 'nav',
    title: '舰桥与界面导航',
    kicker: '第 1/3 页 · 导航类',
    items: Object.freeze([
      Object.freeze({ cmd: '控制台 / 主界面', desc: '返回全息舰桥总控台' }),
      Object.freeze({ cmd: '左舷 / 看资源', desc: '展开左舷殖民总览' }),
      Object.freeze({ cmd: '中枢 / 回舰桥', desc: '展开中枢星域指挥' }),
      Object.freeze({ cmd: '右舷 / 舰队', desc: '展开右舷舰队贸易' }),
      Object.freeze({ cmd: '星图 / 展开星域', desc: '打开双星区全息星图' }),
      Object.freeze({ cmd: '邮件 / 贸易 / 设置', desc: '直达邮箱、贸易或菜单' }),
    ]),
  }),
  Object.freeze({
    id: 'strategy',
    title: '星域、殖民与远征',
    kicker: '第 2/3 页 · 战略类',
    items: Object.freeze([
      Object.freeze({ cmd: '定位 + 行星名', desc: '星图聚焦目标（如定位月镜）' }),
      Object.freeze({ cmd: '下一目标 / 推荐目标', desc: '定位当前推荐推进行星' }),
      Object.freeze({ cmd: '殖民 + 行星名', desc: '前往或确认殖民无主星' }),
      Object.freeze({ cmd: '攻击 / 进攻 + 星名', desc: '配置敌对行星远征出击' }),
      Object.freeze({ cmd: '加十 / 减十 / 拉满', desc: '调整远征投入舰船数量' }),
      Object.freeze({ cmd: '确认远征 / 开始远征', desc: '立即派出远征舰队' }),
    ]),
  }),
  Object.freeze({
    id: 'system',
    title: '舰队、邮件与系统',
    kicker: '第 3/3 页 · 控制类',
    items: Object.freeze([
      Object.freeze({ cmd: '建造 / 维修', desc: '建造 20 舰或维修 10 舰' }),
      Object.freeze({ cmd: '领取 / 收获', desc: '结算待入库行星产出' }),
      Object.freeze({ cmd: '朗读 / 停止朗读', desc: '播报当前邮件或立刻静音' }),
      Object.freeze({ cmd: '选一 / 选二 / 关键词', desc: '直接执行邮件事件选项' }),
      Object.freeze({ cmd: '镜腿/视线 / 校准 / 教程', desc: '切模式、校准准星或重看教程' }),
      Object.freeze({ cmd: '返回 / 下一张 / 跳过', desc: '返回上级或切换/跳过教程' }),
    ]),
  }),
]);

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
