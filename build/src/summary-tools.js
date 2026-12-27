// 归档只把一份纪要交给本地解析器。不开第二轮生成，不向酒馆注册或执行函数。
function createArchiveTool(ArchiveError, serviceFailure, fields) {
  const name = 'hemini_archive';
  const description = '提交本批的分卷纪要、更新后的长期账本和有来源楼号的事件。';
  function object(properties) { return { type:'object', properties, required:Object.keys(properties) }; }
  function withTool(base, provider) {
    const parameters = object({
      volume_summary:{type:'string'},
      ledger:object(Object.fromEntries(fields.map(([key,label])=>[key,{type:'string',description:label}]))),
      events:{type:'array',items:object({at:{type:'integer'},key:{type:'string'},fact:{type:'string'}})}
    });
    const fn = {name,description,parameters};
    if (provider === 'gemini') return {...base,tools:[{functionDeclarations:[fn]}],
      toolConfig:{functionCallingConfig:{mode:'ANY',allowedFunctionNames:[name]}}};
    if (provider === 'claude') return {...base,tools:[{name,description,input_schema:parameters}],tool_choice:{type:'tool',name}};
    if (provider === 'responses') return {...base,tools:[{type:'function',...fn,strict:false}],tool_choice:'required'};
    // 酒馆的 Claude 适配器把字符串直接放进 tool_choice.type，其余聊天连接用 OpenAI 格式。
    const others = Array.isArray(base.tools) ? base.tools.filter(t=>t?.function?.name !== name) : [];
    const choice = base.chat_completion_source === 'claude' ? 'any' :
      others.length ? {type:'function',function:{name}} : 'required';
    return {...base,tools:[...others,{type:'function',function:fn}],tool_choice:choice};
  }
  function enabled() {
    const cfg=externalProtocol?.getConfig?.();
    return !!cfg?.toolBody && cfg.mode !== 'off';
  }
  // 仅当前独立连接记住明确的协议不兼容。改连接即重置，不会串到其他服务。
  const plain = new WeakSet();
  async function request(base, provider, signal, send, connection) {
    const cfg = externalProtocol?.getConfig?.();
    if (!cfg?.toolBody || cfg.mode === 'off' || plain.has(connection)) return send(base);
    const data=withTool(base,provider);
    if (provider==='chat' && typeof HeminiToolBody!=='undefined') HeminiToolBody?.connectionTools?.(data,true);
    const submit=async payload=>{
      const result=await send(payload);
      if (result?.error) throw serviceFailure(result);
      return result;
    };
    try { return await submit(data); }
    catch (e) {
      // 仅有明确的不支持错误才换协议，已经收到的稿件不补发。
      if (connection && !signal?.aborted && ['unsupportedTool','noTools'].includes(serviceFailure(e).kind)) {
        plain.add(connection);
        return submit(base);
      }
      // 酒馆原连接仍保留两种选取写法。
      if (signal?.aborted || provider!=='chat' || data.chat_completion_source==='claude' ||
          serviceFailure(e).kind!=='unsupportedTool') throw e;
      const choice=data.tool_choice==='required' ? {type:'function',function:{name}} : 'required';
      return submit({...data,tool_choice:choice});
    }
  }
  function read(res, choice, candidate) {
    const message = choice?.message || res?.message;
    const list = value => Array.isArray(value) ? value : [];
    const formats = [
      list(message?.tool_calls).map(t=>t?.function),
      list(res?.tool_calls).map(t=>t?.function),
      [message?.function_call],
      list(candidate?.content?.parts).map(p=>p?.functionCall ?? p?.function_call),
      list(res?.content).filter(c=>c?.type==='tool_use'),
      list(res?.output).filter(c=>c?.type==='function_call'),
    ];
    for (const format of formats) {
      const matches = format.filter(f=>f?.name===name);
      if (!matches.length) continue;
      const call = matches[0], arg = call.arguments ?? call.args ?? call.input;
      if (matches.length !== 1 || call.status && call.status !== 'completed' || arg == null)
        throw new ArchiveError('没有收到单份完整的归档结果，原文已保留。');
      return typeof arg === 'string' ? arg : JSON.stringify(arg);
    }
  }
  return {request,read,enabled};
}
