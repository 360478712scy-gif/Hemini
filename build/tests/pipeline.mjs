// 多条正则串起来的酒馆显示流程（照 SillyTavern 1.19.0 public/script.js messageFormatting 的顺序）：
//   显示正则（按顺序、按楼层深度筛）→ 自动修 Markdown → 引号包 <q> → Markdown 转 HTML → 样式改写 + 类名前缀
// HTML 净化（DOMPurify）需要浏览器，在预览页里做。结论以真实酒馆为准。

import os from 'node:os';
import path from 'node:path';

process.env.ST_ROOT ??= path.join(os.homedir(), 'Desktop', 'SillyTavern');
const replica = await import('./st-replica.mjs');
export const { loadLibs, regexFromString, fixMarkdown, wrapQuotes, makeHtml, rewriteStyles, prefixClasses } = replica;

/** 照酒馆 runRegexScript：$n 没抓到时替换成空串。 */
export function runOne(script, text) {
  if (!script || script.disabled || !script.findRegex || !text) return text;
  const re = regexFromString(script.findRegex);
  if (!re) return text;
  return text.replace(re, function (match) {
    const args = [...arguments];
    const rep = script.replaceString.replace(/{{match}}/gi, '$0');
    return rep.replaceAll(/\$(\d+)|\$<([^>]+)>/g, (_, num, name) => {
      let m;
      if (num) m = args[Number(num)];
      else if (name) { const g = args[args.length - 1]; m = g && typeof g === 'object' && g[name]; }
      if (!m) return '';
      for (const t of script.trimStrings ?? []) m = m.replaceAll(t, '');
      return m;
    });
  });
}

/** 显示用：只跑 markdownOnly 且放在 AI 输出位置的正则，并按 minDepth / maxDepth 筛。 */
export function runDisplayRegex(scripts, text, depth = 0) {
  let out = text;
  for (const s of scripts) {
    if (!s.markdownOnly || s.disabled || !s.placement.includes(2)) continue;
    if (s.minDepth !== null && s.minDepth >= -1 && depth < s.minDepth) continue;
    if (s.maxDepth !== null && s.maxDepth >= 0 && depth > s.maxDepth) continue;
    out = runOne(s, out);
  }
  return out;
}

/** 发给模型前按宿主来源筛选。默认模拟助手历史，1 是用户输入，5 是世界书。 */
export function runPromptRegex(scripts, text, depth = 0, placement = 2) {
  let out = text;
  for (const s of scripts) {
    if (!s.promptOnly || s.disabled || !s.placement?.includes(placement)) continue;
    if (s.minDepth !== null && s.minDepth >= -1 && depth < s.minDepth) continue;
    if (s.maxDepth !== null && s.maxDepth >= 0 && depth > s.maxDepth) continue;
    out = runOne(s, out);
  }
  return out;
}

export async function render(scripts, text, { depth = 0, disabledIds = [] } = {}) {
  const lib = await loadLibs();
  if (!lib) throw new Error('找不到酒馆自带的 showdown / css-tools，检查 ST_ROOT');
  const list = scripts.map((s) => (disabledIds.includes(s.id) ? { ...s, disabled: true } : s));
  const stages = {};
  stages.regex = runDisplayRegex(list, text, depth);
  stages.fixed = fixMarkdown(stages.regex, true);
  stages.quoted = wrapQuotes(stages.fixed);
  stages.markdown = makeHtml(lib.showdown, stages.quoted);
  const styled = rewriteStyles(lib.css, stages.markdown);
  stages.cssErrors = styled.errors;
  stages.html = prefixClasses(styled.html);
  return stages;
}
