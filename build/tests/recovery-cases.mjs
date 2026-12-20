// 只测试显示层是否误吞已有文字，不评估模型会生成什么。
const clock = '<clock>12:00｜今天｜书房｜晴</clock>';
export const sampleCases = [
  ['<think>过程未写完\n' + clock + '\n真正正文一', '真正正文一', '过程未写完'],
  ['<think>记录还未闭合\n<game>真正正文二</game>', '真正正文二', '记录还未闭合'],
  ['<mind>只有人名</mind>\n真正正文三', '真正正文三', '只有人名'],
  ['<clock>1｜2｜3｜4｜5</clock>真正正文四', '真正正文四', '1｜2｜3｜4｜5'],
  ['真正正文五\n<options>半截选项\n<events>后续事件</events>', '后续事件', '半截选项'],
  ['真正正文六\n<mind_log>半截心声\n<UpdateVariable>变量内容</UpdateVariable>', '变量内容', '半截心声'],
  ['正文七 <a href="https://example.test">有效链接</a>', '有效链接', null],
  ['正文八\n<opt', '正文八', '&lt;opt'],
  ['正文九\n<clock>半个时间', '正文九', '半个时间'],
];
