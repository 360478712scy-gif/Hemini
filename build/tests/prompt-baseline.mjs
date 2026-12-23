import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// 同时校验文字、条目属性、开关和两组编排。仅允许本次人工确认的文字修订与默认关闭的双视角条目。
const fingerprint = p => createHash('sha256').update(JSON.stringify([p.prompts, p.prompt_order])).digest('hex');
const approved = '4ac213be1ec4ecf54736ffb61411645e9abf56067e8e34547eeaf74ef303943d';
const previous = '5490dc3fb7dbdf8ecd2edd3571bcc089b7fca74e937788e9c3e9becb97e67669';
const revisions = [
  'main',
  'craft_character_stance_speech',
  'hemini_word_count_2000',
  'craft_anti_cliche_kinematics',
  'style_1_bright_shuangwen',
  'hemini_slate_cot',
  'hemini_r18_gear_3_wild',
  'addon_mvu_force',
];

export const matchesApprovedPrompts = preset => preset.prompts.length === 45 && fingerprint(preset) === approved;

export function verifyPromptChanges(before, after) {
  assert.equal(fingerprint(before), previous, '旧提示词基线已改变');
  assert(matchesApprovedPrompts(after), '新版提示词或编排与已审核版本不符');
  const expectedOrder = structuredClone(before.prompt_order);
  for (const po of expectedOrder) {
    const idx = po.order.findIndex(x => x.identifier === 'hemini_pov_third');
    assert(idx >= 0, '旧编排中找不到第三人称视角条目');
    po.order.splice(idx + 1, 0, { identifier: 'hemini_pov_dual', enabled: false });
  }
  assert.deepEqual(after.prompt_order, expectedOrder, '除新增默认关闭的双视角外，开关或编排发生变化');
  const expectedPrompts = structuredClone(before.prompts);
  const dual = after.prompts.find(p => p.identifier === 'hemini_pov_dual');
  assert(dual && dual.enabled === false, '缺少默认关闭的双视角条目');
  const pov3Idx = expectedPrompts.findIndex(p => p.identifier === 'hemini_pov_third');
  expectedPrompts.splice(pov3Idx + 1, 0, dual);
  for (const id of revisions) {
    const original = expectedPrompts.find(p => p.identifier === id);
    const next = after.prompts.find(p => p.identifier === id);
    assert.notEqual(next.content, original.content, id + ' 未更新');
    original.content = next.content;
  }
  assert.deepEqual(after.prompts, expectedPrompts, '已审核修订与双视角之外存在未审核的提示词变化');
}
