// 面板、入口、样稿与引导共用标题、设置键和搜索结果。
const GUIDE_TEXT = /* @guide-copy */{};
// 酒馆在 document 上把方向键当成切换回复。只阻止面板里的按键冒泡，保留输入与按键默认行为。
function panelKeys(e) {
  if (e.key?.startsWith('Arrow') || e.key === 'Enter' || e.key === 'Escape') e.stopPropagation();
}
// 每项是 [名字, 一句人话, 展开后多讲两句]。第三句可以没有。
const PANEL_TEXT = /* @interface */{};
const titleOf = key => PANEL_TEXT[key][0];
const hintOf = key => PANEL_TEXT[key][1];
const moreOf = key => PANEL_TEXT[key]?.[2] || '';
for (const rx of REGEX_DEFS) {
  rx.copy = 'rx' + rx.id.slice(-3);
  rx.label = titleOf(rx.copy); rx.desc = hintOf(rx.copy);
}
const option = (id, copy) => ({ id, copy, label: titleOf(copy), desc: hintOf(copy) });
const AGENCY_ITEMS = [option('hemini_agency_strict', 'strict'), option('hemini_agency_semi', 'semi'), option('hemini_agency_full', 'full')];
const PACE_ITEMS = [option('hemini_pace_very_slow', 'verySlow'), option('hemini_pace_slow', 'slow'),
  option('hemini_pace_normal', 'normal'), option('hemini_pace_fast', 'fast')];
// 默认不指定文风，由角色卡和「现代白话」定调；选过别的，也能随时选回来
const STYLE_ITEMS = [option('none', 'styleOff'), option('style_1_bright_shuangwen', 'style1'), option('style_2_light_novel', 'style2'),
  option('style_3_witty_slice', 'style3'), option('style_4_ambiguous_tension', 'style4'), option('style_5_punchy_webnovel', 'style5')];
const CRAFT_ITEMS = [option('hemini_word_count_2000', 'words'), option('hemini_high_dialogue', 'dialogue'),
  option('craft_anti_cliche_kinematics', 'natural'), option('hemini_modern_diction', 'diction'),
  option('craft_character_stance_speech', 'persona'), option('hemini_anti_ceo', 'antiCeo')];
const MIND_MODES = [option('off','mindOff'), option('end','mindEnd'), option('inline','mindInline'), option('veil','mindVeil')];
const POV_MODES = [option('off','follow'), option('first','first'), option('second','second'), option('third','third'), option('director','director')];
// 双语写作：四种外语各有长处和短处，选的时候一起写出来
const LANGS = ['en', 'ja', 'fr', 'ko'];
const LANG_MODES = [option('off','langOff'), { ...option('en','langEn'), pros: '动词和空间关系准确，情绪不直说，古文腔最少。', cons: '容易留下过多的“他的、她的”和句末反问。', fit: '都市、悬疑、科幻、动作与谈判' },
  { ...option('ja','langJa'), pros: '光线、天气和小物件写得细，情感含蓄。', cons: '容易带出译制腔和“轻轻、微微”，冲突场面偏软。', fit: '日常、校园、暧昧、慢热剧情' },
  { ...option('fr','langFr'), pros: '画面精准，适合成年人之间的分寸与机锋。', cons: '长句较多，容易偏文艺；轻量模型的法语不够稳定。', fit: '成人情感、复古、谍战、心理戏' },
  { ...option('ko','langKo'), pros: '口语弹性强，斗嘴和拉扯自然，几乎没有古文腔。', cons: '容易带出韩剧式感叹和称呼；轻量模型的韩语不够稳定。', fit: '都市、职场、欢喜冤家、轻喜剧' }];
const DRAFT_SHOW = [option('hide','draftHide'), option('fold','draftFold'), option('open','draftOpen')];
const getLang = p => LANGS.find(k => p['hemini_bilingual_' + k]) || 'off';
function setLang(p, v) { for (const k of LANGS) p['hemini_bilingual_' + k] = k === v; p.hemini_bilingual_base = LANGS.includes(v); }
const rxOf = n => REGEX_DEFS.find(x => x.id.endsWith(n))?.id;
const getDraftShow = r => r[rxOf('021')] ? 'fold' : r[rxOf('023')] ? 'open' : 'hide';
// 人物头像：词条让模型在段首标出是谁在说，正则把标记换成头像。关掉以后，旧回复里的标记也不再发给模型
function setFaces(p, r, on) { p.addon_speaker_mark = on; r[rxOf('025')] = on; r[rxOf('026')] = true; r[rxOf('027')] = !on; }
function setDraftShow(r, v) { r[rxOf('021')] = v === 'fold'; r[rxOf('023')] = v === 'open'; r[rxOf('022')] = v === 'hide'; r[rxOf('024')] = v !== 'open'; }
// 导演视角：故事里没有玩家扮演的角色。代笔、复述、双视角和玩家人设都以“玩家是主角”为前提，和它冲突，所以一起停；换回来时恢复原样
const DIRECTOR_OFF = [...AGENCY_ITEMS.map(x => x.id), 'hemini_echo_player', 'hemini_pov_dual', 'personaDescription'], BEFORE_DIRECTOR = 'hemini-before-director-v1';
const isDirector = p => !!p.hemini_pov_director;
function setDirector(p, on) {
  if (on === isDirector(p)) return;
  if (on) { try { W.localStorage.setItem(BEFORE_DIRECTOR, JSON.stringify(Object.fromEntries(DIRECTOR_OFF.map(k => [k, !!p[k]])))); } catch { } for (const k of DIRECTOR_OFF) p[k] = false; }
  else { let v = null; try { v = JSON.parse(W.localStorage.getItem(BEFORE_DIRECTOR)); } catch { } v ||= { hemini_echo_player: true, personaDescription: true }; for (const k of DIRECTOR_OFF) p[k] = !!v[k]; if (!AGENCY_ITEMS.some(x => p[x.id])) p.hemini_agency_semi = true; }
  p.hemini_pov_director = p.hemini_pov_director_tail = on;
}
const LEVEL_ITEMS = [option('0','int0'), option('1','int1'), option('2','int2'), option('3','int3')];
const SLATE_SHOW = [option('fold','slateFold'), option('hide','slateHide')];

const SCHEMES = [
  {
    key: 'recommended', copy: 'recommended', label: titleOf('recommended'), desc: hintOf('recommended'),
    patch: {
      hemini_agency_strict: false,
      hemini_agency_semi: true,
      hemini_agency_full: false,
      hemini_echo_player: true,
      hemini_pace_very_slow: false,
      hemini_pace_slow: false,
      hemini_pace_normal: true,
      hemini_pace_fast: false,
      hemini_word_count_2000: true,
      hemini_high_dialogue: true,
      craft_anti_cliche_kinematics: true,
      hemini_modern_diction: true,
      craft_character_stance_speech: true,
      hemini_anti_ceo: true,
      style_1_bright_shuangwen: false,
      style_2_light_novel: false,
      style_3_witty_slice: false,
      style_4_ambiguous_tension: false,
      style_5_punchy_webnovel: false,
      hemini_r18_base: false,
      hemini_r18_gear_1_slow: false,
      hemini_r18_gear_2_conquest: false,
      hemini_r18_gear_3_wild: false,
      hemini_r18_bdsm: false,
      hemini_slate_cot: true,
    },
  },
  {
    key: 'hardcore', copy: 'hardcore', label: titleOf('hardcore'), desc: hintOf('hardcore'),
    patch: {
      hemini_agency_strict: true,
      hemini_agency_semi: false,
      hemini_agency_full: false,
      hemini_echo_player: false,
      hemini_slate_cot: true,
    },
  },
  {
    key: 'fast', copy: 'short', label: titleOf('short'), desc: hintOf('short'),
    patch: {
      hemini_slate_cot: false,
    },
  },
  {
    key: 'intimate', copy: 'closePair', label: titleOf('closePair'), desc: hintOf('closePair'),
    patch: {
      hemini_pace_very_slow: false,
      hemini_pace_slow: true,
      hemini_pace_normal: false,
      hemini_pace_fast: false,
      style_1_bright_shuangwen: false,
      style_2_light_novel: false,
      style_3_witty_slice: false,
      style_4_ambiguous_tension: true,
      style_5_punchy_webnovel: false,
      hemini_r18_base: true,
      hemini_r18_gear_1_slow: true,
      hemini_r18_gear_2_conquest: false,
      hemini_r18_gear_3_wild: false,
      hemini_r18_bdsm: false,
      hemini_slate_cot: true,
    },
  },
];

// 五间屋子，按“想干什么”分。最常动的全在第一间，一屏看完，不用翻。
const TABS = ['write', 'reader', 'memory', 'engine', 'wake'].map(key => ({ key, icon: { write: 'style', wake: 'gear' }[key] || key, label: titleOf(key), title: hintOf(key), sample: key === 'write' || key === 'reader' }));
// 老名字还有别处在用，认得就行
const roomOf = key => ({ narrative: 'write', style: 'write' })[key] || key;

const ICON_PATHS = {
  edit: 'M6 26L7.6 19.6L21.4 5.8L26.2 10.6L12.4 24.4ZM18.4 8.8L23.2 13.6',
  trash: 'M6.5 9H25.5M12 9V5.5H20V9M8.8 9L10 26.5H22L23.2 9M13.6 13.6V22M18.4 13.6V22',
  narrative: 'M16 1 19 12 31 16 19 19 16 31 13 19 1 16 13 12Z M16 7V24 M7 16H25',
  style: 'M16 28Q9 23 2 25V6Q10 4 16 10 22 4 30 6V25Q23 23 16 28V10 M6 12 12 14 M20 14 26 12',
  reader: 'M5 4H27V28H5Z M10 10H22 M10 15H22 M10 20H17 M5 24H27',
  memory: 'M4 9H28V28H4Z M2 4H30V9H2Z M12 14H20 M10 22H22',
  guide: 'M16 3.5A12.5 12.5 0 1 0 16.01 3.5Z M21 11 18.2 18.2 11 21 13.8 13.8Z',
  engine: 'M8 8H24V24H8Z M13 13H19V19H13Z M12 8V3 M20 8V3 M12 29V24 M20 29V24 M8 12H3 M8 20H3 M29 12H24 M29 20H24',
  gear: 'M16 7A9 9 0 1 0 16.01 7 M16 12A4 4 0 1 0 16.01 12 M16 3V7 M16 25V29 M3 16H7 M25 16H29 M6 6 9 9 M23 23 26 26 M6 26 9 23 M23 9 26 6',
  heart: 'M16 27C10 22 4 17 4 11A6 6 0 0 1 16 9A6 6 0 0 1 28 11C28 17 22 22 16 27Z',
  mend: 'M16 3 28 8V16C28 23 22 27 16 30C10 27 4 23 4 16V8Z M11 16 15 20 22 12',
  door: 'M5 8H15V4H27V28H15V24H5 M3 16H21 M16 11L21 16 16 21',
  wand: 'M4 28L20 12 16 8 1 24Z M12 12L16 16 M25 2V12 M20 7H30 M8 1V7 M5 4H11 M24 18V26 M20 22H28',
  bar: 'M3 5H29V26H3Z M3 17H29 M8 21H13 M22 21H25',
  float: 'M4 4H24V9 M24 23V28H4Z M20 11H30V21H20Z M25 13V19 M22 16H28',
  top: 'M3 16H29V26H3Z M4 10H12 M20 10H28 M13 10L16 7 19 10 16 13Z M8 21H14',
  find: 'M23 14A9 9 0 1 1 5 14A9 9 0 1 1 23 14 M21 21L29 29',
  undo: 'M11 6 4 13 11 20 M4 13H20A8 8 0 0 1 20 29H12',
  check: 'M6 16 13 23 26 9',
  chevron: 'M7 12 16 21 25 12',
  // 选项前面的小图：谁来演、从哪儿看
  pStrict: 'M16 5A5 5 0 1 0 16.01 5 M5 28C5 20 10 17 16 17S27 20 27 28', pSemi: 'M16 5A5 5 0 1 0 16.01 5 M5 28C5 20 10 17 16 17S27 20 27 28 M9 28C9 22 12 20 16 20', pFull: 'M16 5A5 5 0 1 0 16.01 5 M5 28C5 20 10 17 16 17S27 20 27 28Z M11 23H21',
  vFollow: 'M7 4H25V28H7Z M12 10H20 M12 15H20 M12 20H17', vFirst: 'M2 16Q16 4 30 16Q16 28 2 16Z M16 11.5A4.5 4.5 0 1 0 16.01 11.5', vSecond: 'M4 6H28V22H16L9 28V22H4Z M11 14H21', vThird: 'M3 10H21V24H3Z M21 15L29 11V23L21 19',
  sClock: 'M16 5A11 11 0 1 0 16.01 5 M16 10V16L20 19', sList: 'M5 8H27 M5 14H27 M5 20H20 M5 26H15', sText: 'M6 6H26 M16 6V27 M11 27H21', sMind: 'M9 22C4 20 3 13 8 11 8 5 17 3 20 8 27 7 30 16 24 19 22 23 15 24 13 21 M10 27A1.6 1.6 0 1 0 10.01 27', sPick: 'M5 6H22V12H5Z M5 19H27V25H5Z M25 9L28 9',
  shop: 'M16 3 27 9.5V22.5L16 29 5 22.5V9.5Z M5 9.5 16 16 27 9.5 M16 16V29 M10.5 6.2 21.5 12.8V17',
  nav: 'M3 5H29V26H3Z M3 13H29 M7 9H7.01 M25 9H25.01 M13 9H19',
  emblem: 'M16 2 28 16 16 30 4 16Z M16 8 22 16 16 24 10 16Z M2 16H8 M24 16H30 M16 2V6 M16 26V30',
};

const TAB_OF_PROMPT = {};
for (const x of [...AGENCY_ITEMS, ...PACE_ITEMS]) TAB_OF_PROMPT[x.id] = 'write';
for (const id of ['hemini_echo_player', 'hemini_pov_first', 'hemini_pov_second', 'hemini_pov_third', 'hemini_pov_dual', 'hemini_pov_director', 'hemini_pov_director_tail', 'personaDescription', 'hemini_bilingual_base', ...LANGS.map(k => 'hemini_bilingual_' + k)]) TAB_OF_PROMPT[id] = 'write';
for (const x of [...CRAFT_ITEMS, ...STYLE_ITEMS]) if (x.id !== 'none') TAB_OF_PROMPT[x.id] = 'write';
for (const id of ['hemini_r18_base', 'hemini_r18_gear_1_slow', 'hemini_r18_gear_2_conquest', 'hemini_r18_gear_3_wild', 'hemini_r18_bdsm']) TAB_OF_PROMPT[id] = 'write';
for (const id of ['hemini_mind_end', 'hemini_mind_inline', 'hemini_mind_veil', 'addon_guided_options', 'addon_scene_clock', 'addon_speaker_mark', 'hemini_slate_cot']) TAB_OF_PROMPT[id] = 'reader';
for (const id of ['hemini_dynamic_guard', 'hemini_cot_full_mode', 'addon_mvu_force']) TAB_OF_PROMPT[id] = 'engine';
TAB_OF_PROMPT.addon_story_summary = 'memory';

// 搜索和「全部功能」共用各项在面板中的位置。写成 组名=键，没有组名的直接摆在页上。
const finderGroups = {
  write: 'schemes agency pace pov dual echo style words dialogue natural diction bilingual draftShow persona antiCeo intimate intBase intChoices intBdsm intPref',
  reader: 'clock slate slateShow mind options faces faceList rx014 bodyFont bodyLine compat native rx016 rx003 rx018 rx013 rx015 rx005 rx019 rx017 rx009 rx010 rx011',
  memory: 'manual auto semantic batch keep long clean scenes brief rx001 rx012 rx002',
  engine: 'effort slateOnly limit retry formatRepair reconnect errorLog receipt temp topP startCue protocol pluginEntry apiConnection mvu context retrieval world worldDelta pluginSplit deepWorld hooks structured keepState echoRadar mindShield prefix stableCache depth isolate protocolReset',
  wake: 'theme tavernLook sound nav bar wand float top account updates autoUpdate rollback packUpdate guide guideBar handbook restore',
};
// 工坊编辑器与安装后的面板共用设置键，不保存易变的行号。
const entryTabs = [...TABS.map(t=>[t.key,t.label]),['hidden','不加入面板']];
function entryPlaces(tab) {
  const keys=(finderGroups[tab] || '').split(' ').filter(k=>PANEL_TEXT[k]);
  return [['last','页尾'],['first','页首'],...keys.flatMap(k=>[['before.'+k,'「'+titleOf(k)+'」前'],['after.'+k,'「'+titleOf(k)+'」后']])];
}
// 从“哪里不对劲”直接找到该改哪一项。
const FIXES = [
  ['模型代替主角发言', 'write', 'agency'], ['剧情推进过快或过慢', 'write', 'pace'], ['回复过长或过短', 'write', 'words'],
  ['角色缺乏主见', 'write', 'persona'], ['角色动辄霸总训话或强压越界', 'write', 'antiCeo'], ['角色偷听前楼心声或变全知', 'engine', 'mindShield'], ['用词重复，八股较多', 'write', 'natural'], ['回复中途中断', 'engine', 'limit'], ['响应时间过长', 'engine', 'effort'],
  ['模型拒绝回答', 'engine', 'retry'], ['时间栏或选项显示为标签代码', 'engine', 'formatRepair'], ['与角色卡自带样式冲突', 'reader', 'compat'], ['角色卡状态栏未更新', 'engine', 'mvu'], ['长对话后遗忘剧情', 'memory', 'auto'], ['向作者反馈问题', 'engine', 'errorLog'],
];
// 引导点名讲过的，和“用到时再看”的。
const RARE_KEYS = new Set(('intBase intChoices intBdsm intPref rx016 rx003 rx018 rx013 rx015 rx005 rx019 rx017 rx009 rx010 rx011 brief rx001 rx012 rx002 temp topP startCue ' +
  'apiConnection context retrieval world worldDelta pluginSplit deepWorld hooks structured keepState echoRadar mindShield prefix stableCache depth isolate protocolReset semantic scenes reconnect').split(' '));
