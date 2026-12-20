import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// 同时校验文字、条目属性、开关和两组编排。仅更新本次人工确认的三条原文。
const fingerprint = p => createHash('sha256').update(JSON.stringify([p.prompts, p.prompt_order])).digest('hex');
const approved = 'ff8454571c7d1cac8a4bda6ffa11976ed6c1d332ff8235f4b13a0ab80a948f97';
const previous = '5490dc3fb7dbdf8ecd2edd3571bcc089b7fca74e937788e9c3e9becb97e67669';
const revisions = ['craft_anti_cliche_kinematics', 'hemini_slate_cot', 'hemini_r18_gear_3_wild'];

export const matchesApprovedPrompts = preset => preset.prompts.length === 44 && fingerprint(preset) === approved;

export function verifyPromptChanges(before, after) {
  assert.equal(fingerprint(before), previous, '旧提示词基线已改变');
  assert(matchesApprovedPrompts(after), '新版提示词或编排与已审核版本不符');
  assert.deepEqual(after.prompt_order, before.prompt_order, '开关或编排变化');
  const expected = structuredClone(before.prompts);
  for (const id of revisions) {
    const original = expected.find(p => p.identifier === id);
    const next = after.prompts.find(p => p.identifier === id);
    assert.notEqual(next.content, original.content, id + ' 未更新');
    original.content = next.content;
  }
  assert.deepEqual(after.prompts, expected, '三处文本外存在未审核的提示词变化');
}
