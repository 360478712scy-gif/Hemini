// 只给本次酒馆扫描增加可用楼层。由原世界书判断关键词、条件、可见性和额度。
const HeminiTurnState = (() => {
  const depth = 6;
  function scan(payload) {
    const value = id => {
      const a=D.getElementById(id), b=D.getElementById(id+'_counter');
      if (!a || !b || !/^\d+$/.test(b.value) || Number(a.value)!==Number(b.value)) return;
      return Number(b.value);
    };
    const from=value('world_info_depth');
    // 逐条深度会取代宿主的动态扩搜。玩家开启最少激活数时，完全沿用酒馆算法。
    if (!(from>0 && from<depth) || value('world_info_min_activations')!==0) return;
    const lists=['characterLore','chatLore','globalLore','personaLore'].map(key=>payload?.[key]);
    if (!lists.every(Array.isArray) || lists.reduce((n,l)=>n+l.length,0)>2048) return;
    const edits=[];
    let delegated=0;
    for (const list of lists) {
      for (const [i,e] of list.entries()) {
        if (!e || e.disable || e.constant) continue;
        delegated++;
        if (e.vectorized || e.group || e.outletName || e.scanDepth!=null ||
            e.sticky || e.cooldown || e.delay || e.delayUntilRecursion || e.role>0 ||
            ![0,1,4].includes(e.position) || typeof e.content!=='string' || e.content.length>48000 ||
            /<%|{{|@@|<(?:script|iframe|UpdateVariable|StatusPlaceHolderImpl)\b/i.test(e.content) ||
            !Array.isArray(e.key) || !e.key.length || e.key.length>64 ||
            e.key.some(k=>typeof k!=='string' || !k.trim() || k.length>200 || /^\s*\/|{{|<%/.test(k)) ||
            e.keysecondary?.length || (e.useProbability && e.probability!==100)) continue;
        const desc=Object.getOwnPropertyDescriptor(list,i);
        if (!desc?.writable || desc.value!==e) return;
        delegated--;
        edits.push({list,i,e,copy:{...e,scanDepth:depth}});
      }
    }
    if (!edits.length && !delegated) return;
    // 保持世界书缓存和条目对象不动。只在事件交出的临时列表中替换引用。
    let written=0;
    try {
      for (const {list,i,copy} of edits) { list[i]=copy; written++; }
    } catch {
      for (const {list,i,e,copy} of edits.slice(0,written)) {
        try { if (list[i]===copy) list[i]=e; } catch {}
      }
      return;
    }
    return {count:edits.length,from,depth,delegated};
  }

  const own=(o,k)=>o && Object.getOwnPropertyDescriptor(o,k)?.value;
  // 只登记键名，按会话和当前候选识别，不复制、序列化或向模型发送插件存档。
  const declarations = new WeakMap();
  function stateKeys(ctx, packets = []) {
    if (!Array.isArray(ctx?.chat)) return ['astraV1'];
    const id = JSON.stringify([ctx.chatId ?? ctx.getCurrentChatId?.(),ctx.characterId,ctx.groupId]);
    let group = declarations.get(ctx.chat);
    if (group?.id !== id) {
      group = { id, keys: ['astraV1'] };
      declarations.set(ctx.chat,group);
    }
    for (const p of packets) {
      const key = own(p,'stateKey');
      if (own(p,'stateful') !== true || typeof key !== 'string' || !/^[\w.\-\u3400-\u9fff]{1,72}$/u.test(key) ||
          ['__proto__','prototype','constructor','hemini_archive','variables'].includes(key) ||
          group.keys.includes(key) || group.keys.length >= 9) continue;
      group.keys.push(key);
    }
    return group.keys;
  }
  function engineBits(m, keys = ['astraV1']) {
    const extra = own(m,'extra');
    if (!extra) return 0;
    let bits = 0;
    for (let i=0;i<keys.length;i++) {
      const record = own(extra,keys[i]);
      const value = keys[i]==='astraV1' ? own(record,'world') : record;
      if (value != null && value !== '' && (typeof value === 'string' || typeof value === 'object')) bits |= 16 << i;
    }
    return bits;
  }
  function hasRecord(m,nonempty=false) {
    const swipe=m?.swipe_id ?? 0, slots=own(m,'variables');
    if (!Number.isSafeInteger(swipe) || swipe<0 || !Array.isArray(slots)) return false;
    const state=own(own(slots,swipe),'stat_data');
    if (!state || typeof state!=='object') return false;
    if (!nonempty) return true;
    // 空的初始化容器不足以取代最近的有效状态。只确认存在字段，不读取字段值。
    for (const key in state) if (Object.hasOwn(state,key)) return true;
    return false;
  }
  const flags=new WeakMap();
  function markers(m) {
    const raw=m.mes, last=flags.get(m);
    if (last?.raw===raw) return last?.bits || 0;
    if (typeof raw!=='string' || raw.length>96000) return 0;
    let bits=0;
    if (/<(?:status|character_status|状态栏|角色状态|updatevariable|img\b|插图>|illustration>)|!\[/i.test(raw)) {
      const s=raw.replace(/^\s*(?:【reply】\s*)?<(think|thinking)>[\s\S]*?<\/\1>/i,'');
      if (!/<\/?think(?:ing)?>|<script\b|\x60{3}/i.test(s)) {
        // 只认成对非空块。状态栏占位符没有状态，不替代上轮有效资料。
        // 只认明确的图像语法，不猜测泛用标签、代码块或普通链接。图片与变量各自接替。
        if (!/<%|{{|data:\s*image\//i.test(s) &&
            (/<img\s+[^<>]{0,512}?\bsrc\s*=\s*["'][^"'<>]{1,2048}["'][^<>]{0,512}>/i.test(s) ||
             /!\[[^\]\n]{0,256}\]\([^()\s]{1,2048}\)/.test(s) ||
             /<(插图|illustration)>[^<>]{1,2048}<\/\1>/i.test(s))) bits|=8;
        const re=/<(\/?)(status(?:bar|_bar|block|_panel)?|character_status|状态栏|角色状态|updatevariable)>/gi;
        let tag='',at=0;
        for (const x of s.matchAll(re)) {
          const name=x[2].toLowerCase();
          if (!x[1]) { tag=name; at=x.index+x[0].length; }
          else {
            if (name===tag && s.slice(at,x.index).trim()) bits|=name==='updatevariable'?2:1;
            tag='';
          }
        }
      }
    }
    flags.set(m,{raw,bits});
    return bits;
  }
  function protect(chat,first,owned=null,end=chat.length-1,keys=['astraV1']) {
    const pins=new Set();
    if (!Number.isInteger(first)) return pins;
    // 只看本分支可见记录。回溯时额外允许调用方已核对卷、候选和原文的本预设隐藏楼。
    let held=0;
    const all = (16 << keys.length)-1;
    for (let i=end; i>=first && held!==all; --i) {
      const m=chat[i];
      if (!m || m.is_user || ((m.is_system || m.extra?.hemini_archive) && !owned?.has(i))) continue;
      const bits=markers(m) | (hasRecord(m,true) ? 4 : 0) | engineBits(m,keys);
      if (bits & ~held) { pins.add(i); held|=bits; }
    }
    return pins;
  }
  return {scan,hasRecord,protect,stateKeys,engineBits};
})();
