// 独立总结连接只处理归档。每种协议的地址和模型留在当前浏览器，密钥与启用凭据只在本页。
function createArchiveService(ArchiveError, serviceFailure, extract, archiveTool) {
  const storageKey = 'hemini-archive-api-v1';
  const services = [
    ['chat','OpenAI 兼容','https://api.openai.com/v1'],
    ['responses','OpenAI Responses','https://api.openai.com/v1'],
    ['gemini','Google Gemini','https://generativelanguage.googleapis.com/v1beta'],
    ['claude','Anthropic Claude','https://api.anthropic.com/v1'],
  ];
  const presets = new Map();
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
    if (presets.has(saved.chosen)) chosen = saved.chosen;
  } catch { }
  function view(provider = chosen) {
    const current = presets.get(provider) || { provider, url:services.find(([id]) => provider === id)?.[2] || '', model:'' };
    return { ...current, enabled:same(current,active), keyed:same(current,active) && !!active?.key, revision };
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
    try { W.localStorage.setItem(storageKey, JSON.stringify({ chosen, presets:Object.fromEntries(presets) })); } catch { }
    return view();
  }
  function cancelList() { pending?.abort(); pending = null; }
  function dispose() { cancelList(); active = null; revision++; }
  async function send(c,path,body,signal) {
    const headers = { Accept:'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    if (c.provider === 'claude') {
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
      if (c.key) headers['x-api-key'] = c.key;
    } else if (c.provider === 'gemini') {
      if (c.key) headers['x-goog-api-key'] = c.key;
    } else if (c.key) headers.Authorization = 'Bearer ' + c.key;
    let res;
    try {
      res = await W.fetch(c.url + path, { method:body ? 'POST' : 'GET', headers, signal, redirect:'error',
        cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer', body:body ? JSON.stringify(body) : undefined });
    } catch {
      if (signal?.aborted) throw new ArchiveError('总结请求已取消。','stale');
      throw new ArchiveError('无法连接服务。若接口不允许浏览器直连，请改用酒馆连接配置。','net');
    }
    let data;
    try { data = await res.json(); } catch { if (res.ok) throw fail('接口未返回 JSON，请核对地址和协议。'); }
    if (!res.ok || data?.error) throw serviceFailure({ status:res.status, error:data?.error });
    if (signal?.aborted) throw new ArchiveError('总结请求已取消。','stale');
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
      return send(c,path,payload,signal);
    });
    if (active !== c || signal?.aborted) throw new ArchiveError('总结连接已更换。','stale');
    if (c.provider === 'responses' && res?.status && !['completed','incomplete'].includes(res.status))
      throw new ArchiveError('总结响应未完成。');
    const text = extract(res);
    if (!text) throw new ArchiveError('独立 API 未返回总结文字，请核对协议和模型。');
    return text;
  }
  return { services, view, save, models, target, generate, dispose, cancelList };
}
