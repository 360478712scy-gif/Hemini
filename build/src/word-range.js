// 正文篇幅是玩家本机的写作偏好。组装前同步酒馆当前条目，发送时仍支持未接入提示词管理器的宿主。
const HeminiWords = (() => {
  const id = 'hemini_word_count_2000', defaults = { wordMin: 1700, wordMax: 2400 };
  const valid = n => Number.isSafeInteger(n) && n > 0;
  const digits = value => {
    const text = String(value ?? '').trim().normalize('NFKC');
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)) return NaN;
    const n = Number(text.replaceAll(',',''));
    return valid(n) ? n : NaN;
  };
  // Token 换算只用于提示和归档估算，实际可写字数按模型、语言和附带格式变化。
  // 单楼可独立成卷，归档批量不限制正文目标。
  const ceiling = output => {
    const n = Number(output);
    return Number.isFinite(n) && n > 0 ? Math.max(1,Math.floor(n * 2 / 3)) : Number.MAX_SAFE_INTEGER;
  };
  function config(input) {
    const {wordMin:low,wordMax:high,wordLinked} = input || {};
    return valid(low) && valid(high) && high >= low && high <= ceiling() ?
      {wordMin:low,wordMax:high,wordLinked:wordLinked === true} : {...defaults,wordLinked:false};
  }
  function fields(input) {
    const {wordMin,wordMax,wordLinked} = config(input);
    return {min:String(wordMin),max:String(wordMax),gap:wordLinked ? wordMax-wordMin : null};
  }
  const targetFor = (min,max) => min === defaults.wordMin && max === defaults.wordMax ?
    2000 : min + Math.round((max - min) / 2);
  // 不逐键改写正在输入的字段。用户删空、粘贴或输入全角数字时仍保留原差值。
  function edit(values,key,value,cap) {
    values[key] = value;
    if (values.gap == null) return;
    const n = digits(value), other = key === 'min' ? n+values.gap : n-values.gap;
    if (valid(n) && n <= cap && valid(other) && other <= cap)
      values[key === 'min' ? 'max' : 'min'] = String(other);
  }
  function inspect(values,cap=ceiling()) {
    const min = digits(values.min), max = digits(values.max);
    const linked = values.gap != null;
    const step = min >= 1000 ? 100 : min >= 100 ? 10 : 1;
    const gap = Math.max(1,Math.round(min*0.4/step)*step);
    const suggestion = valid(min) && min < cap && !linked ? Math.min(min+gap,cap) : null;
    const lowError = !valid(min) ? '下限请填正整数。' : min > cap ? '下限最多可填 ' + cap + ' 字。' : '';
    const error = lowError || (!valid(max) ? '上限请填正整数。' : max > cap ? '上限最多可填 ' + cap + ' 字。' :
      linked && max-min !== values.gap ? '已锁定 ' + values.gap + ' 字差值，请调整数值或关闭「上下限联动」。' :
      max < min ? '上限不能小于下限。' : '');
    const target = '目标约 ' + targetFor(min,max) + ' 字';
    const hint = error || (linked ? target + '，已锁定 ' + values.gap + ' 字差值。' :
      (min===max ? '目标 ' + min + ' 字。' : suggestion===max ? target + '，' : target + '，当前相差 ' + (max-min) + ' 字。') +
      (suggestion ? '建议相差约 ' + (suggestion-min) + ' 字' +
        (suggestion===max ? '。' : '，上限可填 ' + suggestion + '。') : ''));
    return {error, hint, suggested:suggestion===max ? null : suggestion,field:lowError ? 'min' : 'max',
      patch:error ? null : {wordMin:min,wordMax:max,wordLinked:linked}};
  }
  function changed(a,b) {
    if (!a || !b) return false;
    const value = inspect(b).patch;
    return !value || value.wordMin !== Number(a.min) || value.wordMax !== Number(a.max) ||
      value.wordLinked !== (a.gap != null);
  }
  function fit(cfg,output) {
    const max = Math.min(cfg.wordMax,ceiling(output));
    const min = cfg.wordLinked ? Math.max(1,max-(cfg.wordMax-cfg.wordMin)) : Math.min(max,cfg.wordMin);
    return {min,max};
  }
  // 构建与发送共用一份模板。只对已核实、未经玩家改写的正文篇幅条目生效。
  function render(min=defaults.wordMin,max=defaults.wordMax,own=false) {
    const fmt = n => n.toLocaleString('en-US');
    const target = targetFor(min,max);
    if (own) {
      const parts = Math.round(target / 1200);
      const plan = min >= 5000 ? '安排篇幅时，可按约 ' + parts + ' 组、每组约 ' +
        fmt(Math.round(target / parts / 50) * 50) + ' 字分配笔墨，连贯写成一篇。' : '';
      return `【单轮正文字数】
- 玩家设置的纯小说正文目标约 ${fmt(target)} 字，常规范围 ${fmt(min)}～${fmt(max)} 字。只计算叙事与对白，思维链、附加栏、状态数据和界面代码另计。
- 稳步写足至 ${fmt(min)}～${fmt(max)} 字区间，不草草收场，临近 ${fmt(max)} 字即在需要玩家接话的自然交互节点收笔；${plan}按当前节奏展开人物动作、神态反应、环境变化与对话，关键选择留给玩家，也不在正文里插任何计数标记。`;
    }
    return `【单轮正文字数】
- 仅计纯小说正文（不含思维链、时间栏、头像标记、选项与卡片变量/状态块），目标约 ${fmt(target)} 字，常规范围 ${fmt(min)}～${fmt(max)} 字，正常交互尽量写足至区间内，不草草千字以内收场；临近 ${fmt(max)} 字在自然交互节点收笔。
- 篇幅用在实处：把字数给足当下这一拍的人物动作细节、神态反应、环境动静与在场各方有来有往的对白交锋（不靠替主角抢话或硬塞路人凑字）；仅当开启【极慢】推进或玩家只发寥寥几字极简输入时，宁短勿水，篇幅可自然低于下限。`;
  }
  // 出厂原文有过好几版。旧版原文不是玩家改的，换成现在这一版；真改过的留着，由玩家决定要不要交给面板
  const wrap = (min,max,custom) => '<length_target>\n' + render(min,max,custom) + '\n</length_target>';
  const stockText = wrap(), stock = () => stockText;
  const PAST = new Set(['425.1669652446.63108662','395.2640084443.2940390317','327.3904418837.828366883','182.3758284425.1859253003']);      // 1.0.1～1.1.2、1.1.3～1.1.4、1.1.5、1.2.0～1.2.5旧稿
  const tidy = s => String(s ?? '').replace(/\r\n?/g,'\n').trim();
  const outdated = s => PAST.has(heminiStamp(tidy(s))), entry = x => x?.prompts?.find?.(p => p?.identifier === id);
  function own(settings) {
    const p = entry(settings);
    if (typeof p?.content !== 'string' || p.injection_position !== 1 && (tidy(p.content) === stock() || outdated(p.content) || generated(p))) return null;
    return {content:p.content,injection_position:p.injection_position ?? 0};
  }
  // 手改的内容里若还写着范围，照着读出来，换成面板控制时数字不丢
  function read(text) {
    const m = /(\d[\d,]*)\s*[～~\-—–到至]+\s*(\d[\d,]*)\s*字/.exec(String(text ?? '').normalize('NFKC')), min = digits(m?.[1]), max = digits(m?.[2]);
    return valid(min) && valid(max) && max >= min && max <= ceiling() ? {min:String(min),max:String(max),gap:null} : null;
  }
  // 只认完整的本版模板。数字相同但改过任意一句的，仍交给原作者。
  const alignText = s => s.replace(/(?:当前一拍写透即利落停笔|写透即可收笔)，允许(?:明显|适当)低于 2000 字/,'在本轮篇幅范围内写透当前一拍');
  const paceIds = ['hemini_pace_very_slow','hemini_pace_slow'];
  const original = key => workFactory.prompts.find(p => p.identifier === key);
  function generatedRange(text) {
    if (typeof text !== 'string' || text === stockText || !text.startsWith('<length_target>')) return;
    const range = read(text);
    if (range && text === wrap(+range.min,+range.max,true)) return range;
  }
  function generated(p) {
    if (p.identifier === id) return !!generatedRange(p.content);
    if (!paceIds.includes(p.identifier)) return false;
    const body = original(p.identifier)?.content;
    return !!body && p.content === alignText(body);
  }
  // 手机编辑器的名称栏很窄，优先露出完整的数字。
  const rangeName = (a,b) => (a === b ? a : a + '～' + b) + '字 · 篇幅';

  // PromptManager 先读这份列表，再合并系统消息、交给扩展。只换实时副本，
  // 不让保存方案、切换预设或其他插件复制消息时重新拿到旧范围。
  function sync(settings, enabled, cfg) {
    const rule = entry(settings);
    if (!rule || !cfg) return false;
    const prev = generatedRange(rule.content);
    const editable = rule.role === 'system' && rule.injection_position !== 1 &&
      (prev || tidy(rule.content) === stock() || outdated(rule.content));
    const {wordMin:min,wordMax:max} = cfg;
    const custom = editable && enabled[id] && cfg.mode !== 'off' &&
      (min !== defaults.wordMin || max !== defaults.wordMax) &&
      !settings.prompts.some(p => p !== rule && (p?.identifier === id || p?.content?.trim?.() === rule.content.trim()));
    let next;
    const put = (p,content,name=p.name) => {
      if (p.content === content && p.name === name) return;
      next ??= settings.prompts.slice();
      next[settings.prompts.indexOf(p)] = {...p,content,name};
    };
    if (custom || (editable && prev)) {
      const baseName = original(id).name;
      const autoName = rule.name === baseName || (prev && rule.name === rangeName(prev.min,prev.max));
      const name = custom ? rangeName(min,max) : baseName;
      put(rule,custom ? wrap(min,max,true) : stock(),autoName ? name : rule.name);
    }
    for (const key of paceIds) {
      const p = settings.prompts.find(item => item?.identifier === key);
      if (p?.role !== 'system' || p.injection_position === 1) continue;
      const base = original(key)?.content;
      if (!base) continue;
      const aligned = alignText(base);
      if (p.content === base || p.content === aligned) put(p,custom && enabled[key] ? aligned : base);
    }
    if (!next) return false;
    settings.prompts = next;
    return true;
  }
  // 从本轮最终生效的原版条目取数字。手写、冲突或未启用的篇幅规则没有第二份提醒。
  function reminder(text) {
    const open = '<length_target>', close = '</length_target>', at = text.indexOf(open);
    if (at < 0 || text.indexOf(open,at+open.length) >= 0) return '';
    const end = text.indexOf(close,at+open.length);
    if (end < 0 || end-at > 1024) return '';
    const block = tidy(text.slice(at+open.length,end)), range = read(block);
    if (!range) return '';
    const min = Number(range.min), max = Number(range.max);
    const matches = s => block === s || block === s.replace('、选项与卡片变量/状态块）','与卡片变量/状态块）');
    if (matches(render(min,max,true)))
      return '本轮叙事与对白共 ' + min + '～' + max + ' 字，纯正文目标约 ' + targetFor(min,max) + ' 字，稳步写足至 ' + min + '～' + max + ' 字区间，临近上限在自然交互节点收笔，附加格式另计';
    if (!matches(render(min,max,false))) return '';
    return '纯正文目标约 ' + targetFor(min,max) + ' 字，常规 ' + min + '～' + max + ' 字，短回合例外按篇幅规则';
  }
  // 只动这一条：酒馆正在用的一份，和存着的那份预设
  async function write(ctx,change) {
    const oai = ctx?.chatCompletionSettings, pm = ctx?.getPresetManager?.('openai'), name = pm?.getSelectedPresetName?.(), kept = name && pm.getCompletionPresetByName?.(name);
    const put = x => { const p = entry(x), to = p && change(p); if (!to || p.content === to.content && (p.injection_position ?? 0) === to.injection_position) return false; Object.assign(p,to); return true; };
    const live = put(oai), stored = put(kept);
    if (stored) await pm.savePreset(name,kept,{skipUpdate:true});
    if (live) ctx.saveSettingsDebounced?.();
    return live || stored;
  }
  const store = (ctx,mine) => write(ctx,() => mine || {content:stock(),injection_position:0});
  const heal = ctx => write(ctx,p => p.injection_position !== 1 && typeof p.content === 'string' && outdated(p.content) ? {content:stock(),injection_position:p.injection_position ?? 0} : null);
  // 普通正文仍可带可选工具。强制工具或结构化任务保留各自的输出协议。
  function acceptsText(data) {
    return data.json_schema == null && data.responseSchema == null &&
      (data.response_format == null || data.response_format === 'text' || data.response_format?.type === 'text') &&
      (data.responseMimeType == null || data.responseMimeType === 'text/plain') &&
      [data.tool_choice, data.function_call].every(choice => choice == null || choice === 'auto' || choice === 'none') &&
      [data.tools, data.functions].every(list => list == null || Array.isArray(list));
  }
  // 酒馆合并后只留下首条的标识。记录这一轮唯一的系统段，不向其他功能授予来源。
  function captureMerged(messages, items) {
    const hits = messages.filter(m => m?.role === 'system' && typeof m.content === 'string' &&
      m.content.includes('<length_target>'));
    if (hits.length !== 1 || !HeminiAdvanced.plain(hits[0])) return;
    const msg = hits[0], index = messages.indexOf(msg);
    return { msg, text: msg.content, first: items[index]?.identifier === id };
  }
  function identifyMerged(rows, pin, known) {
    if (!HeminiAdvanced.plain(pin.msg)) return;
    const rule = [...known.values()].find(p => p?.identifier === id);
    if (!rule || rule.injection_position === 1) return;
    const original = rule.content, text = pin.msg.content;
    const hits = rows.filter(r => r.msg.role === 'system' && typeof r.msg.content === 'string' &&
      r.msg.content.includes('<length_target>'));
    if (hits.length !== 1 || hits[0].msg !== pin.msg) return;
    const locate = s => {
      const i = s.indexOf(original);
      return i >= 0 && (i === 0 || s[i-1] === '\n') && s.indexOf('<length_target>') === s.lastIndexOf('<length_target>') &&
        (i + original.length === s.length || s[i+original.length] === '\n') ? i : -1;
    };
    const at = locate(text), before = locate(pin.text);
    if (at < 0 || before < 0 || text.slice(at) !== pin.text.slice(before)) return;
    if (!pin.first || at !== 0 || before !== 0) {
      // 世界书可在篇幅前展开，行数和长度会改变。只有后面还有两条完整的出厂规则才认领。
      const suffix = text.slice(at+original.length) + '\n';
      let witnesses = 0;
      for (const [body,p] of known) {
        if (p && p.identifier !== id && p.injection_position !== 1 && body.length >= 64 &&
            suffix.includes('\n'+body+'\n') && ++witnesses === 2) break;
      }
      if (witnesses < 2) return;
    }
    hits[0].wordPart = { at, end:at+original.length };
  }
  // 未接入原生管理器的宿主，发送时仍可对齐慢速两档的出厂文案。
  function alignPace(rows, known) {
    for (const [body, rule] of known || []) {
      if (rule?.identifier !== 'hemini_pace_slow' && rule?.identifier !== 'hemini_pace_very_slow') continue;
      const aligned = alignText(body);
      if (aligned === body) continue;
      for (const row of rows) {
        if (row.owner !== rule.identifier && !row.wordPart) continue;
        const text = row.msg.content, i = text.indexOf(body), end = i + body.length;
        if (i < 0 || i !== text.lastIndexOf(body) || i && text[i-1] !== '\n' ||
            end < text.length && text[end] !== '\n') continue;
        row.msg = { ...row.msg, content:text.slice(0,i) + aligned + text.slice(end) };
      }
    }
  }
  function apply(rows, cfg, report, output, known) {
    const own = cfg.wordMin !== defaults.wordMin || cfg.wordMax !== defaults.wordMax;
    const {min,max} = own ? { min:cfg.wordMin, max:cfg.wordMax } : fit(cfg,output);
    if (!own && max === defaults.wordMax) return;
    const selected = rows.filter(r => r.owner === id || r.wordPart);
    if (selected.length !== 1) return;
    const r = selected[0], target = targetFor(min,max);
    const text = wrap(min,max,own);
    const part = r.wordPart;
    r.msg = { ...r.msg, content: part ? r.msg.content.slice(0,part.at) + text + r.msg.content.slice(part.end) : text };
    if (own) alignPace(rows, known);
    report.words = { min, max, target };
    if (own && max > ceiling(output) && Number(output)>4096)
      report.notes.push('本轮按自选 ' + min + '～' + max + ' 字发送。当前输出上限 ' + output + ' Token，正文和附加内容可能写不完。');
    if (max !== cfg.wordMax) report.notes.push('保存的范围为 ' + cfg.wordMin + '～' + cfg.wordMax +
      ' 字。本轮按输出额度暂用 ' + min + '～' + max + ' 字，未更改保存值。');
  }
  return { id, targetFor, generated, sync, fields, config, ceiling, edit, fit, inspect, changed, render, stock, reminder, outdated, own, read, store, heal, acceptsText, captureMerged, identifyMerged, apply };
})();
