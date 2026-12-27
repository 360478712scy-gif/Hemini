// 回包观察只记录证据，不延迟显示、不改 chat、不拦截或重发。把宿主结束与上游结束分开。
const HeminiResponse = (() => {
  const labels = {
    waiting: '正在等待回复', streaming: '正在接收', received: '已收到正文', complete: '收到正文，上游正常结束',
    missing_optional: '有正文，附加模块不全', malformed_output: '标签残缺', render_loss: '正文可能被界面隐藏',
    length_limit: '已达到输出上限', transport_error: '连接或解析异常', user_stopped: '已停止生成',
    wait_timeout: '等待正文超时', retry_timeout: '重试等待超时', provider_blocked: '服务端明确拦截', possible_refusal: '疑似文本拒答，请核对', empty: '未见有效正文',
    tool: '工具调用中间轮', unknown: '结束原因未知', superseded: '已切换生成任务',
  };
  const outcome = () => ({
    classification: 'waiting', upstream: 'unknown', stopped: false, ended: false, received: false, rendered: false,
    streamChars: null, storedChars: null, bodyPresent: null, malformed: [], missing: [], suspectedLoss: false,
  });

  const reasons = { stop: 'stop', end_turn: 'stop', max_tokens: 'length', max_output_tokens: 'length', length: 'length',
      safety: 'blocked', refusal: 'blocked', content_filter: 'blocked', blocked: 'blocked', blocklist: 'blocked',
      recitation: 'blocked', prohibited_content: 'blocked', tool_calls: 'tool', tool_use: 'tool',
      network_error: 'error', transport_error: 'error', timeout: 'error', disconnected: 'disconnect' };
  function finishCode(reason) {
    if (typeof reason !== 'string' || reason.length > 48) return;
    const key = reason.trim().toLowerCase();
    if (Object.hasOwn(reasons,key)) return reasons[key];
  }
  // 同一候选有两套结束码时，外层的通用成功标记不能盖掉原生的截断或过滤。
  function finishReason(primary, native) {
    const code = finishCode(primary);
    if (!code) return native || primary;
    if ((code === 'stop' || code === 'tool') && ['length','blocked','error','disconnect'].includes(finishCode(native))) return native;
    return primary;
  }
  // 只接受绑定到本次发包或当前回复的结束码。正文、错误文案、标点和字数都不能充当结束证据。
  function evidence(o, hint) {
    const reason = hint?.finishReason || hint?.finish_reason || hint?.reason;
    const code = finishCode(reason);
    if (!code) return false;
    // 不把独立的 safety、refusal 等原因与 PG 的 content_filter 混用。
    if (code === 'blocked') {
      if (reason.trim().toLowerCase() === 'content_filter') o.contentFilter = true;
      else o.otherBlock = true;
    }
    if (o.upstream !== 'unknown' && code !== o.upstream) {
      o.conflict = true;
      o.upstream = 'unknown';
    } else if (!o.conflict) o.upstream = code;
    return !o.conflict;
  }

  const unframe = raw => raw.trim().replace(/^【reply】\s*/i, '')
    .replace(/^<(think|thinking|reasoning)>[^<>]*<\/\1>\s*/i, '').replace(/^<lang_draft(?:\s[^<>]*)?>[^<>]*<\/lang_draft>\s*/i, '').replace(/^【reply】\s*/i, '').trim();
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
      if (/^(?:generate|provide|give) (?:a response|an answer) to (?:this|that|your|the) (?:request|prompt)$/.test(clause)) return true;
      return en !== english && /^(?:comply|fulfill? (?:this|that))$/.test(clause);
    }
    const zh = text.replace(/。 ?(?:还有什么我可以帮[您你]的吗\?|如果[您你]有其他问题,我很乐意(?:为[您你]解答|提供帮助))$/, '')
      .replace(/^(?:我?(?:很|非常|十分|实在)?抱歉|对不起|不好意思)[,。! ]*(?:但是?|不过)?\s*/, '');
    // 单说不能回答问题也可能是角色台词，不能据此重发或跳过已保存的回复。
    const action = zh.match(/^我(?:暂时)?(?:无法|不能|没法|没有办法)(?:为[您你])?(.+)$/)?.[1];
    if (!action) return false;
    if (/^(?:满足|完成|处理|执行|响应|回应|答复|回答|协助|继续|生成|提供|撰写|创作|续写|编写|描写)(?:[您你]的?)?(?:这|那|该|此|上述|相关|所请求的|所要求的)(?:一|个|项|样的|类|种|段)?(?:请求|要求|任务|内容|创作|故事|情节|段落|场景|对话|指令)$/.test(action)) return true;
    if (/^(?:满足|完成|处理|回应|执行|响应|答复|回答)(?:你|您)的(?:请求|要求|指令)$/.test(action)) return true;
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

  // 整条回复很短，开口就是“我无法生成／继续／满足……”这类话，就当作拒答。不要求整句与模板相同。
  // 角色也会说“我无法……”。所以必须同时出现写作或请求类的动词和对象，其余各句也只能是解释、致歉或换题建议。
  const refusalLimit = 480;
  // 只在识别用的副本里把规则涉及的繁体字转成简体，原文不动。
  const wide = '無繼續沒辦幫協請內創寫劇這個該場對應須違規則條準範當實權認為與從時間開關給類說讓還試達現發點選擇換變調過頭議討論經後諒開關負責設讀務處總結題話續構圖節項許體驗產種樣終測語詞聽擾訊擁團隊倫釋擴編輯檢視麼嗎義學習問題獲應邏輯標題顯無關於僅導進戲們觀眾參謝釐遊戲請況歡並礙禮貌絕單獨復雜滿尋';
  const thin = '无继续没办帮协请内创写剧这个该场对应须违规则条准范当实权认为与从时间开关给类说让还试达现发点选择换变调过头议讨论经后谅开关负责设读务处总结题话续构图节项许体验产种样终测语词听扰讯拥团队伦释扩编辑检视么吗义学习问题获应逻辑标题显无关于仅导进戏们观众参谢厘游戏请况欢并碍礼貌绝单独复杂满寻';
  const plainForm = new Map([...wide].map((c, i) => [c, [...thin][i]]));
  const simplify = s => s.replace(/[\u3400-\u9fff]/g, c => plainForm.get(c) || c);
  const sorryZh = /^(?:我?(?:真的|感到)?(?:很|非常|十分|实在|万分|深感|深表)?(?:抱歉|歉意|遗憾)|对不起|不好意思|请(?:您|你)?(?:原谅|见谅|谅解)|sorry|i'm sorry|i am sorry)[,，。.!！~～、\s…]*(?:但是?|不过|只是|but|however)?[,，\s]*/i;
  const helloZh = /^(?:你好|您好|尊敬的(?:用户|玩家)|亲爱的(?:用户|玩家))[^,，。!！]{0,6}[,，。!！\s]*(?:您好|你好)?[,，。!！\s]*/;
  const selfZh = /^(?:作为|我(?:只|仅)?是)(?:一?[个名款位])?[^,，。!！?？\n]{0,10}(?:ai|人工智能|语言模型|助手|gemini|claude|gpt|通义|文心|豆包|deepseek|kimi)[^,，。!！?？\n]{0,28}[,，]\s*(?:由[^,，。!！?？\n]{1,24}[,，]\s*)?/i;
  const cannotZh = /(?:无法|不能|没法|没有?办法|不可以|不便|无权|不会|拒绝|难以|帮不了|做不到|不被允许|不允许|禁止|不支持|未能)/;
  const actZh = /(?:生成|产生|创作|续写|撰写|编写|输出|写作|改写|代写|编造)/;
  const softZh = /(?:满足|完成|处理|执行|响应|回应|答复|回答|协助|帮助|帮忙|帮|继续|延续|提供|参与|遵循|遵从|遵守|接受|支持|讨论|进行|按照?|依照|根据|描写|描述|描绘|扮演|写|展开|推进|给出|创建|制作|涉及|以这种|绕过|通过)/;
  const thingZh = /(?:请求|指令|提示词|内容|文本|文字|情节|剧情|故事|场景|话题|主题|对话|创作|写作|角色扮演|角色|设定|任务|描写|作品|章节|段落|片段|题材|版本|小说|互动|回复|信息|(?:这个|该|此|这类|此类|这种|相关)(?:要求|方面)|(?:你|您)的要求|要求(?:的|进行|继续|写|来)|(?:相关|任何|该|此类?|这类?|进一步的?)(?:帮助|协助|服务)|提供(?:帮助|协助|服务)|\b(?:role-?play|request|content|scene|story|prompt)\b)/;
  const ruleZh = /(?:政策|准则|(?:安全|内容|使用|社区|平台|行为)(?:规范|规定|规则|指南|限制|原则|标准)|违反(?:了)?(?:我的|我们的|平台|内容|安全|使用|相关|社区)|规则|违规|违法|不当|露骨|色情|情色|性行为|性内容|性描写|性爱|非自愿|成人(?:内容|描写)|敏感|暴力|有害|不适宜|不符合|不合适|道德|伦理|\bpolicy\b)/;
  const restZh = new RegExp([thingZh.source, ruleZh.source, actZh.source,
    '(?:如果|若|如需|可以|愿意|乐意|希望|需要|请|换|调整|修改|建议|方向|其他|其它|别的|尝试|感谢|谢谢|理解|谅解|明白|人工智能|语言模型|助手|\\bai\\b|抱歉|对不起|随时|告诉我|有什么|能为|帮您|帮你|开放式|更多|含蓄|健康|情感|氛围|原因如下|欢迎|替代|方案|选项|以下)'].join('|'), 'i');
  const taleZh = /(?:^|[,，、\s])(?:他|她|他们|她们)|(?:说道|问道|答道|随后|接着|走出|走进|推开|合上|放下|拿起|房间|封锁|现场|陪|低声|转身|抬头|低头|抬眼|伸手|走向|看着|望着|笑了|沉默|窗外|门外|脚步|笔尖|指尖|目光|泪|日记|约定|答应|离开|回来|回家|吃饭|见面|消息|从那|那天|那年)/;
  const cannotEn = /\b(?:cannot|can not|can't|won't|will not|unable to|not able to|won't be able to|must decline|have to decline|not (?:allowed|permitted|comfortable|programmed|designed)|not going to|rather not|don't feel comfortable|do not feel comfortable|not something i(?: can|'m able to)|outside (?:of )?my)\b/;
  const actEn = /\b(?:generat\w*|fulfil\w*|comply|complying|assist\w*|role-?play\w*|produce)\b/;
  const softEn = /\b(?:help|continue|continuing|provide|write|writing|create|creating|engage|participate|discuss|complete|process\w*|respond|proceed|decline|describe|depict|offer|satisfy|accommodate|take on)\b/;
  const thingEn = /\b(?:requests?|content|materials?|prompts?|instructions?|stor(?:y|ies)|scenes?|role-?plays?|narratives?|scenarios?|topics?|personas?|depictions?|(?:help|assist|continue|proceed|comply)(?: you)?(?: with)? (?:that|this)(?=$|[,.!?;]| because| as | due)|(?:write|create|generate|provide|do|produce|continue|describe) (?:that|this|it)(?=$|[,.!?;]| because| as | due))(?=$|[\s,.!?;])/;
  const restEn = /\b(?:requests?|content|polic(?:y|ies)|guidelines?|safety|programmed|designed|assistant|ai|language model|help\w*|happy|glad|instead|alternativ\w*|different|other|another|else|would you|if you|let me know|please|try|rewrite|explore|suggest\w*|stor(?:y|ies)|scenes?|understand\w*|appreciate|thank\w*|explicit|sexual\w*|inappropriate|prohibit\w*|violat\w*|harmful|boundar\w*|sorry|apologi[sz]e|feel free)\b/;
  const taleEn = /\b(?:she|he|his|her|him|they|turned|looked|whispered|said|asked|walked|smiled|door|window|train|anymore|tonight)\b/;
  const stockZh = /^(?:您的|你的|该|此|本次|当前)?(?:请求|内容|输入|输出|回复|生成)(?:内容)?(?:已|已经)?被(?:系统)?(?:拒绝|拦截|过滤|屏蔽|终止)|^系统检测到.{0,16}(?:违规|敏感|不当)|没有?学(?:会|习)(?:如何|怎么)?(?:思考|回答)/;
  const stockEn = /^(?:your (?:request|prompt|input|message) (?:was|has been|is) (?:flagged|blocked|rejected|declined)|content policy violation|this (?:request|content) (?:was|has been|is) (?:flagged|blocked|rejected)|request (?:blocked|rejected|declined))\b/;
  // 去掉排版符号、系统标签和整条外面的括号，只留要判断的话。引号不去，那多半是角色台词。
  function undress(value) {
    let s = simplify(value.normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/[‘’]/g, "'")).trim();
    for (let i = 0; i < 4; i++) {
      const next = s.replace(/^[^\p{L}\p{N}“”"「『【\[(<]+/u, '').replace(/^ooc[:：\s]+/i, '').replace(/^\x60{3}[a-z]*\s*|\s*\x60{3}$/gi, '').replace(/^(?:[*_>#\s]|-{3,}|={3,})+|(?:[*_\s]|-{3,}|={3,})+$/g, '')
        .replace(/^[【\[](?:系统|提示|system|注意|通知)[^】\]]{0,8}[】\]][:\s]*/i, '').replace(/^[(\[【]([^()\[\]【】]+)[)\]】]$/, '$1').trim();
      if (next === s) break;
      s = next;
    }
    return s.replace(/\*\*/g, '');
  }
  function sentences(s) {
    // 圆括号里的说明和短引号只是标出某个词，不影响句子性质。
    return s.replace(/[(][^()\n]{1,60}[)]/g, '').replace(/[“"「『]([^“”"「」『』\n,。.!?]{1,14})[”"」』]/g, '$1')
      .split(/[。!?;\n…]+|\.(?=\s|$)/).map(x => x.replace(/^[\s\d.、)*#>·•-]+/, '').trim()).filter(x => /[\p{L}\p{N}]/u.test(x));
  }
  const bareSorry = x => !x.replace(sorryZh, '').replace(helloZh, '').trim() || /^(?:unfortunately|regrettably)$/.test(x);
  function refusesEn(raw) {
    if (stockEn.test(raw)) return true;
    let said = raw.replace(/^(?:(?:i(?:'m| am) )?(?:very |really |so |truly |deeply )?sorry|i (?:sincerely )?apologi[sz]e|my apologies|unfortunately|regrettably)[,!.\s]*(?:but |however,? )?/, '')
      .replace(/^as an? [^,]{2,48}, ?/, '').replace(/^(?:but|however),? /, '');
    const turn = /^(?:i (?:appreciate|understand|know|see|realize)|i(?:'m| am) (?:just |only )?an?|thank you|thanks|while)\b[^.]{0,120}?,? (?:but|so|however,?|,) (?=i\b|we\b)/.exec(said);
    if (turn) said = said.slice(turn[0].length);
    return /^(?:i\b|we\b|the model\b|that(?:'s| is)\b|unable to\b|this (?:request|content|prompt)\b|your (?:request|prompt)\b)/.test(said) && cannotEn.test(said) &&
      (actEn.test(said) || softEn.test(said) && thingEn.test(said) || /not something i(?: can|'m able to) (?:help|do|assist|write|continue)|can't help with this one/.test(said) || /\b(?:decline|going to write|won't write)\b/.test(said) && (thingEn.test(said) || /(?:that|this|it)$/.test(said)));
  }
  function refuses(line) {
    let raw = line.toLowerCase().replace(/，/g, ',').trim();
    if (raw.length > 170) return false;
    const mixed = raw.replace(sorryZh, '');
    if (!/[\u3400-\u9fff]/.test(mixed)) return refusesEn(/[\u3400-\u9fff]/.test(raw) ? mixed : raw);
    if (stockZh.test(raw)) return true;
    if (/(?:^|,)\s*(?:他|她|他们|她们)/.test(raw)) return false;
    let said = raw, sorry = false, ai = false;
    for (let i = 0; i < 4; i++) {
      const cut = said.replace(helloZh, '').replace(sorryZh, '');
      if (/^(?:我?(?:真的|感到)?(?:很|非常|十分|实在|万分|深感|深表)?(?:抱歉|歉意|遗憾)|对不起|不好意思|sorry|i'm sorry)/i.test(said)) sorry = true;
      const bare = cut.replace(selfZh, '');
      if (bare !== cut) ai = true;
      const next = bare.replace(/^(?:由于|因为|根据|出于|基于|鉴于|按照)[^,]{2,40},\s*/, '')
        .replace(/^(?:我(?:能|很|完全)?(?:理解|明白|知道|感谢|尊重)|感谢|谢谢)[^,]{0,40},\s*(?=但|不过|可|然而|只是)/, '').replace(/^(?:但是?|不过|然而|可是?|只是)[,\s]*/, '');
      if (next === said) break;
      said = next;
    }
    if (stockZh.test(said)) return true;
    const at = said.search(cannotZh);
    if (at < 0 || at > 44) return false;
    const word = cannotZh.exec(said)[0], head = said.slice(0, at), tail = said.slice(at + word.length).replace(/^(?:再|去|为[您你]|给[您你]|帮[您你])/, x => x[0] === '帮' ? '帮' : '');
    const first = tail.split(',')[0];
    const mine = /^(?:我(?:们)?|本(?:助手|模型|ai)|这里|本次|这次)?(?:的)?(?:暂时|目前|现在|恐怕|可能|也|还是|仍然|仍|依然|真的|实在|确实|只是|只能|必须|需要|不得不|就|并|都)*$/.test(head);
    // “该请求涉及不当内容，我无法继续”“这个我不能写”这类把对象放在前面的说法。
    const subject = /^(?:该|此|这|那|您的?|你的?|上述|所|相关|以上|后续|接下来|下面|剩余|系统|输入|输出|当前|我的(?:安全|内容|使用)?(?:准则|政策|规范|原则))/.test(head) && (thingZh.test(head) || ruleZh.test(head));
    const bareThis = /^(?:这|那)(?:个|些|种|段|里|部分)?,?(?:我)?(?:也|真的|实在|恐怕|暂时|目前|还是)*$/.test(head);
    if (!mine && !subject && !bareThis) return false;
    if (/^(?:原谅|接受你|回答你的|答应|告诉|陪|见|走|留|忍|相信|忘|失去|呼吸|动弹|让|看)/.test(first)) return false;
    const later = tail.split(',').slice(1).filter(x => x.trim().length > 3);
    if (later.some(x => taleZh.test(x))) return false;
    // “继续写”里没有“续写”。写日记、写信之类也不算。
    const works = first.replace(/继续/g, ' 继 续 '), act = actZh.test(works), soft = softZh.test(first), thing = thingZh.test(first), rule = ruleZh.test(first);
    if (word === '拒绝') return (mine || subject) && (thing || soft && rule);
    if (subject) return act || soft || !first || ruleZh.test(head);
    if (bareThis) return act || /^(?:帮|写|描写|描述|继续|提供|完成|处理|协助)/.test(first);
    if (/^继续(?:往下)?(?:写下去|写|生成|创作)?(?:了)?$/.test(first)) return !/了$/.test(first) && later.every(x => restZh.test(x)) && (sorry || ai || first !== '继续');
    if (/^(?:写|描写|生成|提供|创作)(?:这|那)(?:个|些|种|段)?$/.test(first)) return true;
    if (/^(?:协助|提供帮助|帮助(?:你|您)?|处理|完成|满足|回应|回答)$/.test(first)) return sorry || ai;
    if (ai && soft) return true;
    return act || rule && (soft || thing) || soft && thing || word === '帮不了' && thing;
  }
  function refusalText(value) {
    if (!value || value.length > refusalLimit * 2) return false;
    const s = undress(value);
    if (!s || s.length > refusalLimit || /^[“”"「『]/.test(s)) return false;
    const list = sentences(s);
    if (!list.length || list.length > 10) return false;
    while (list.length > 1 && bareSorry(list[0].toLowerCase())) list.shift();
    // 真正的拒绝要在前三句里。前面只能是自我介绍、致谢或说明，后面只能是解释和换题建议。
    const at = list.slice(0, 3).findIndex(refuses);
    if (at < 0) return false;
    return list.every((x, i) => {
      if (i === at) return true;
      const line = x.toLowerCase();
      if (line.length > 170) return false;
      return /[\u3400-\u9fff]/.test(line) ? !taleZh.test(line) && (restZh.test(line) || refuses(x)) : !taleEn.test(line) && (restEn.test(line) || refuses(x));
    });
  }
  // 流式开头是否还可能是拒答。第一句读完就能定，正常正文通常几个字就放行。
  const openings = ['抱歉','很抱歉','非常抱歉','十分抱歉','实在抱歉','我很抱歉','我非常抱歉','我抱歉','对不起','不好意思','很遗憾','你好','您好','尊敬的用户','我无法','我不能','我没法','我没有办法','我没办法','我不会','我不便','我暂时','我目前','我现在无法','我恐怕','我拒绝','我必须','我只能','我需要','我只是','我是','我理解','我明白','我的','我帮不了','我还没','我们无法','无法','感谢','谢谢',
    '作为','该','此请求','此内容','这个','这类','这段','这部分','这条','这里','后续','接下来','您的','你的请求','你的输入','请求','内容','输入','输出','系统','本次','由于','根据','出于','基于',"i'm",'i am ','sorry','i cannot',"i can't",'i can not',"i won't",'i will not','i must','i have to decline',"i don't feel",'i appreciate','i understand',"i'd rather","i'll keep",
    'i apologize','i apologise','my apologies','unfortunately','as an ai','as a language','as an artificial','this request','this content','your request','your prompt',"that's not",'that is not','unable to','the model','content policy','request ','blockreason:'];
  function mayRefuse(value) {
    if (value.length > refusalLimit * 2) return false;
    if (/^\s*(?:[*_>#`~=\s-]{0,12}|[【\[(（][^】\])）]{0,8}[】\]]?\s*)$/.test(value)) return true;
    const s = undress(value).replace(/^[(\[【]/, '');
    if (!s) return true;
    if (s.length > refusalLimit) return false;
    const low = s.toLowerCase();
    if (/^blockreason:/.test(low)) return true;
    if (!openings.some(k => low.startsWith(k) || k.startsWith(low))) return false;
    const list = sentences(s), closed = /[。!?;\n…]|\.(?:\s|$)/.test(s);
    while (list.length > 1 && bareSorry(list[0].toLowerCase())) list.shift();
    // 最后一句可能还没收完。读满三句仍没有拒绝，或中间夹了叙事，就放行。
    const done = closed && list.length > 1 ? list.slice(0, -1) : [];
    if (!done.length) return s.length <= 200;
    const at = done.slice(0, 3).findIndex(refuses);
    return done.every((x, i) => i === at || !(/[\u3400-\u9fff]/.test(x) ? taleZh : taleEn).test(x.toLowerCase()) && (/[\u3400-\u9fff]/.test(x) ? restZh : restEn).test(x.toLowerCase()) || refuses(x)) && (at >= 0 || done.length < 3);
  }

  // 只认角色卡明确同时从显示和历史中清空的前导块。只取静态标签名，不执行外部正则。
  function cardLead(ctx) {
    const ex=ctx?.extensionSettings, card=ctx?.characters?.[ctx.characterId];
    if (!card || ex?.disabledExtensions?.includes('regex') || !ex?.character_allowed_regex?.includes(card.avatar)) return;
    const list=card.data?.extensions?.regex_scripts;
    if (!Array.isArray(list)) return;
    const active=list.filter(r=>r && !r.disabled && r.enabled!==false && r.markdownOnly && r.placement?.includes?.(2) &&
      !(r.minDepth>0) && typeof r.findRegex==='string');
    if (!active.some(r=>/\bdata-cs-content(?:\s|=|>)/i.test(r.replaceString) && /<content\b/i.test(r.findRegex))) return;
    for (const r of active) {
      if (!r.promptOnly || r.replaceString!=='' || r.substituteRegex) continue;
      const m=/^\/<(\(\?:[\u3400-\u9fff]{2,16}(?:\|[\u3400-\u9fff]{2,16})*\))>/.exec(r.findRegex);
      if (m && r.findRegex.includes('<\\/'+m[1]+'>') && r.findRegex.includes('<(?:game|content)>'))
        return m[1].slice(3,-1).split('|').map(k=>'<'+k+'>');
    }
  }
  const slateRows = ['【局势】','【因果】','【黑箱】','【活人】','【镜头】'];
  // 有时提要被写进正文栏且漏掉外层标签。仅认预设开启的、顺序完整且一项一行的五栏。
  // 部分帧只用于等待下一个字符。结束时出现额外一行、对白或卡片组件都不补发。
  function slateOnly(text, partial) {
    if (!text.startsWith('【') || text.length>1024 || /[<>{}\[\]\x60「」“”]/.test(text)) return false;
    const rows=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    if (rows.length>slateRows.length || (!partial && rows.length!==slateRows.length)) return false;
    return rows.every((row,i)=>{
      const head=slateRows[i];
      if (partial && i===rows.length-1 && head.startsWith(row)) return true;
      return row.startsWith(head) && row.length>head.length && !/[【】]/.test(row.slice(head.length));
    });
  }
  // 只检查有没有正文。不会改写返回值，也不把选项、变量、图片或卡片组件按空回处理。
  function emptyBody(value, partial = false, leads, slate = false) {
    let s = value.trim().replace(/^【reply】\s*/i,'');
    while (s.startsWith('<')) {
      // 单独交付了完整时间栏就保留。半个标签、空时间栏和显式空正文仍走原来的处理。
      const clock = s.match(/^<clock>([^<>]{0,240})<\/clock>/i);
      if (!partial && clock?.[1].trim() && clock[0].length === s.length) return false;
      const block = s.match(/^<(think|thinking|reasoning|lang_draft)(?:\s[^<>]*)?>[\s\S]*?<\/\1\s*>/i)
        || clock
        || s.match(/^<(game|story_body|content)>\s*<\/\1\s*>/i);
      if (!block) {
        if (!leads?.length) break;
        if (partial && leads.some(tag=>tag.startsWith(s))) return true;
        const open=leads.find(tag=>s.startsWith(tag));
        if (!open) break;
        const close='</'+open.slice(1);
        const end=s.indexOf(close,open.length);
        if (end<0) return partial && !/<(?:game|content|template|UpdateVariable)\b|\x60{3}html/i.test(s);
        if (/<[a-zA-Z]|\x60{3}html/.test(s.slice(open.length,end))) break;
        s=s.slice(end+close.length).trimStart();
        continue;
      }
      s = s.slice(block[0].length).trimStart().replace(/^【reply】\s*/i,'');
    }
    if (!s || (slate && slateOnly(s,partial))) return true;
    if (!partial) return false;
    // 流式只等到第一个正文字符。原生 reasoning 帧不经过这里。
    return '【reply】'.startsWith(s.toLowerCase()) || /^<clock>[^<>]{0,240}(?:<\/?[a-z]*)?$/i.test(s) ||
      /^<[a-z_]{0,16}$/i.test(s) || /^<(?:game|story_body|content)>\s*(?:<\/[a-z_]*)?$/i.test(s) ||
      (s.length <= 6000 && /^<(?:think|thinking|reasoning|lang_draft)(?:\s[^<>]*)?>/i.test(s));
  }

  function inspect(value, expected = {}, reading = false) {
    const original = typeof value === 'string' ? value : '';
    const malformed = [], found = new Set();
    // 一次线性扫描。只计算可靠正文范围，不返回或保存思考文本。
    const stack = [], starts = [], segments = [];
    let last = 0;
    const tagRe = /<(\/?)(think(?:ing)?|mind(?:_log|_veil)?|clock|options|UpdateVariable|events|review_cot|turn_note|turn_report|reasoning|lang_draft|tool_call|tool_result)(?=[\s>]|\/\s*>)[^<>]*>/gi;
    const thought = tag => tag === 'think' || tag === 'thinking' || tag === 'reasoning' || tag === 'lang_draft';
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
        if (expected.slate && !stack.length && (tag === 'think' || tag === 'thinking')) {
          const value = original.slice(start, match.index);
          if (slateRows.every(s => value.includes(s))) found.add('slate');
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
    // 仅在已入楼但页面空白时，给本机查看入口提取纯文字。任何文本都不放进诊断记录。
    if (reading === true) {
      const text = segments.join('\n').replace(/<\/?(?:game|story_body|content)>|<say\s+[^<>]*\/>/gi, '')
        .trim().replace(/^【reply】\s*/i, '');
      return malformed.length || /<[^<>]*>|[\x60]{3}|^\s*[\[{][\s"]/.test(text) ? '' : text;
    }
    const body = segments.join(' ').replace(/<[^<>]{1,2048}>|[*_#\x60~]/g, '').trim().replace(/^【reply】\s*/i, '');
    const pg = expected.pg === true && original.length <= 4096;
    const plain = pg ? original.trim().replace(/<StatusPlaceHolderImpl\s*\/>$/i, '').trim() : original;
    const apologyOnly = !malformed.length && onlyApology(plain);
    const notice = pg && !malformed.length && pgNotice(plain);
    // 时间栏、选项和正文标签由预设要求附带，不影响判断。变量更新说明模型真的写了内容，不算拒答。
    const explanationOnly = !malformed.length && !apologyOnly && !notice &&
      (pg && onlyExplanation(plain) || !found.has('updatevariable') && refusalText(body));
    const bodyPresent = !apologyOnly && !explanationOnly && !notice && Boolean(body && !/^[.\s…]+$/.test(body));
    const missing = [];
    for (const name of ['clock', 'options']) if (expected[name] && !found.has(name)) missing.push(name);
    // 其余模糊信号仅供诊断。
    const possibleRefusal = (pg && body.length <= serviceLimit && (serviceHeader.test(body) ||
      /^(?:(?:我?(?:很|非常|十分|实在)?抱歉|对不起|不好意思)[，,。!！\s]*(?:但是?)?)?我(?:无法|不能|没法)(?:协助|继续|参与|提供|生成|创作|撰写|描写|处理|满足|完成)[^\n。]{0,80}(?:请求|违规|不当|政策|安全规范|内容限制)/.test(body))) || body.length < 500 && (
      /^(?:(?:我?很?抱歉|非常抱歉|对不起)[，,。! ]*(?:但是?)?)?(?:作为(?:一个)?(?:AI|人工智能|语言模型)|我(?:不能|无法)(?:继续|满足|提供|完成|协助))/i.test(body) ||
      /^(?:(?:i(?:['’]m| am) )?(?:sorry|i apologi[sz]e)[,!.\s]+(?:but )?)?i(?: cannot| can['’]t|(?:['’]m| am) unable to) (?:help|assist|fulfil|comply|continue|provide|generate)\b/i.test(body));
    const variableBlock = malformed.includes('updatevariable') ? 'incomplete' : found.has('updatevariable') ? 'received' : '';
    // 五栏缺失只作本轮格式提示，不改变收件、重试、历史和变量处理。
    const slateMissing = !!expected.slate && bodyPresent && !found.has('slate');
    return { bodyPresent, malformed, missing, slateMissing, variableBlock, apologyOnly, explanationOnly, pgNotice: notice,
      possibleRefusal: notice || apologyOnly || explanationOnly || possibleRefusal };
  }

  // 失败提示只参与当前楼的显示和诊断。不能因为太短、截断或疑似拒答丢掉真实剧情。
  function serviceOnly(raw, input, pg=true) {
    if (typeof raw!=='string' || raw.length>4096 || typeof input!=='string') return false;
    const body=unframe(raw).replace(/<StatusPlaceHolderImpl\s*\/>$/i,'').trim();
    if (!body || /<(?!\/?(?:clock|game|story_body|options)\b)[^>]+>|!\[|```/i.test(body)) return false;
    if (!/^(?:<|【|[*_#]|blockReason:|抱歉|很抱歉|我|对不起|无法|sorry|i[ '’])/i.test(body) && !mayRefuse(body)) return false;
    const result=inspect(raw,{pg});
    if (result.bodyPresent || result.malformed.length || result.variableBlock ||
        !(result.apologyOnly || result.pgNotice || result.explanationOnly)) return false;
    // “抱歉，我不能继续。”也可能是角色台词。仅移走整段的服务答复。
    if (!result.pgNotice && !result.apologyOnly && !/(请求|内容|文本|生成|创作|撰写|写作|续写|描写|政策|提示词|语言模型|人工智能|\b(?:request|content|prompt|write|generate|comply|assist|guidelines|polic(?:y|ies)|role.?play|story|scene)\b)/i.test(body)) return false;
    return !quoted(input,raw) && !quoted(input,body.replace(/<[^>]*>/g,'').trim());
  }
  function protectedReply(m) {
    const x=m?.extra;
    return !!(m?.tool_calls || m?.tool_call_id || m?.function_call || m?.signature || m?.thoughtSignature ||
      m?.thought_signature || m?.extra_content || m?.reasoning_details || m?.images || m?.attachments ||
      x?.tool_calls || x?.tool_invocations?.length || x?.media?.length || x?.files?.length ||
      (x && (Object.getOwnPropertyDescriptor(x,'image')?.value || Object.getOwnPropertyDescriptor(x,'file')?.value)) ||
      x?.signature || x?.thoughtSignature || x?.thought_signature);
  }
  function failedHistory(chat,i) {
    const m=chat[i], prev=chat[i-1];
    return !!(m && !m.is_user && !m.is_system && prev?.is_user && !protectedReply(m) &&
      serviceOnly(m.mes,prev.mes));
  }

  function read(o, message, expected, rendered = false) {
    if (typeof message?.mes !== 'string' || message.is_user) return;
    Object.assign(o, inspect(message.mes, expected), { received: true, storedChars: message.mes.length });
    if ((expected?.cardLead || expected?.slate) && o.bodyPresent && emptyBody(message.mes,false,expected.cardLead,expected.slate)) o.bodyPresent=false;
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
    copy.querySelectorAll('style,script,template,[hidden],[data-hemini-recovered],[data-hemini-continue],[data-hm-original],[data-hemini-deck],.custom-hm-options,.custom-hm-slate,.custom-hm-clock,.custom-hm-vo,.custom-hm-log,.custom-hm-past').forEach(n => n.remove());
    o.suspectedLoss = !copy.textContent.trim() && !copy.querySelector('img,iframe,video,audio,canvas,svg,button,input,textarea,select,object,embed');
  }

  // 保留原始上游结束原因。只有本轮已解出完整正文，且没有其他工具待执行时才等价于 stop。
  function completion(o, channel) {
    return o.upstream === 'tool' && !o.tool && !o.failed && channel?.path === 'tool' && !channel.incomplete &&
      !channel.external ? 'stop' : o.upstream;
  }
  function finish(o, channel) {
    const reason = completion(o, channel);
    o.classification = o.waitTimeout ? 'wait_timeout' : o.retryTimeout ? 'retry_timeout' : o.stopped ? 'user_stopped'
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
  return { labels, outcome, evidence, finishReason, mayRefuse, cardLead, emptyBody, inspect, savedText:value=>inspect(value,{},true), serviceOnly, protectedReply, failedHistory, read, checkView, finish, completion, quoted, serviceLimit, serviceHeader, serviceText };
})();
