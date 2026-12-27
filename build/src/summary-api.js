// 独立总结连接只处理归档。每种协议的地址和模型留在当前浏览器，玩家可选择仅记住当前连接的密钥。
function createArchiveService(ArchiveError, serviceFailure, extract, archiveTool, getCtx) {
  const storageKey = 'hemini-archive-api-v1';
  const services = [
    ['chat','OpenAI 兼容','https://api.openai.com/v1'],
    ['responses','OpenAI Responses','https://api.openai.com/v1'],
    ['gemini','Google Gemini','https://generativelanguage.googleapis.com/v1beta'],
    ['claude','Anthropic Claude','https://api.anthropic.com/v1'],
  ];
  const presets = new Map();
  let remembered = false, stored = true;
  let chosen = 'chat', active, revision = 0, pending;
  const fail = msg => new ArchiveError(msg, 'fatal');
  const same = (a,b) => a?.provider === b?.provider && a?.url === b?.url;
  function base(provider, value) {
    const match = services.find(([id]) => provider === id);
    if (!match) throw fail('请选择总结接口。');
    let u;
    try { u = new URL(String(value || '').trim()); } catch { throw fail('请填写完整的 API 地址。'); }
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:'))
      throw fail('请使用 HTTPS 地址。本机服务也可以用 http://localhost。');
    if (u.search || u.hash || u.username || u.password) throw fail('请填写基础地址，密钥单独填写。');
    const path = u.pathname.replace(/\/+$/, '').replace(/\/(?:chat\/completions|responses|messages|models(?:\/[^/]+:generateContent)?)$/i, '');
    return u.origin + (path || (provider === 'gemini' ? '/v1beta' : '/v1'));
  }
  try {
    const saved = JSON.parse(W.localStorage.getItem(storageKey) || '{}');
    for (const [id] of services) {
      const p = saved?.presets?.[id];
      if (typeof p?.url !== 'string' || typeof p.model !== 'string') continue;
      try { presets.set(id, { provider:id, url:base(id,p.url), model:p.model }); } catch { }
    }
    if (presets.has(saved.chosen)) {
      chosen = saved.chosen;
      const current = presets.get(chosen), auth = saved.connection;
      if (same(auth,current) && typeof auth?.key === 'string' && !/[\r\n]/.test(auth.key)) {
        active = {...current, key:auth.key};
        remembered = true;
      }
    }
  } catch { }
  function view(provider = chosen) {
    const current = presets.get(provider) || { provider, url:services.find(([id]) => provider === id)?.[2] || '', model:'' };
    return { ...current, remember: remembered && same(current,active), stored, enabled:same(current,active), keyed:same(current,active) && !!active?.key, revision };
  }
  function details(form) {
    const c = { provider:form.provider, url:base(form.provider,form.url), model:String(form.model || '').trim() };
    const key = String(form.key || '').trim() || (same(active,c) ? active.key : '');
    if (/[\r\n]/.test(key)) throw fail('密钥中有换行，请重新填写。');
    return { ...c, key };
  }
  function save(form) {
    const c = details(form);
    if (!c.model || /[\r\n]/.test(c.model)) throw fail('请填写或选择总结模型。');
    if (c.provider === 'gemini') {
      c.model = c.model.replace(/^models\//,'');
      if (!/^[a-zA-Z0-9._-]+$/.test(c.model) || /^\.+$/.test(c.model)) throw fail('请填写 Gemini 的模型名称。');
    }
    chosen = c.provider;
    presets.set(chosen, { provider:chosen, url:c.url, model:c.model });
    active = c; revision++; cancelList();
    persist(form.remember === true);
    return view();
  }
  function persist(remember) {
    remembered = remember;
    const connection = remember && active ? { provider:active.provider, url:active.url, key:active.key } : undefined;
    try {
      W.localStorage.setItem(storageKey, JSON.stringify({ chosen, presets:Object.fromEntries(presets), connection }));
      stored = true;
    } catch {
      remembered = stored = false;
      try { W.localStorage.removeItem(storageKey); } catch { }
    }
  }
  function forget() { dispose(); persist(false); return stored; }
  function cancelList() { pending?.abort(); pending = null; }
  // 已从酒馆列出模型的站点直接转发，避免再发一次会被浏览器拦下的总结。Responses 另用独立路径。
  const relayed = new Set();
  function dispose() { cancelList(); active = null; remembered = false; relayed.clear(); revision++; }
  function serviceHeaders(c, body) {
    const headers = { Accept:'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    if (c.provider === 'claude') {
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
      if (c.key) headers['x-api-key'] = c.key;
    } else if (c.provider === 'gemini') {
      if (c.key) headers['x-goog-api-key'] = c.key;
    } else if (c.key) headers.Authorization = 'Bearer ' + c.key;
    return headers;
  }
  function viaTavern(c, path, body, messages, signal) {
    const ctx = getCtx?.();
    if (!ctx?.getRequestHeaders) throw new ArchiveError('无法直连总结接口，当前酒馆没有提供转发功能。','net');
    const options = {method:'POST', cache:'no-store', credentials:'same-origin', signal, redirect:'error',
      referrerPolicy:'no-referrer', headers:ctx.getRequestHeaders()};
    // Responses 没有等价的酒馆聊天转换器。只用宿主已有的原协议转发，不切换为聊天协议。
    if (body && c.provider === 'responses') {
      const headers = {...options.headers, Authorization:'', ...serviceHeaders(c,body)};
      return W.fetch('/proxy/'+encodeURIComponent(c.url+path), {...options,headers,body:JSON.stringify(body)});
    }
    // custom 默认读取主聊天的密钥。即使独立站免密，也必须显式覆盖 Authorization。
    const custom = () => ({chat_completion_source:'custom', custom_url:c.url, custom_prompt_post_processing:'',
      custom_include_headers:JSON.stringify({Authorization:'',...serviceHeaders(c,false)})});
    const gemini = c.provider === 'gemini';
    let payload;
    if (!body) {
      payload = custom();
    } else if (gemini || c.provider === 'claude') {
      // 酒馆原生接口接收聊天格式，再由后端翻译成 Gemini 或 Claude；仍只允许提交归档。
      payload = {chat_completion_source:gemini ? 'makersuite' : 'claude',
        reverse_proxy:gemini ? c.url.replace(/\/v1(?:beta)?$/i,'') : c.url, proxy_password:c.key,
        messages, model:c.model, max_tokens:gemini ? body.generationConfig.maxOutputTokens : body.max_tokens,
        stream:false, use_sysprompt:true, show_thoughts:false};
      const fn = gemini ? body.tools?.[0]?.functionDeclarations?.[0] : body.tools?.[0];
      if (fn) {
        payload.tools = [{type:'function',function:{name:fn.name,description:fn.description,parameters:fn.parameters || fn.input_schema}}];
        payload.tool_choice = gemini ? {type:'function',function:{name:fn.name}} : 'any';
      }
    } else {
      payload = {...body, ...custom()};
    }
    return W.fetch('/api/backends/chat-completions/'+(body?'generate':'status'), {...options,body:JSON.stringify(payload)});
  }
  async function send(c,path,body,signal,messages) {
    const route = JSON.stringify([c.provider,c.url,c.provider==='responses' && !!body]);
    let usingHost = relayed.has(route);
    const check = () => {
      if (signal?.aborted || (body && active !== c)) throw new ArchiveError('总结请求已取消或连接已更换。','stale');
    };
    check();
    let res;
    if (!usingHost) {
      try {
        res = await W.fetch(c.url+path, {method:body?'POST':'GET',headers:serviceHeaders(c,body),signal,redirect:'error',
          cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',body:body ? JSON.stringify(body) : undefined});
      } catch (e) {
        check();
        if (e?.name === 'AbortError') throw new ArchiveError('总结请求已取消。','stale');
        if (e?.status || (e?.name !== 'TypeError' && !/failed to fetch|networkerror|fetch failed|network request failed|load failed|cors/i.test(e?.message || '')))
          throw serviceFailure(e);
        usingHost = true;
      }
    }
    if (usingHost) {
      check();
      try { res = await viaTavern(c,path,body,messages,signal); }
      catch (e) {
        check();
        if (e instanceof ArchiveError) throw e;
        throw new ArchiveError('酒馆未能转发总结请求，请核对连接地址和网络。','net');
      }
    }
    check();
    let data;
    try { data = await res.json(); }
    catch {
      check();
      if (usingHost && body && c.provider === 'responses' && res.status === 404)
        throw fail('该站不允许浏览器直连，酒馆也没有可用的 Responses 转发。若该站支持聊天接口，请选择 OpenAI 兼容。');
      if (res.ok) throw fail('接口未返回 JSON，请核对地址和协议。');
    }
    check();
    if (data?.quota_error) throw serviceFailure('insufficient_quota');
    if (!res.ok || data?.error) throw serviceFailure({status:res.status, error:data?.error, message:data?.message});
    if (usingHost) {
      relayed.add(route);
      // 酒馆 status 只支持获取第一页，不能用同一个请求反复拉取同一页。
      if (!body && !Array.isArray(data)) return data?.data || data?.models || [];
    }
    return data;
  }

  async function models(form) {
    const c = details(form);
    cancelList();
    const controller = pending = new W.AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      let path = '/models';
      const names = new Set(), visited = new Set();
      while (path && visited.size < 10 && !visited.has(path) && names.size < 3000) {
        visited.add(path);
        const data = await send(c,path,null,controller.signal);
        const rows = Array.isArray(data) ? data : data?.data || data?.models;
        if (!Array.isArray(rows)) break;
        for (const r of rows) {
          if (c.provider === 'gemini' && Array.isArray(r.supportedGenerationMethods) &&
              !r.supportedGenerationMethods.includes('generateContent')) continue;
          const id = typeof r === 'string' ? r : r?.id || r?.name;
          if (typeof id === 'string' && id.trim() && id.length <= 512)
            names.add(c.provider === 'gemini' ? id.replace(/^models\//,'') : id);
        }
        // 只使用游标，禁止从响应里更换目标地址。
        path = data?.nextPageToken ? '/models?pageToken=' + encodeURIComponent(data.nextPageToken) :
          data?.has_more && data.last_id ? '/models?after_id=' + encodeURIComponent(data.last_id) : '';
      }
      if (pending !== controller || controller.signal.aborted) throw fail('获取模型已取消。');
      if (!names.size) throw fail('没有可选模型，可以手动填写。');
      return [...names].sort();
    } finally { clearTimeout(timer); if (pending === controller) pending = null; }
  }
  function target() {
    const { provider, url, model, enabled } = view();
    return JSON.stringify([provider, url, model, enabled]);
  }
  async function generate(messages, cap, signal) {
    const c = active;
    if (!c) throw fail('请在归档设置中确认独立 API，填写密钥后保存连接。');
    const [system,user] = messages, model = c.model;
    let path, body;
    switch (c.provider) {
      case 'gemini':
        path = '/models/' + encodeURIComponent(model) + ':generateContent';
        body = { systemInstruction:{ parts:[{text:system.content}] }, contents:[{role:'user',parts:[{text:user.content}]}],
          generationConfig:{maxOutputTokens:cap} };
        break;
      case 'claude':
        path = '/messages';
        body = { model, system:system.content, messages:[user], max_tokens:cap, stream:false };
        break;
      case 'responses':
        path = '/responses';
        body = { model, instructions:system.content, input:user.content, max_output_tokens:cap, stream:false, store:false };
        break;
      default:
        path = '/chat/completions';
        body = { model, messages, stream:false,
          [/^https:\/\/api\.openai\.com\//.test(c.url) ? 'max_completion_tokens' : 'max_tokens']:cap };
    }
    const res = await archiveTool.request(body,c.provider,signal,payload=>{
      if (active !== c || signal?.aborted) throw new ArchiveError('总结连接已更换。','stale');
      return send(c,path,payload,signal,messages);
    }, c);
    if (active !== c || signal?.aborted) throw new ArchiveError('总结连接已更换。','stale');
    if (c.provider === 'responses' && res?.status && !['completed','incomplete'].includes(res.status))
      throw new ArchiveError('总结响应未完成。');
    const text = extract(res);
    if (!text) throw new ArchiveError('独立 API 未返回总结文字，请核对协议和模型。');
    return text;
  }
  return { services, view, save, models, target, generate, dispose, forget, cancelList };
}
