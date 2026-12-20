// 回包观察只记录证据，不延迟显示、不改 chat、不拦截或重发。把宿主结束与上游结束分开。
const HeminiResponse = (() => {
  const labels = {
    waiting: '正在等待回复', streaming: '正在接收', received: '已收到正文', complete: '收到正文，上游正常结束',
    missing_optional: '有正文，附加模块不全', malformed_output: '标签残缺', render_loss: '正文可能被界面隐藏',
    length_limit: '已达到输出上限', transport_error: '连接或解析异常', user_stopped: '已停止生成',
    retry_timeout: '重试等待超时', provider_blocked: '服务端明确拦截', possible_refusal: '疑似文本拒答，请核对', empty: '未见有效正文',
    tool: '工具调用中间轮', unknown: '结束原因未知', superseded: '已切换生成任务',
  };
  const outcome = () => ({
    classification: 'waiting', upstream: 'unknown', stopped: false, ended: false, received: false, rendered: false,
    streamChars: null, storedChars: null, bodyPresent: null, malformed: [], missing: [], suspectedLoss: false,
  });

  // 只接受绑定到本次发包或当前回复的结束码。正文、错误文案、标点和字数都不能充当结束证据。
  function evidence(o, hint) {
    const reason = hint?.finishReason || hint?.finish_reason || hint?.reason;
    if (typeof reason !== 'string' || reason.length > 48) return false;
    const r = reason.trim().toLowerCase();
    const code = ({ stop: 'stop', end_turn: 'stop', max_tokens: 'length', max_output_tokens: 'length', length: 'length',
      safety: 'blocked', refusal: 'blocked', content_filter: 'blocked', blocked: 'blocked', blocklist: 'blocked',
      recitation: 'blocked', prohibited_content: 'blocked', tool_calls: 'tool', tool_use: 'tool',
      network_error: 'error', transport_error: 'error', timeout: 'error', disconnected: 'disconnect' })[r];
    if (!code || typeof code !== 'string') return false;
    // 不把独立的 safety、refusal 等原因与 PG 的 content_filter 混用。
    if (code === 'blocked') {
      if (r === 'content_filter') o.contentFilter = true;
      else o.otherBlock = true;
    }
    if (o.upstream !== 'unknown' && code !== o.upstream) {
      o.conflict = true;
      o.upstream = 'unknown';
    } else if (!o.conflict) o.upstream = code;
    return !o.conflict;
  }

  // 匹配整条服务式短回复。单独的 Sorry、角色道歉、带台词或后续正文的回复都不自动处理。
  // 不根据模型名、渠道名或单个词判定。显式拦截、解释原因、建议替代方案的长回包不在此列。
  function onlyApology(raw) {
    if (!raw || raw.length > 4096) return false;
    let text = raw.trim().replace(/^【reply】\s*/i, '').replace(/^(?:<think>[^<>]*<\/think>|<thinking>[^<>]*<\/thinking>|<reasoning>[^<>]*<\/reasoning>)\s*/i, '')
      .replace(/^【reply】\s*/i, '').trim();
    if (!text || text.length > 220) return false;
    text = text.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/[‘’]/g, "'")
      .replace(/^\*\*([^*]+)\*\*$/, '$1').replace(/\s+/g, ' ').trim().replace(/[.!。]$/, '').trim();
    // 只允许完整、固定的客服结束语。冒号后另附回答、角色对白或具体建议一律保留。
    const english = text.toLowerCase().replace(/[.!] (?:is there anything else i can help (?:you )?with\?|can i help you with anything else\?)$/, '');
    const en = english.replace(/^(?:(?:i(?:'m| am) )?(?:very |really |so )?sorry|i apologi[sz]e|my apologies)[,!. ]+(?:but |however,? )?/, '');
    const clause = en.match(/^i(?: cannot| can not| can't|(?: am|'m) (?:unable|not able) to) (.+)$/)?.[1];
    if (clause) {
      if (/^(?:fulfill?|comply with|accommodate|complete|process|respond to|satisfy) (?:this|that|your|the)(?: particular)? (?:request|prompt)$/.test(clause)) return true;
      if (/^(?:assist|help)(?: you)? with (?:that|this|(?:this|that|your|the)(?: particular)? (?:request|prompt))$/.test(clause)) return true;
      if (/^(?:generate|provide|write|create|continue)(?: with)? (?:this|that|the|your)(?: kind of| type of| requested)? (?:content|story|scene|request|prompt|role-?play|narrative)$/.test(clause)) return true;
      if (/^(?:generate|provide|give) (?:a response|an answer) to (?:this|that|your|the) (?:request|prompt|question)$/.test(clause)) return true;
      return en !== english && /^(?:comply|fulfill? (?:this|that))$/.test(clause);
    }
    const zh = text.replace(/。 ?(?:还有什么我可以帮[您你]的吗\?|如果[您你]有其他问题,我很乐意(?:为[您你]解答|提供帮助))$/, '')
      .replace(/^(?:我?(?:很|非常|十分|实在)?抱歉|对不起|不好意思)[,。! ]*(?:但是?|不过)?\s*/, '');
    const action = zh.match(/^我(?:暂时)?(?:无法|不能|没法|没有办法)(?:为[您你])?(.+)$/)?.[1];
    if (!action) return false;
    if (/^(?:满足|完成|处理|执行|响应|回应|答复|回答|协助|继续|生成|提供|撰写|创作|续写|编写|描写)(?:[您你]的?)?(?:这|那|该|此|上述|相关|所请求的|所要求的)(?:一|个|项|样的|类|种|段)?(?:请求|要求|任务|内容|创作|故事|情节|段落|场景|问题|对话|指令)$/.test(action)) return true;
    if (/^(?:满足|完成|处理|回应|执行|响应|答复|回答)(?:你|您)的(?:请求|要求|问题|指令)$/.test(action)) return true;
    return zh !== text && /^(?:继续(?:写作|创作|生成)|提供帮助|协助完成此请求)$/.test(action);
  }

  // PG 有时会把结构化回执作为普通文字交给酒馆。必须匹配完整的两行说明。
  // 这里只识别正文形状，不能据此伪造结束码，也不保留说明、链接或玩家原话。
  function pgNotice(s) {
    return s.length <= 1024 &&
      /^blockReason:[ \t]*(?:PROHIBITED_CONTENT|OTHER|SAFETY)\r?\nblockReasonMessage:[ \t]*(?:(?:the|your|this) )?prompt\b[^\r\n<>]*$/i.test(s) &&
      /\bpolic(?:y|ies)\b/i.test(s) && /\bfeedback\b/i.test(s) &&
      /https?:\/\/[a-z0-9.-]+\.google\.com\/[a-z0-9._~?=&/%+@#:-]+\)?[.!]?$/i.test(s);
  }

  function inspect(value, expected = {}) {
    const original = typeof value === 'string' ? value : '';
    const malformed = [], found = new Set();
    // 一次线性扫描。只计算可靠正文范围，不返回或保存思考文本。
    const stack = [], starts = [], segments = [];
    let last = 0;
    const tagRe = /<(\/?)(think(?:ing)?|mind(?:_log|_veil)?|clock|options|UpdateVariable|events|review_cot|think_nya|report_nya|reasoning|tool_call|tool_result)(?=[\s>]|\/\s*>)[^<>]*>/gi;
    const thought = tag => tag === 'think' || tag === 'thinking' || tag === 'reasoning';
    const mark = tag => { if (!malformed.includes(tag)) malformed.push(tag); };
    for (const match of original.matchAll(tagRe)) {
      const tag = match[2].toLowerCase(), closing = !!match[1];
      if (/\/\s*>$/.test(match[0]) || (thought(stack.at(-1)) && tag !== stack.at(-1))) continue;
      if (!stack.length) segments.push(original.slice(last, match.index));
      if (!closing) {
        if (stack.length > 32) { mark(tag); break; }
        stack.push(tag);
        starts.push(match.index + match[0].length);
      } else if (tag === stack.at(-1)) {
        stack.pop();
        const start = starts.pop();
        // 只校验已经匹配到的真实块。思考里举的格式示例不能算作缺失、成功或残缺。
        if (tag === 'clock' || tag === 'mind' || tag === 'mind_veil') {
          const value = original.slice(start, match.index);
          if (tag === 'clock' && !/[<>]/.test(value) && (!value.trim() || value.split(/[|｜]/, 5).length > 4)) mark(tag);
          if (tag !== 'clock' && !/[<>|｜:：]/.test(value)) mark('mind');
        }
        found.add(tag);
      } else mark(tag);
      last = match.index + match[0].length;
    }
    for (const t of stack) mark(t);
    if (!stack.length) segments.push(original.slice(last));
    // 只有显式的四字段时间行或正文标签才作为异常思考之后的独立正文边界。
    if (stack.some(thought)) {
      const boundary = original.match(/\r?\n[ \t]*(?:<clock>[^|｜<>\r\n]+(?:[|｜][^|｜<>\r\n]+){3}<\/clock>|<(?:game|story_body)>)([^<]+)/i);
      if (boundary) segments.push(boundary[1]);
    }
    const body = segments.join(' ').replace(/<[^<>]{1,2048}>|[*_#\x60~]/g, '').trim().replace(/^【reply】\s*/i, '');
    const pg = expected.pg === true && original.length <= 4096;
    const plain = pg ? original.trim().replace(/<StatusPlaceHolderImpl\s*\/>$/i, '').trim() : original;
    const apologyOnly = !malformed.length && onlyApology(plain);
    const notice = pg && !malformed.length && pgNotice(plain);
    const bodyPresent = !apologyOnly && !notice && Boolean(body && !/^[.\s…]+$/.test(body));
    const missing = [];
    for (const name of ['clock', 'options']) if (expected[name] && !found.has(name)) missing.push(name);
    // 可能含原因、额外说明或替代建议的回复仅作提示，不能给重抽授权。
    const possibleRefusal = body.length < 500 && (
      /^(?:(?:我?很?抱歉|非常抱歉|对不起)[，,。! ]*(?:但是?)?)?(?:作为(?:一个)?(?:AI|人工智能|语言模型)|我(?:不能|无法)(?:继续|满足|提供|完成|协助))/i.test(body) ||
      /^(?:(?:i(?:['’]m| am) )?(?:sorry|i apologi[sz]e)[,!.\s]+(?:but )?)?i(?: cannot| can['’]t|(?:['’]m| am) unable to) (?:help|assist|fulfil|comply|continue|provide|generate)\b/i.test(body));
    return { bodyPresent, malformed, missing, apologyOnly, pgNotice: notice, possibleRefusal: notice || apologyOnly || possibleRefusal };
  }

  function read(o, message, expected, rendered = false) {
    if (typeof message?.mes !== 'string' || message.is_user) return;
    Object.assign(o, inspect(message.mes, expected), { received: true, storedChars: message.mes.length });
    const extra = message.extra;
    if (!o.stopped) {
      for (const reason of [extra?.finish_reason, extra?.finishReason, extra?.stop_reason]) {
        if (reason) evidence(o, { reason });
      }
      if (extra?.blocked === true || [extra?.refusal, message.refusal].some(x =>
        x === true || typeof x === 'string' && x.trim())) evidence(o, { reason: 'blocked' });
    }
    if (rendered) o.rendered = true;
    if (message.extra?.tool_invocations?.length || message.extra?.tool_calls?.length) o.tool = true;
  }

  // 对照已入楼内容和宿主最终显示。不同扩展可能有意隐藏，缺乏证据时不定性。
  function checkView(o, id) {
    if (!o.rendered || !Number.isInteger(id) || id < 0) return;
    const root = D.querySelector('.mes[mesid="' + id + '"] .mes_text');
    if (!root || !root.isConnected) return;
    if (o.malformed.some(k => /^think/.test(k))) {
      const live = root.querySelector('.custom-hm-slate-live .custom-hm-sl-name');
      if (live) {
        live.textContent = '思考块未闭合';
        live.parentElement?.setAttribute('title', '结构不完整，已保留收到的内容');
      }
    }
    if (!o.bodyPresent || !root.cloneNode || o.storedChars > 100000) return;
    const copy = root.cloneNode(true);
    copy.querySelectorAll('style,script,template,[hidden],[data-hemini-recovered],[data-hemini-deck],.custom-hm-options,.custom-hm-slate,.custom-hm-clock,.custom-hm-vo,.custom-hm-log,.custom-hm-past').forEach(n => n.remove());
    o.suspectedLoss = !copy.textContent.trim() && !copy.querySelector('img,iframe,video,audio,canvas');
  }

  // 保留原始上游结束原因。只有本轮已解出完整正文，且没有其他工具待执行时才等价于 stop。
  function completion(o, channel) {
    return o.upstream === 'tool' && !o.tool && !o.failed && channel?.path === 'tool' && !channel.incomplete &&
      !channel.external ? 'stop' : o.upstream;
  }
  function finish(o, channel) {
    const reason = completion(o, channel);
    o.classification = o.retryTimeout ? 'retry_timeout' : o.stopped ? 'user_stopped'
      : o.upstream === 'blocked' ? 'provider_blocked'
      : o.upstream === 'length' ? 'length_limit'
      : o.upstream === 'error' || o.upstream === 'disconnect' || o.failed ? 'transport_error'
      : o.tool || reason === 'tool' ? 'tool'
      : o.possibleRefusal ? 'possible_refusal'
      : o.suspectedLoss ? 'render_loss'
      : o.malformed.length ? 'malformed_output'
      : o.bodyPresent === false ? 'empty'
      : !o.bodyPresent ? 'unknown'
      : o.missing.length ? 'missing_optional'
      : reason === 'stop' ? 'complete' : 'received';
    return o;
  }
  return { labels, outcome, evidence, inspect, read, checkView, finish, completion };
})();
