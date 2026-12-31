import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// 双语写作和导演视角：新增、默认关闭，正文单独放在一个文件里（由 Gemini 定稿，两轮盲测）
const modes = JSON.parse(readFileSync(new URL('../src/writing-modes.json', import.meta.url), 'utf8'));

// 同时校验文字、条目属性、开关和两组编排。仅允许本次人工确认的文字修订与默认关闭的双视角条目。
const fingerprint = p => createHash('sha256').update(JSON.stringify([p.prompts, p.prompt_order])).digest('hex');
const approved = '11193955fcea99d58cbc80adec7904ac7361be4179b9613e397a8ef994571a8b';
// 对白标记：人物头像靠它认人，新增、默认打开，跟在时间栏那一条后面（由 Gemini 定稿，六组盲评不影响文笔）
const mark = { id: 'addon_speaker_mark', after: 'addon_scene_clock', text: readFileSync(new URL('../src/say-prompt.txt', import.meta.url), 'utf8').trim() };
const previous = '5490dc3fb7dbdf8ecd2edd3571bcc089b7fca74e937788e9c3e9becb97e67669';
const revisions = [
  'main',
  'craft_character_stance_speech',
  'hemini_word_count_2000',
  'hemini_agency_semi',
  'hemini_agency_full',
  'hemini_echo_player',
  'hemini_pace_normal',
  'hemini_pace_fast',
  'hemini_high_dialogue',
  'craft_anti_cliche_kinematics',
  'style_1_bright_shuangwen',
  'style_4_ambiguous_tension',
  'addon_guided_options',
  'addon_scene_clock',
  'hemini_mind_inline',
  'hemini_mind_veil',
  'hemini_slate_cot',
  'hemini_r18_gear_3_wild',
  'addon_mvu_force',
];

export const matchesApprovedPrompts = preset => preset.prompts.length === 48 + modes.length && fingerprint(preset) === approved;

export function verifyPromptChanges(before, after) {
  assert.equal(fingerprint(before), previous, '旧提示词基线已改变');
  assert(matchesApprovedPrompts(after), '新版提示词或编排与已审核版本不符');
  const expectedOrder = structuredClone(before.prompt_order);
  for (const po of expectedOrder) {
    const idx = po.order.findIndex(x => x.identifier === 'hemini_pov_third');
    assert(idx >= 0, '旧编排中找不到第三人称视角条目');
    po.order.splice(idx + 1, 0, { identifier: 'hemini_pov_dual', enabled: false });
    const word = po.order.findIndex(x => x.identifier === 'hemini_word_count_2000');
    assert(word >= 0);
    const [rule] = po.order.splice(word,1);
    const guard = po.order.findIndex(x => x.identifier === 'hemini_dynamic_guard');
    assert(guard >= 0);
    po.order.splice(guard,0,rule);
    const antiI = po.order.findIndex(x => x.identifier === 'craft_anti_cliche_kinematics');
    assert(antiI >= 0, '旧编排中找不到自然文笔条目');
    po.order.splice(antiI + 1, 0,
      { identifier: 'hemini_modern_diction', enabled: true },
      { identifier: 'hemini_anti_ceo', enabled: true });
    const s1 = po.order.find(x => x.identifier === 'style_1_bright_shuangwen');
    if (s1) s1.enabled = false;
    for (const x of modes) { const i = po.order.findIndex(p => p.identifier === x.after); assert(i >= 0, x.id + ' 找不到前一条'); po.order.splice(i + 1, 0, { identifier: x.id, enabled: false }); }
    { const i = po.order.findIndex(p => p.identifier === mark.after); assert(i >= 0, '找不到时间栏条目'); po.order.splice(i + 1, 0, { identifier: mark.id, enabled: true }); }
  }
  assert.deepEqual(after.prompt_order, expectedOrder, '除新增默认关闭的双视角外，开关或编排发生变化');
  const expectedPrompts = structuredClone(before.prompts);
  const dual = after.prompts.find(p => p.identifier === 'hemini_pov_dual');
  assert(dual && dual.enabled === false, '缺少默认关闭的双视角条目');
  const pov3Idx = expectedPrompts.findIndex(p => p.identifier === 'hemini_pov_third');
  expectedPrompts.splice(pov3Idx + 1, 0, dual);
  const diction = after.prompts.find(p => p.identifier === 'hemini_modern_diction');
  assert(diction && diction.enabled === true, '缺少默认开启的现代白话条目');
  const antiCeo = after.prompts.find(p => p.identifier === 'hemini_anti_ceo');
  assert(antiCeo && antiCeo.enabled === true, '缺少默认开启的防霸总化条目');
  const antiIdx = expectedPrompts.findIndex(p => p.identifier === 'craft_anti_cliche_kinematics');
  expectedPrompts.splice(antiIdx + 1, 0, diction, antiCeo);
  const s1p = expectedPrompts.find(p => p.identifier === 'style_1_bright_shuangwen');
  if (s1p) s1p.enabled = false;
  for (const x of modes) { const p = after.prompts.find(p => p.identifier === x.id); assert(p && p.enabled === false && p.content === x.content, x.id + ' 与源文件不符或默认开着'); expectedPrompts.splice(expectedPrompts.findIndex(p => p.identifier === x.after) + 1, 0, p); }
  { const p = after.prompts.find(p => p.identifier === mark.id); assert(p && p.content.trim() === mark.text, '对白标记和源文件不符'); expectedPrompts.splice(expectedPrompts.findIndex(p => p.identifier === mark.after) + 1, 0, p); }
  for (const id of revisions) {
    const original = expectedPrompts.find(p => p.identifier === id);
    const next = after.prompts.find(p => p.identifier === id);
    assert.notEqual(next.content, original.content, id + ' 未更新');
    original.content = next.content;
  }
  assert.deepEqual(after.prompts, expectedPrompts, '已审核修订与双视角之外存在未审核的提示词变化');
}
