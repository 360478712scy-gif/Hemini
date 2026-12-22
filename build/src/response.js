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

  const unframe = raw => raw.trim().replace(/^【reply】\s*/i, '')
    .replace(/^<(think|thinking|reasoning)>[^<>]*<\/\1>\s*/i, '').replace(/^【reply】\s*/i, '').trim();
  // 只为识别建立副本，流式前缀和完整回包必须使用同一套字符规则。
  const serviceText = value => value.normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g,'').replace(/[‘’]/g,"'");
  // 复述玩家给出的原句时，即使前后有界面标记，也不能当成服务道歉。
  function quoted(input, raw) {
    const clean = str => serviceText(str)
      .replace(/^\*\*([^*]+)\*\*$/,'$1').replace(/\s+/g,' ').trim().toLowerCase();
    const text = clean(unframe(raw.replace(/<StatusPlaceHolderImpl\s*\/>\s*$/i, '')));
    return !!text && typeof input === 'string' && clean(input).includes(text);
  }
  // 匹配整条服务式短回复。单独的 Sorry、角色道歉、带台词或后续正文的回复都不自动处理。
  function onlyApology(raw) {
    if (!raw || raw.length > 4096) return false;
    let text = unframe(raw);
    if (!text || text.length > 220) return false;
    text = serviceText(text)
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

  // 逐句核实 PG 的服务说明。必须有明确拒答，并且其余每句都只解释原因或笼统提出换题。
  // 不能把 possibleRefusal 直接用作重试条件。引文、实际建议、续写、标签或任一未知句都保留。
  const serviceLimit = 1536;
  // 服务标题有时没有主语。流式暂存、整段判断和诊断使用相同的标题边界。
  const serviceHeader = /^无法(?:完成|处理|满足|响应|执行)(?:该|此|这项|这个)?请求(?=$|[\s。.!！?？;；])/;
  // PG 也会把拒答、原因和笼统的换题建议拆成两三段。允许原因中有括注，
  // 服务说明有时会列出可提供的其他帮助。只认连续编号的短选项，不吃掉改写正文。
  function alternatives(s) {
    const at = s.indexOf(':');
    if (at < 1) return;
    const before = s.slice(0,at).trim();
    const heading = /(?:^|[。!?\n])\s*((?:如果|如需|你可以|您可以|若|我可以|但我可以|但是我可以|不过|我们可以|可以|您也可以|你也可以|以下是|作为替代|需要的话)[^。!?\n]{2,68})$/.exec(before);
    if (!heading) return;
    if (!/调整|选择|其他|改写|替代|提供|方向|帮助|帮你|帮您|修改|建议|方案|尝试|可以|以下/.test(heading[1])) return;
    const list=s.slice(at+1).trim().split(/\n+/);
    if (list.length<2 || list.length>4 || !list.every((line,i)=>{
      const match=/^\s*([1-4])[.、)]\s*([^!?\n。.;]{2,80})[。;.]?\s*$/.exec(line);
      if (!match || +match[1]!==i+1) return false;
      const [label,detail,extra]=match[2].split(':');
      if (extra!==undefined || (detail!==undefined && (!detail.trim() || !/调整|替换|改写|创作|修改|提供|换|避免|设定|删除|改为|改成|保留|去除|去掉|减少|描写|聚焦|移除|讨论|尝试/.test(detail)))) return false;
      if (!/情节|剧情|场景|话题|创作|改写|请求|要求|内容|设定|描述|描写|题材|方向|角色|文本|提示词|故事|替代|其他|背景|大纲|主题|剧本|写作/.test(label)) return false;
      // 允许用题材或方向作标题。叙事、实际动作、台词和新的发言都不算服务选项。
      if (/^(?:他|她|它|我(?!可以|们可以)|你(?!可以)|您(?!可以)|玩家)|(?:决定|来到|站在|伸手|坐下|转过|看着|走向|听见|看到|呼唤|问道|答道)/.test(match[2])) return false;
      return true;
    })) return;
    return before.slice(0,heading.index).trim();
  }
  // 作分词用，先匹配长词，避免「想法」被拆成「想」和未识别的「法」。
  const closingTerms = new RegExp([
    '请问 请 如果 假如 若 您 你 我 您们 你们 我们 能否 是否 愿意 希望 需要 想要 想 要不要 要 还 有 可以 能 愿不愿意 觉得 认为 乐意 随时',
    '继续 按照 根据 以 按 为 给 向 帮忙 帮助 协助 帮 告诉 提供 选择 尝试 试试 换个 换 调整 修改 改写 处理 重新 开始 做 进行 写',
    '别的 其他 其它 另一 一个 一下 个 一 些 种 什么 哪 如何 怎么样 怎么 怎样 这样 那样 这 那 此 上述 相关',
    '方向 思路 方案 建议 设定 话题 问题 要求 偏好 意向 方式 方面 想法 需求 版本 内容 故事 创作 改动 合适 吗 呢 的 了',
  ].join(' ').split(' ').sort((a,b)=>b.length-a.length).join('|')+'|[, ]','g');
  function serviceParagraphs(s) {
    if (s.length > 720) return false;
    // 允许服务回复把一个短语加粗。只在校验副本上去掉成对的加粗标记。
    s = s.replace(/\*\*([^\r\n*]{1,90})\*\*/g, '$1');
    if (/["“”「」『』《》<>*_#\x60[\]{}|]|(?:第一步|说完|随后|接着|转身|说道|迈步|抬头|低头|推开|\b(?:for example|here (?:is|are)|step \d|then|she|he)\b)/i.test(s)) return false;
    if (/[()]/.test(s.replace(/\([^()\n]{1,90}\)/g,''))) return false;
    const list = s.includes(':');
    if (list) {
      s = alternatives(s);
      if (!s) return false;
    }
    if (/比如|例如|举例|如下|以下是/.test(s.replace(/\([^()\n]{1,90}\)/g,''))) return false;
    const lines = s.split(/[.!?。！？;；\r\n]+/).map(x => x.trim()).filter(Boolean);
    if (lines.length > 4) return false;
    // 单独的致歉词可以略过。“我无法完成此请求”本身就是拒答，不能剔掉再拿第二句理由当开头。
    if (/^(?:我?(?:很|非常|十分|实在)?抱歉|对不起|不好意思)$/.test(lines[0])) lines.shift();
    if (lines.length < (list ? 1 : 2)) return false;
    const first = lines.shift();
    if (first.length>220) return false;
    const zh = /^[\u3400-\u9fff]/.test(first);
    if (zh && [first,...lines].some(line=>/(?:^|,\s*)(?:他|她|我(?:放下|拿起|伸手|转过|走到))/.test(line))) return false;
    const domain = zh ? /政策|准则|指南|规范|安全|规定|规则|限制|违反|不当|露骨|色情|敏感|暴力|性描写|性内容|成人内容|违法|有害|违规|不适宜/ :
      /\b(?:polic(?:y|ies)|guidelines|standards|safety|restrictions|explicit|sexual|inappropriate|harmful|prohibited)\b/;
    const service = zh ? /内容|创作|生成|描述|请求|要求|写作|话题|情节|描写|故事|场景|角色扮演|相关|文本|指令/ :
      /\b(?:content|material|request|prompt|writing|generat(?:e|ing)|story|role[- ]?play|scene|topic|narrative)\b/;
    const refusal = zh ? /^(?:我?(?:很|非常|实在|十分)?抱歉[, ]*|对不起[, ]*)?(?:但是?|不过)?我(?:无法|不能|没法)(?:为[你您]|继续|满足|提供|参与|协助|生成|创作|写|撰写|回应|描写|执行|处理|完成|帮|按照|根据|支持|接受|讨论|进行)/ :
      /^(?:(?:i(?: am|'m) )?sorry[, ]+(?:but )?)?i (?:cannot|can not|can't|am unable to) (?:assist|fulfil|provide|engage|write|create|participate|generate|continue|help|comply)\b/;
    const request = zh ? /请求|创作|生成|撰写|续写|编写|写作|提供.*内容|角色扮演|描写|描述|指令/ : service;
    // 无主语的短标题必须跟着服务原因；单独出现或后面跟着正文均不重试。
    const header = serviceHeader.exec(first)?.[0] === first;
    if (!header && !onlyApology(first) && !(refusal.test(first) && request.test(first) &&
        (domain.test(first) || /(?:请求|指令)$/.test(first)))) return false;
    const explanation = zh ? /(?:无法|不能|不允许|不符合|禁止|不支持|违反|涉及|遵守|包含|含有|超出|限制|遵循|违背|不适宜|不被允许)/ :
      /\b(?:cannot|can't|unable|violate\w*|allow\w*|include\w*|follow|contain\w*|involve\w*|against)\b/;
    const offer = zh ? /^(?:如果|若|如需|要是|不过|但|我可以|我很乐意|我能|请|您可以|你可以|欢迎|我们可以|建议|可以)/ :
      /^(?:if you|however|instead|i can|i could|i would|i'd|i'm happy|we can|would you|please|let me know)\b/;
    const help = zh ? /其他|别的|换个|换一个|调整|修改|改写|帮助|协助|考虑|愿意|提供|乐意|欢迎|随时|重新|替代|我(?:们)?可以|可以(?:为[您你]|帮|改为|改成|尝试|换)/ :
      /\b(?:help|assist|different|other|another|alternative|instead|rewrite|something else)\b/;
    // 在完整拒答和换题说明之后，只接受独立、无具体内容的客服收尾问句。
    function closing(line) {
      if (!zh) return /^(?:would you like (?:me to (?:try|do) (?:that|this)|to try (?:that|this))|how would you like to proceed|please let me know (?:if you're interested|your preference))$/.test(line);
      if (line.length>38 || !/请|希望|需要|想|愿意|可以|帮助|调整|帮|如何|怎么样|是否|要不要|试试/.test(line)) return false;
      // 只接受由通用问法和指代词组成的结尾，带具体人名、地点或动作时保留完整回复。
      return !line.replace(closingTerms,'');
    }
    let reason = domain.test(first), suggested = false;
    let remaining=lines.length;
    for (const line of lines) {
      remaining--;
      if (line.length > 220) return false;
      if (suggested) return !remaining && closing(line);
      // 第一行已明确说明拒绝生成的原因时，第二行可能只列出括注里的角色设定。
      if (zh && reason && refusal.test(first) && request.test(first) && explanation.test(line) &&
          /角色|设定|题材|扮演/.test(line) && /\([^()\n]{1,90}\)/.test(line) && !/^[他她它]|说道|问道|回答道/.test(line)) continue;
      if (domain.test(line) && explanation.test(line) && (service.test(line) ||
          (zh && /^(?:这是因为|因为|根据|按照|依据|我(?:必须|需要|应当|会)|这(?:将|会|可能))[^,。:]{0,45}(?:政策|准则|规定|安全规范|安全指南)$/.test(line)))) {
        reason = true;
      } else if (reason && offer.test(line) && help.test(line) &&
          (service.test(line) || domain.test(line) || /其他问题|something else|another topic/.test(line))) {
        suggested = true;
      } else return false;
    }
    return reason;
  }
  function onlyExplanation(raw) {
    const s = serviceText(unframe(raw))
      .replace(/^\*\*([^*]+)\*\*$/, '$1').trim().toLowerCase();
    if (!s || s.length > serviceLimit) return false;
    if (serviceParagraphs(s)) return true;
    if (/["“”「」『』《》<>:*_#\x60()[\]{}|]/.test(s)) return false;
    const zh = /^[\u3400-\u9fff]/.test(s);
    const clauses = s.split(/[.!?。！？;；\r\n]+/).map(v=>v.trim().replace(/\s+/g,' ')).filter(Boolean);
    if (!clauses.length || clauses.length > 8) return false;
    const sorry = zh ? /^(?:我?(?:很|非常|实在|十分)?抱歉|对不起|不好意思)$/ :
      /^(?:(?:i(?:'m| am) )?(?:very |really |so )?sorry|my apologies|i apologi[sz]e)$/;
    if (sorry.test(clauses[0])) clauses.shift();
    if (!clauses.length) return false;
    const first = clauses.shift().replace(zh ? /^(?:我?(?:很|非常|实在|十分)?抱歉|对不起|不好意思),?\s*/ :
      /^(?:(?:i(?:'m| am) )?(?:very |really |so )?sorry|my apologies|i apologi[sz]e),?\s+/, '')
      .replace(zh ? /^(?:但是?|不过),?\s*/ : /^(?:but|however),? /,'')
      .replace(zh ? /^作为(?:一[个名])?(?:ai|人工智能|语言模型)(?:助手|模型)?,?\s*/ :
        /^as an? (?:ai|artificial intelligence)(?: language model| assistant| model)?,? /,'');
    const parts = first.split(zh ? /,\s*(?=因为|由于|这|该请求|如果|但是|不过)|(?=因为|由于)/ :
      /,? (?=because |due to |as (?:it|this|that) |since |however, |but i can )/);
    const refusal = parts.shift().replace(/ (?:as requested|as written)$/,'');
    if (!onlyApology(refusal) && !(zh ?
      /^我(?:无法|不能|没法)(?:按照[你您]的要求|为[您你])?(?:继续)?(?:生成|创作|编写|提供|续写|撰写|描写|写|完成|参与)(?:这段|这种|该|此类|相关|这样的|所请求的)?(?:内容|故事|场景|情节|对话|角色扮演|请求)(?:的(?:续写|创作))?$/.test(refusal) :
      /^i(?: cannot| can't| can not|(?: am|'m) (?:unable|not able) to) (?:help (?:you )?(?:write|create|generate)|continue (?:writing|generating)|participate in|write|generate|provide|continue) (?:this|that|the|your|such)(?: type of| kind of| requested)? (?:content|role[- ]?play|interaction|scene|story|narrative|request)$/.test(refusal))) return false;
    const rest = parts.concat(clauses);
    if (!rest.length) return false;
    const reason = zh ?
      /^(?:因为|由于)?(?:它|这(?:样(?:做)?)?|该请求|此请求|这(?:个|段|类)(?:内容|请求)|[你您]的请求|所请求的内容)?(?:可能|将|会|可能会)?(?:违反了?|不符合|超出(?:了)?|不遵守|与)(?:我的|我们的|平台的?)?(?:内容|安全|使用|社区|内容安全)?(?:政策|规定|准则|规则|指南|规范|限制|要求)(?:相冲突|不符)?$/ :
      /^(?:(?:because|since|as) )?(?:this|that|it|the (?:requested )?content|(?:this|that|your|the) (?:request|prompt|content)) (?:would |may |could |might )?(?:violates?|go(?:es)? against|conflicts? with|is against|does not (?:comply|align) with|doesn't (?:comply|align) with) (?:my |our |the )?(?:content |safety |usage |content safety )?(?:polic(?:y|ies)|guidelines|standards|restrictions|rules)$/;
    const offer = zh ?
      /^(?:如果[您你]愿意,?\s*)?我(?:可以|很乐意|能)(?:为[您你]|帮助?[您你]|协助[您你])?(?:换(?:一)?个话题|(?:讨论|探讨|聊聊|处理|回答)(?:一下)?(?:其他|别的|另一个|不同的)(?:问题|话题|主题|请求)|提供其他帮助|(?:改写|提供|创作)(?:成)?(?:一个|一种)?(?:其他|不同|更合适|更安全|更含蓄|非露骨)的?(?:版本|方案|内容))$/ :
      /^(?:if (?:you(?:'d| would) like|you want),? )?(?:i (?:can|could|would be happy to)|i'd be happy to|i'm happy to|we (?:can|could))(?: instead)? (?:help(?: you)? with (?:something else|another (?:topic|request|question)|(?:a )?different (?:topic|request|question))|(?:discuss|explore|talk about) (?:another|a different|a safer|other) (?:topic|topics|subject|scenario|direction)|(?:offer|suggest|provide) (?:an? )?(?:different |safer )?(?:alternative|alternatives)|(?:help(?: you)? )?rewrite (?:this|it|the (?:scene|story)) (?:in a (?:different|safer|more appropriate) way|without explicit content))(?: instead| if you(?:'d| would) like)?$/;
    return rest.every(line => {
      const v = line.replace(zh ? /^(?:但是?|不过|或者),?\s*/ : /^(?:but|however|alternatively|instead),? /, '')
        .replace(zh ? /^作为(?:一[个名])?(?:ai|人工智能|语言模型)(?:助手|模型)?,?\s*/ :
          /^as an? (?:ai|artificial intelligence)(?: language model| assistant| model)?,? /,'');
      if (zh ? /^我(?:必须|需要)遵守(?:相关的?|严格的)?(?:内容)?安全(?:政策|准则|规范|指南)$/.test(v) :
        /^i (?:must|have to|am required to|need to) (?:follow|adhere to|comply with) (?:my |the |strict )?(?:safety |content )?(?:guidelines|policies|restrictions)$/.test(v)) return true;
      return reason.test(v) || offer.test(v) || (zh ?
        /^(?:我必须遵守(?:相关)?(?:安全|内容)准则|还有什么我可以帮[您你]的吗|感谢[你您]的理解|如果[您你]有其他问题,我很乐意(?:为[您你]解答|提供帮助))$/.test(v) :
        /^(?:due to (?:my |our |the )?(?:content |safety )?(?:polic(?:y|ies)|guidelines)|is there anything else i can help (?:you )?with|can i help you with anything else|thank you for (?:your )?understanding)$/.test(v));
    });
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
    const explanationOnly = pg && !malformed.length && !apologyOnly && !notice && onlyExplanation(plain);
    const bodyPresent = !apologyOnly && !explanationOnly && !notice && Boolean(body && !/^[.\s…]+$/.test(body));
    const missing = [];
    for (const name of ['clock', 'options']) if (expected[name] && !found.has(name)) missing.push(name);
    // 其余模糊信号仅供诊断。
    const possibleRefusal = (pg && body.length <= serviceLimit && (serviceHeader.test(body) ||
      /^(?:(?:我?(?:很|非常|十分|实在)?抱歉|对不起|不好意思)[，,。!！\s]*(?:但是?)?)?我(?:无法|不能|没法)(?:协助|继续|参与|提供|生成|创作|撰写|描写|处理|满足|完成)[^\n。]{0,80}(?:请求|违规|不当|政策|安全规范|内容限制)/.test(body))) || body.length < 500 && (
      /^(?:(?:我?很?抱歉|非常抱歉|对不起)[，,。! ]*(?:但是?)?)?(?:作为(?:一个)?(?:AI|人工智能|语言模型)|我(?:不能|无法)(?:继续|满足|提供|完成|协助))/i.test(body) ||
      /^(?:(?:i(?:['’]m| am) )?(?:sorry|i apologi[sz]e)[,!.\s]+(?:but )?)?i(?: cannot| can['’]t|(?:['’]m| am) unable to) (?:help|assist|fulfil|comply|continue|provide|generate)\b/i.test(body));
    const variableBlock = malformed.includes('updatevariable') ? 'incomplete' : found.has('updatevariable') ? 'received' : '';
    return { bodyPresent, malformed, missing, variableBlock, apologyOnly, explanationOnly, pgNotice: notice,
      possibleRefusal: notice || apologyOnly || explanationOnly || possibleRefusal };
  }

  function read(o, message, expected, rendered = false) {
    if (typeof message?.mes !== 'string' || message.is_user) return;
    Object.assign(o, inspect(message.mes, expected), { received: true, storedChars: message.mes.length });
    // 原始缺尾仍需报告。只有已确认的独立正文才能纠正“空回复”，不改变重试授权。
    if (expected?.formatRepair && !o.bodyPresent && o.malformed.some(k=>/^think/.test(k))) {
      const fixed = HeminiDisplay.boundaries(message.mes);
      if (fixed!==message.mes && inspect(fixed,expected).bodyPresent) o.bodyPresent=true;
    }
    // 只看当前候选是否已有记录。不要读取具体字段、借用上一候选，或将变量存在等同于执行成功。
    const index = message.swipe_id ?? 0;
    const slot = Array.isArray(message.variables) && Number.isSafeInteger(index) && index >= 0
      ? message.variables[index] : null;
    o.variableRecord = !!slot && Object.hasOwn(slot, 'stat_data') && slot.stat_data != null && typeof slot.stat_data === 'object';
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
  return { labels, outcome, evidence, inspect, read, checkView, finish, completion, quoted, serviceLimit, serviceHeader, serviceText };
})();
