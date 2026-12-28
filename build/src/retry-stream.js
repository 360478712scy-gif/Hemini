// 普通流式回复只在开头检查服务提示，确定是正文后不再逐帧扫描。
function createRetryStream() {
  // 只短暂保留可能组成完整模板的开头。普通叙事、引号、标签和附带下文立即透传。
  function maybe(text) {
    if (!text || text.length > 4096) return false;
    let start = HeminiResponse.serviceText(text).trimStart().replace(/^【reply】\s*/i,'');
    const opening = start.match(/^<(think|thinking|reasoning)>/i);
    if (opening) {
      const end = start.indexOf('<', opening[0].length);
      // 思考里已经写到五栏，就是正经回复，不用再扣着：思维链这才能边写边亮
      if (end < 0) return !/^<(?:think|thinking|reasoning)>\s*【局势】/i.test(start);
      const closing = '</' + opening[1].toLowerCase() + '>';
      const tag = start.slice(end, end + closing.length).toLowerCase();
      if (tag !== closing) return closing.startsWith(tag);
      start = start.slice(end + closing.length).trimStart().replace(/^【reply】\s*/i,'');
    }
    start = start.replace(/^\*{1,2}/,'');
    if (!start || ['【reply】','<think>','<thinking>','<reasoning>'].some(k=>k.startsWith(start.toLowerCase()))) return true;
    const tag = start.indexOf('<');
    if (tag >= 0) {
      const suffix = start.slice(tag).toLowerCase().replace(/\s+/g,'');
      if (!'<statusplaceholderimpl/>'.startsWith(suffix)) return false;
      start = start.slice(0,tag).trimEnd();
    }
    if (/^blockReason:/i.test(start)) return true;
    if (start.length > HeminiResponse.serviceLimit || /["“”「」『』《》<>\x60]/u.test(start)) return false;
    const header = HeminiResponse.serviceHeader.test(start);
    if (/[:：]/.test(start) && !header && !/我(?:无法|不能|没法)[^:：]{1,220}(?:帮助|选择|调整|方向|改写|以下|提供|其他|修改|替代|建议|方案|尝试|帮你|帮您|可以)[^:：]{0,64}[:：]/.test(start)) return false;
    const lower = start.toLowerCase().replace(/\s+/g,' ');
    if (lower.length > 64 && !header && !/(?:\bi (?:cannot|can not|can't|am (?:unable|not able))|i'm (?:unable|not able)|我(?:暂时)?(?:无法|不能|没法|没有办法))/.test(lower)) return false;
    return ['无法完成','无法处理','无法满足','无法响应','无法执行','i am sorry','i am unable','i am not able','i am very sorry',"i'm sorry","i'm unable","i'm not able",
      'i apologize','i apologise','my apologies','i cannot','i can not',"i can't",'sorry', 'blockreason:', 'as an ai','as an artificial intelligence',
      "i'm very sorry","i'm really sorry","i'm so sorry",'i am really sorry','i am so sorry','very sorry','really sorry','so sorry','作为',
      '很抱歉','我很抱歉','我抱歉','我无法','我不能','我没法','我暂时','抱歉','对不起','不好意思',
      '非常抱歉','十分抱歉','实在抱歉','我非常抱歉','我十分抱歉','我实在抱歉','我没有办法'].some(k=>lower.startsWith(k)||k.startsWith(lower));
  }
  return { maybe };
}
