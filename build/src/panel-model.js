// 七个设置分区共享一份标题和搜索提示，开关仍绑定正式版条目 ID。
const PANEL_TEXT = /* @interface */{};
const titleOf = key => PANEL_TEXT[key][0];
const hintOf = key => PANEL_TEXT[key][1];
for (const rx of REGEX_DEFS) {
  rx.copy = 'rx' + rx.id.slice(-3);
  rx.label = titleOf(rx.copy); rx.desc = hintOf(rx.copy);
}
const option = (id, copy) => ({ id, copy, label: titleOf(copy), desc: hintOf(copy) });
const AGENCY_ITEMS = [option('hemini_agency_strict', 'strict'), option('hemini_agency_semi', 'semi'), option('hemini_agency_full', 'full')];
const PACE_ITEMS = [option('hemini_pace_very_slow', 'verySlow'), option('hemini_pace_slow', 'slow'),
  option('hemini_pace_normal', 'normal'), option('hemini_pace_fast', 'fast')];
const STYLE_ITEMS = [option('style_1_bright_shuangwen', 'style1'), option('style_2_light_novel', 'style2'),
  option('style_3_witty_slice', 'style3'), option('style_4_ambiguous_tension', 'style4'), option('style_5_punchy_webnovel', 'style5')];
const CRAFT_ITEMS = [option('hemini_word_count_2000', 'words'), option('hemini_high_dialogue', 'dialogue'),
  option('craft_anti_cliche_kinematics', 'natural'), option('craft_character_stance_speech', 'persona')];
const MIND_MODES = [option('off','mindOff'), option('end','mindEnd'), option('inline','mindInline'), option('veil','mindVeil')];
const POV_MODES = [option('off','follow'), option('first','first'), option('second','second'), option('third','third')];

const SCHEMES = [
  {
    key: 'recommended', label: titleOf('recommended'), desc: hintOf('recommended'),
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
      craft_character_stance_speech: true,
      style_1_bright_shuangwen: true,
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
    key: 'hardcore', label: titleOf('hardcore'), desc: hintOf('hardcore'),
    patch: {
      hemini_agency_strict: true,
      hemini_agency_semi: false,
      hemini_agency_full: false,
      hemini_echo_player: false,
      hemini_slate_cot: true,
    },
  },
  {
    key: 'fast', label: titleOf('short'), desc: hintOf('short'),
    patch: {
      hemini_slate_cot: false,
    },
  },
  {
    key: 'intimate', label: titleOf('closePair'), desc: hintOf('closePair'),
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

const TABS = ['narrative', 'style', 'intimate', 'memory', 'reader', 'engine', 'tools']
  .map(key => ({ key, label: titleOf(key), title: hintOf(key), icon: key }));

const ICON_PATHS = {
  reader: 'M4 6H28V26H4Z M9 11H23 M9 16H21 M9 21H17',
  memory: 'M4 9H28V28H4Z M2 4H30V9H2Z M12 14H20 M10 22H22',
  find: 'M23 14A9 9 0 1 1 5 14A9 9 0 1 1 23 14 M21 21L29 29',
  narrative: 'M16 1 19 12 31 16 19 19 16 31 13 19 1 16 13 12Z M16 7V24 M7 16H25',
  style: 'M16 28Q9 23 2 25V6Q10 4 16 10 22 4 30 6V25Q23 23 16 28V10 M6 12 12 14 M20 14 26 12',
  engine: 'M2 16Q16 5 30 16Q16 27 2 16Z M16 11A5 5 0 1 0 16.01 11Z M16 14A2 2 0 1 0 16.01 14Z',
  intimate: 'M16 27C10 22 4 17 4 11A6 6 0 0 1 16 9A6 6 0 0 1 28 11C28 17 22 22 16 27Z',
  tools: 'M16 7A9 9 0 1 0 16.01 7 M16 12A4 4 0 1 0 16.01 12 M16 3V7 M16 25V29 M3 16H7 M25 16H29 M6 6 9 9 M23 23 26 26 M6 26 9 23 M23 9 26 6',
  check: 'M6 16 13 23 26 9',
  emblem: 'M16 2 28 16 16 30 4 16Z M16 8 22 16 16 24 10 16Z M2 16H8 M24 16H30 M16 2V6 M16 26V30',
};

const TAB_OF_PROMPT = {};
for (const x of AGENCY_ITEMS) TAB_OF_PROMPT[x.id] = 'narrative';
for (const x of PACE_ITEMS) TAB_OF_PROMPT[x.id] = 'narrative';
TAB_OF_PROMPT.hemini_echo_player = 'narrative';
TAB_OF_PROMPT.hemini_pov_first = 'narrative';
TAB_OF_PROMPT.hemini_pov_second = 'narrative';
TAB_OF_PROMPT.hemini_pov_third = 'narrative';
TAB_OF_PROMPT.hemini_pov_dual = 'narrative';
TAB_OF_PROMPT.hemini_mind_end = 'reader';
TAB_OF_PROMPT.hemini_mind_inline = 'reader';
TAB_OF_PROMPT.hemini_mind_veil = 'reader';
TAB_OF_PROMPT.addon_guided_options = 'reader';
for (const x of CRAFT_ITEMS) TAB_OF_PROMPT[x.id] = 'style';
for (const x of STYLE_ITEMS) TAB_OF_PROMPT[x.id] = 'style';
for (const id of ['hemini_slate_cot', 'hemini_dynamic_guard']) TAB_OF_PROMPT[id] = 'engine';
for (const id of ['hemini_r18_base', 'hemini_r18_gear_1_slow', 'hemini_r18_gear_2_conquest', 'hemini_r18_gear_3_wild', 'hemini_r18_bdsm']) TAB_OF_PROMPT[id] = 'intimate';
TAB_OF_PROMPT.addon_story_summary = 'memory';
TAB_OF_PROMPT.addon_mvu_force = 'tools';
TAB_OF_PROMPT.addon_scene_clock = 'reader';
TAB_OF_PROMPT.hemini_cot_full_mode = 'engine';
