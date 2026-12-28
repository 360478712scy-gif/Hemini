// 只改变助手楼的显示。候选、导出、复制原文及下次发包均沿用酒馆里的原始消息。
// Gemini 给出的界面短句。只拼接本机枚举值和计数，不展示模型原文、报错或思考内容。
const HeminiRetryCopy = Object.freeze({
    title:'本轮未收到正文', apology:'仅收到一段模板道歉', explanation:'回复仅含拒答说明', filter:'服务返回了内容过滤提示',
    notice:'仅收到一条服务提示', empty:'未返回任何正文内容', connection:'连接或内容接收未完成',
    streaming:'正在接收回复', length:'输出达到上限', interrupted:'生成已停止',
    mixed:'起初{first}，最终{last}', attempts:'已为你自动重试{n}次', next:'你可以稍后重新生成本轮回复',
    details:'查看诊断详情', log:'导出错误日志', original:'查看原回复',
});
function createRetryView(ctxNow) {
  const copy=HeminiRetryCopy;
  const css = [
    '#chat .mes[data-hemini-reply]:not([data-hemini-reply=empty])>.mes_block>:is(.mes_text,.mes_reasoning_details,[data-hemini-parsed-slate]){display:none!important}',
    '#chat .mes[data-hemini-reply=pending] :is(.swipe_left,.swipeRightBlock,.mes_timer,.tokenCounterDisplay,.mes_swipe_picker){visibility:hidden!important}',
    '#chat .mes[data-hemini-reply] [data-hemini-diagnosis]{font-size:.94em;line-height:1.65;overflow-wrap:anywhere;color:inherit;padding:.9em 1em;margin:.55em 0 1em;border-inline-start:2px solid color-mix(in srgb,#c4903f 70%,currentColor);background:color-mix(in srgb,currentColor 4%,transparent)}',
    '#chat [data-hemini-diagnosis] strong{font-family:var(--mainFontFamily,serif);font-weight:600;letter-spacing:.09em}',
    '#chat [data-hemini-diagnosis] small{display:block;opacity:.78;margin-top:.3em;line-height:1.6}',
    '#chat [data-hemini-diagnosis] footer{display:flex;flex-wrap:wrap;gap:.2em 1.2em;margin-top:.55em}',
    '#chat [data-hemini-diagnosis] button{color:inherit;appearance:none;font:inherit;font-size:.92em;cursor:pointer;background:none;border:0;border-bottom:1px solid currentColor;border-radius:0;min-height:34px;padding:.15em 0}',
    '#chat [data-hemini-pending]{min-height:1.7em;line-height:1.7;opacity:.7}',
  ].join('');
  let target;
  function clear() {
    const old=target;
    target=null;
    if (old) {
      old.row.removeAttribute('data-hemini-reply');
      old.box.remove();
    }
  }
  function show(t, pending, streaming=false, blank=false) {
    if (t.originalShown) return;
    const ctx=ctxNow(), id=t.floor+1, m=ctx?.chat?.[id];
    if (!m || ctx.chat!==t.scope.chat || ctx.chat.at(-1)!==m || m.is_user || m.is_system ||
        (!streaming && (m!==t.reply || heminiStamp(m.mes)!==t.replyStamp)) ||
        (streaming && ctx.streamingProcessor?.messageId!==id) || m.extra?.media?.length || m.extra?.image) return clear();
    const row=D.querySelector('#chat .mes.last_mes[mesid="'+id+'"]');
    const text=row?.querySelector?.(':scope > .mes_block > .mes_text');
    if (!text?.isConnected || row.querySelector('.edit_textarea,.reasoning_edit_textarea')) return;
    const mode=pending?'pending':blank || 'diagnosis';
    // 不把推荐文案写进回复。不开重试也能看到入口，安装后不再推荐。
    const suggest = (t.result.apologyOnly || t.result.explanationOnly) && !t.result.bodyPresent &&
      !pending && t.result.ended && t.result.rendered && typeof heminiAddon !== 'undefined' && !heminiAddon.installed();
    if (target?.t===t && target.box.isConnected && target.mode===mode && target.suggest===suggest) return;
    clear();
    const box=D.createElement('aside');
    const add=(parent,tag,content)=>{
      const node=D.createElement(tag);
      node.textContent=content; parent.appendChild(node);return node;
    };
    if (suggest) {
      box.setAttribute('data-hemini-addon', '');
      const link=add(box,'button','前往创意工坊查看「插件破限」');
      link.type='button';
      link.style.cssText='cursor:pointer;font:inherit;color:inherit;background:none;border:0;padding:.5em 0;text-decoration:underline;text-underline-offset:.25em';
      link.addEventListener('click',e=>{ e.preventDefault(); e.stopPropagation(); heminiAddon.open(); });
    }
    if (mode==='suggest') {
      if (suggest) { text.after(box); target={row,box,t,mode,suggest}; }
      return;
    }
    if (mode==='saved') {
      const saved=HeminiResponse.savedText(m.mes);
      if (!saved || text.querySelector('[data-hm-original]')) return;
      const fold=add(box,'details','');
      fold.setAttribute('data-hemini-saved','');
      add(fold,'summary','正文已保存，展开查看');
      const body=add(fold,'div',saved);
      body.style.whiteSpace='pre-wrap';
      text.before(box);
      target={row,box,t,mode,suggest};
      return;
    }
    add(box,'style',css);
    if (pending) {
      box.setAttribute('data-hemini-pending','');
      add(box,'span','…');
    } else {
      const report=t.report;
      const first=report.attempts?.[0]?.reason || report.retryFirst;
      const last=blank ? (t.result.upstream==='length' ? 'length' : t.result.upstream==='blocked' ? 'filter' :
        report.retryCause || reason(t.result)) : report.retryCause || reason(t.result);
      box.setAttribute('data-hemini-diagnosis','');
      box.setAttribute('role','status');
      add(box,'strong',copy.title);
      add(box,'div',(first && first!==last && copy[first] ? copy.mixed.replace('{first}',copy[first]).replace('{last}',copy[last]) : copy[last])+'。');
      add(box,'small',(report.retryAttempt ? copy.attempts.replace('{n}',report.retryAttempt)+'。' : '')+copy.next+'。');
      const actions=add(box,'footer','');
      for (const [label,action] of [[copy.log,()=>protocolEngine.action('logSave')],[copy.details,()=>protocolEngine.open('health')],[copy.original,()=>{t.originalShown=true;clear();}]]) {
        if (blank && label===copy.original) continue;
        const button=add(actions,'button',label);
        button.type='button';
        button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();action();});
      }
    }
    text.before(box);
    target={row,box,t,mode,suggest};
    row.setAttribute('data-hemini-reply',mode);
  }
  function reason(o) {
    return o.apologyOnly?'apology':o.explanationOnly?'explanation':o.contentFilter?'filter':o.pgNotice?'notice':o.failed?'connection':'empty';
  }
  function update(t, pending=false) {
    try {
      const o=t?.result, r=t?.report;
      // 仅给本轮确实没收到正文的助手楼加提示，不替换原消息，不隐藏卡片自己的组件。
      if (!o || o.tool || o.upstream === 'tool' || o.conflict || o.stopped || o.recoveredChars) return clear();
      if (r?.trusted && r.channel?.path === 'direct' && o.ended && o.rendered &&
          typeof t.reply?.mes==='string') {
        if (HeminiResponse.emptyBody(t.reply.mes,false,t.expected?.cardLead,t.expected?.slate)) { show(t,false,false,'empty'); return; }
        if (o.bodyPresent && o.suspectedLoss) { show(t,false,false,'saved'); return; }
      }
      if (!t.originalShown && !pending && (o.apologyOnly || o.explanationOnly) && !o.bodyPresent &&
          o.ended && o.rendered && (r.retrySkip || !r.retryAttempt) && typeof heminiAddon !== 'undefined' && !heminiAddon.installed()) {
        show(t,false,false,'suggest'); return;
      }
      if (t.originalShown || r.retrySkip || o.bodyPresent ||
          !(o.apologyOnly || o.explanationOnly || o.pgNotice)) { clear(); return; }
      if (pending) show(t,true);
      else if (r.retryAttempt && ['repeat','failed'].includes(r.retry)) show(t,false);
      else clear();
    } catch { clear(); }
  }
  function beforePaint(t, hold) {
    try {
      if (hold) show(t,true,true);
      else if (target?.mode==='pending') clear();
    } catch { clear(); }
  }
  return { clear, update, reason, beforePaint };
}
