// PG 工具正文的同轮重试。第一条有效文字一经交给酒馆，本轮就不再自动重发。
// 只有本轮流式迭代器临时持有发包参数。走当前酒馆同源接口，不改全局 fetch 或模型设置。
function createRetryStream() {
  const brief = (v, o, channel, pg) => {
    if (!v || v.length > 4096 || !pg || o.stopped || o.otherBlock || o.conflict || o.tool || o.failed ||
        channel.external || channel.incomplete || !['tool','text'].includes(channel.path)) return;
    const why = HeminiResponse.completion(o,channel);
    const filter = why === 'blocked' && o.contentFilter && channel.path === 'text';
    if (!filter && why !== 'stop' && why !== 'unknown') return;
    const item = HeminiResponse.inspect(v,{pg});
    if (item.apologyOnly) return 'apology';
    if (item.explanationOnly) return 'explanation';
    if (item.pgNotice) return filter ? 'filter' : 'notice';
  };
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
  // 仅解析 PG 的单候选 OpenAI 事件流。其他工具、附件或未知响应不进入自动调用。
  async function* receive(ctx, request, toolName, signal, usage, turn) {
    const url = new W.URL('/api/backends/chat-completions/generate', W.location.origin);
    const init={ method:'POST', headers:ctx.getRequestHeaders(),
      body:request, signal, mode:'same-origin', credentials:'same-origin', redirect:'error' };
    const send=opts=>W.fetch(url.href,opts);
    const response=await (turn && heminiWire.hook?.timed ? heminiWire.hook.timed(send,init,turn) : send(init));
    // 部分酒馆版本转发流时只复制状态码和响应体。按实际事件边界解析，不能要求存在 Content-Type。
    if (!response.ok || !response.body?.getReader) {
      await response.body?.cancel?.();
      throw Error('PG stream');
    }
    const reader = response.body.getReader(), decoder = new W.TextDecoder();
    const calls = [], state = { reasoning:'', images:[], signature:'', toolSignatures:{} };
    let text = '', pending = '', ended = false;
    try {
      while (!signal.aborted) {
        const { value, done } = await reader.read();
        pending += decoder.decode(value,{stream:!done});
        if (done) pending += '\n\n';
        let part;
        while ((part = /\r?\n\r?\n/.exec(pending))) {
          const raw = pending.slice(0,part.index);
          pending = pending.slice(part.index+part[0].length);
          const data = raw.split(/\r?\n/).filter(s=>s.startsWith('data:')).map(s=>s.slice(5).trimStart()).join('\n').trim();
          if (!data) {
            if (raw.trim() && !/^(?:[:]|(?:event|id|retry|data):)/.test(raw.trim())) throw Error('PG event');
            continue;
          }
          if (data==='[DONE]') return;
          const parsed=JSON.parse(data), choice=parsed?.choices?.[0], delta=choice?.delta || {};
          if (parsed?.error || parsed?.choices?.length>1 || choice?.index>0 || delta.images?.length ||
              delta.tool_calls?.some(call=>call.function?.name ? call.function.name!==toolName :
                call.index>0 && calls[0]?.[call.index]?.function?.name!==toolName))
            throw Error('PG frame');
          if (parsed.usage || parsed.usageMetadata) usage(parsed);
          if (!choice) continue;
          if (typeof delta.content==='string') text+=delta.content;
          const thought=delta.reasoning_content ?? delta.reasoning;
          if (typeof thought==='string' && ctx.chatCompletionSettings.show_thoughts) state.reasoning+=thought;
          ctx.ToolManager.parseToolCalls(calls,parsed,state.toolSignatures);
          if (choice.finish_reason) ended=true;
          yield { text, state, toolCalls:calls, swipes:[], finish_reason:choice.finish_reason };
        }
        if (pending.length>4194304) throw Error('PG size');
        if (done) { if (!ended) throw Error('PG end'); return; }
      }
    } finally {
      try { await reader.cancel(); } catch { }
    }
  }
  return { brief, maybe, receive };
}
