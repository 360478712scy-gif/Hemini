// 协议层「跨轮词频雷达」：只读扫描最近 3～5 楼助手正文，本地零费用检出连续反复冒头的非专名描写词，
// 仅在请求尾部挂一条简短提醒（不改前文前缀缓存、不动角色名/世界书专名/玩家本轮用词）。
const HeminiEchoRadar = (() => {
  const SEG = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' }) : null;

  const SURNAME_SET = new Set([
    ...'赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳酆鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元卜顾孟平黄和穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴谈宋茅庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣贲邓郁单杭洪包诸左石崔吉钮龚程嵇邢滑裴陆荣翁荀羊於惠甄曲家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘钭厉戎祖武符刘景詹束龙叶幸司韶郜黎薄印宿白怀蒲邰从鄂索咸籍赖卓蔺屠蒙池乔阴郁胥能苍双闻莘党翟谭贡劳逄姬申扶堵冉宰郦雍郤璩桑桂濮牛寿通边扈燕冀郏浦尚农温别庄晏柴瞿阎充慕连茹习宦艾鱼容向古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄阙东欧殳沃利蔚越夔隆师巩厍聂晁勾敖融冷辛阚那简饶空曾毋沙乜养鞠须丰巢关蒯相查后荆红游竺权逯盖益桓',
    '上官', '欧阳', '夏侯', '诸葛', '闻人', '东方', '赫连', '皇甫', '尉迟', '公羊',
    '澹台', '公冶', '宗政', '濮阳', '淳于', '单于', '太叔', '申屠', '公孙', '仲孙',
    '轩辕', '令狐', '钟离', '宇文', '长孙', '慕容', '鲜于', '闾丘', '司徒', '司空', '涂山', '青丘',
  ]);

  const STOP = new Set((
    '自己 咱们 我们 你们 他们 她们 它们 大家 对方 彼此 别人 某人 你的 我的 她的 他的 它的 这个 那个 这些 那些 这里 那里 这边 那边 这么 那么 什么 怎么 怎样 哪儿 哪里 谁的 ' +
    '因为 所以 但是 不过 可是 然而 虽然 既然 如果 要是 哪怕 就算 或者 还是 而且 并且 甚至 另外 此外 只是 只要 只有 已经 曾经 正在 刚刚 刚才 现在 目前 以后 之后 之前 然后 接着 于是 同时 一直 始终 依然 仍然 本来 原本 其实 确实 实在 当然 肯定 大概 也许 或许 可能 应该 必须 需要 只能 只好 不能 不会 没有 不是 就是 都是 也是 还有 也有 不要 不用 不必 完全 根本 几乎 简直 有点 有些 一点 一些 一下 一声 一眼 一阵 一道 一块 一片 一只 一张 一根 一条 一把 一个 几个 不少 很多 许多 所有 全部 整个 一切 任何 每个 各种 这样 那样 一样 一般 同样 普通 正常 ' +
    '今天 明天 昨天 今晚 明早 上午 中午 下午 傍晚 晚上 夜里 深夜 清晨 早上 凌晨 周一 周二 周三 周四 周五 周六 周日 周末 分钟 小时 时候 时间 地方 位置 方向 旁边 身边 面前 眼前 身后 背后 里面 里头 外面 外头 上面 下面 底下 中间 周围 附近 远处 近处 门口 门外 门边 窗边 桌上 地上 床上 手里 手中 怀里 心里 心中 脑海 嘴里 脸上 身上 眼里 眼中 耳边 脚边 脚下 头顶 ' +
    '知道 觉得 以为 认为 明白 清楚 记得 发现 看到 看见 听到 听见 看着 望着 盯着 说着 问道 回答 开口 说道 说话 声音 话音 目光 眼神 视线 脸色 表情 神色 动作 反应 情况 事情 问题 意思 道理 规矩 条件 办法 主意 打算 决定 准备 开始 继续 结束 完成 处理 解决 离开 回来 回去 过去 过来 出来 进去 起来 下来 上去 下去 转身 回头 抬头 起身 坐下 站起 走近 伸手 抬手 举起 放下 拿出 掏出 摸出 接过 递过 推开 关上 打开 拉住 握住 按住 抓住 手指 双手 手臂 肩膀 下巴 脸颊 嘴角 唇角 眼睛 眉头 头发 衣服 脚步 气息 呼吸 空气 味道 温度 光线 灯光 颜色 白色 黑色 红色 蓝色 绿色 黄色 灰色 东西 家伙 女人 男人 女孩 男孩 少年 少女 姑娘 老板 先生 小姐 大人 主人 客人 有人 没人 不到 没法 无法 竟然 居然 反而 倒是 毕竟 反正 至少 至于 关于 对于 通过 经过 带着 拿着 留在 坐在 站在 躺在 走在 跑向 走进 走出 走到 来到 回到 转向 看向 望向 听完 说完 走回 拿去 带来 传来 露出 显得 看起来 像是 仿佛 似乎 好像 像个 变成 成为 算是 属于 包括 加上 用来 重新 看看 听听 想想 说说 问问 走走 坐坐 试试 等等 找找 聊聊 摸摸 拍拍 笑笑 站起身 看了一眼 工作 电脑 邮件 文件 键盘 电话 会议 公司 部门 办公 办公室 工位 总监 出差 物资 帐篷 酒馆'
  ).split(/\s+/));

  const LEX_PARTICLE_OK = new Set(
    '顺着 随着 沿着 透着 泛着 藏着 压着 贴着 靠着 撑着 端着 捏着 攥着 眯着 勾着 扬着 抿着 垂着 敛着 晃着 摇着 咬着 舔着 揉着 搓着 蹭着 拍着 敲着 点着 挂着 裹着 披着'.split(/\s+/)
  );
  const STYLE_ADV_VERBS = new Set(
    '顺手 顺着 顺势 随手 随着 随后 径直 干脆 立刻 微微 轻轻 淡淡 缓缓 默默 悄悄 暗暗 隐隐 冷冷 静静 深深 懒懒 低头 垂眼 抬眼 边缘 阴影 泛起 弥漫 审视 摩挲 敲击 轻敲 轻笑 淡笑 嗤笑 冷哼 轻嗤 挑眉 勾唇 抿唇 垂眸 敛眸 搭在 停在 落在 两下 直接 主动 下意识 忍不住 不由得 自顾自 漫不经心 饶有兴致 似笑非笑 似有若无 若有似无 不动声色 慢条斯理 不紧不慢 意味深长 若有所思 微不可察 轻描淡写 若无其事 软绵绵 湿漉漉 圆滚滚 干巴巴 冷冰冰 笑眯眯 慢悠悠 亮晶晶 看了看 顿了顿 笑了笑 摇了摇 点了点 撇了撇 挑了挑 眯了眯 皱了皱 咬了咬 拍了拍 理了理 整了整 抿了抿 扬了扬 偏了偏 歪了歪'.split(/\s+/)
  );
  const BAD_EDGE = /^[的得地了着过吗呢吧啊呀哦嗯嘛之乎者也而且于以]|(?:[的得地了着过吗呢吧啊呀哦嗯嘛])$/;
  const NUM_RE = /^[一二两三四五六七八九十百千万零半几每各第这那][一二两三四五六七八九十百千万零第个只张块根条把座间次遍回天日年月岁分秒步米寸斤成倍层楼卷页份套群排栋辆件杯瓶坛串碗口声眼]+$/;
  const CONCRETE_END = /[馆店厅室区街城镇村桥林山谷洞楼层门窗桌椅床箱袋包杯瓶剑刀牌卡书纸单表屏幕机车服衣衫鞋帽套袜裤裙墙壁石木草树水火风雪云雾尘土沙铁铜银金玉灯池坡滩崖槽架柜凳棚帐鸟猫狗狼虫鱼花叶果肉酒茶饭面汤药币钱矿膀羽毛爪尾角蹄翼鳞肤肌骨脉筋部端廊板丝芦笔镜轴]/;
  const MANNER_BOOST = /^(?:([\u4e00-\u9fff])\1|[\u4e00-\u9fff]([\u4e00-\u9fff])\2|([\u4e00-\u9fff])了\3)$/;
  const CJK_WORD = /^[\u4e00-\u9fff]{2,4}$/;
  const NON_PROSE_BLOCKS = /<(?:think(?:ing)?|turn_note|turn_report|clock|options|mind(?:_log|_veil)?|lang_draft|UpdateVariable|StatusBar|StatusPlaceHolderImpl|lust_panel|events|action|行动选项|echo_radar)\b[^>]*>[\s\S]*?<\/(?:think(?:ing)?|turn_note|turn_report|clock|options|mind(?:_log|_veil)?|lang_draft|UpdateVariable|StatusBar|StatusPlaceHolderImpl|lust_panel|events|action|行动选项|echo_radar)\s*>/gi;

  function textOf(content) {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return content.map(p => (p?.type === 'text' ? p.text : '')).join('\n');
    return '';
  }

  function stripProse(raw) {
    if (typeof raw !== 'string' || !raw) return '';
    return raw
      .replace(NON_PROSE_BLOCKS, ' ')
      .replace(/<say\b[^>]*>/gi, ' ')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/^#{1,6}\s+.*$/gm, ' ')
      .replace(/<[^>]+>/g, ' ');
  }

  function segmentWords(text) {
    const out = [];
    if (SEG) {
      let last = null, prev = ''; out.bounds = new Set();
      for (const p of SEG.segment(text)) {
        if (last) { last.next = p.segment; last = null; }
        if (p.isWordLike && CJK_WORD.test(p.segment)) out.push(last = { w: p.segment, i: p.index, prev, next: '' });
        prev = p.segment; out.bounds.add(p.index);
      }
      return out;
    }
    for (const m of text.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
      const run = m[0], base = m.index;
      for (let k = 0; k + 2 <= run.length; k += 2) out.push({ w: run.slice(k, k + 2), i: base + k });
    }
    return out;
  }

  function addNameVariants(set, name) {
    const n = String(name || '').trim();
    if (!CJK_WORD.test(n)) return;
    set.add(n);
    if (n.length === 3 && SURNAME_SET.has(n[0])) {
      const given = n.slice(1);
      if (!STOP.has(given) && !STYLE_ADV_VERBS.has(given)) set.add(given);
    } else if (n.length === 4 && SURNAME_SET.has(n.slice(0, 2))) {
      const given = n.slice(2);
      if (!STOP.has(given) && !STYLE_ADV_VERBS.has(given)) set.add(given);
    }
  }

  function collectExempt(rows, { ctx, worlds, floors }) {
    const hard = new Set();
    if (ctx?.name1) addNameVariants(hard, ctx.name1);
    if (ctx?.name2) addNameVariants(hard, ctx.name2);
    const card = ctx?.characters?.[ctx?.characterId];
    if (card?.name) addNameVariants(hard, card.name);
    // 对白标记、心声标记里写着说话人的名字，这是最可靠的一份名单；名字被拆成的小段也一并放行
    for (let i = rows.length - 1, left = 8; i >= 0 && left; i--) {
      const m = rows[i]?.msg || rows[i];
      if (m?.role !== 'assistant') continue;
      left--;
      for (const t of textOf(m.content).matchAll(/<(?:say|mind|mind_veil)[ \t　]+(?:name\s*=\s*["']?)?([\u4e00-\u9fff·]{2,12})/gi)) {
        hard.add(t[1]); addNameVariants(hard, t[1]);
        for (const part of t[1].split('·')) { hard.add(part); for (const tok of segmentWords(part)) hard.add(tok.w); }
      }
    }
    if (Array.isArray(worlds)) {
      for (const e of worlds) {
        if (!e) continue;
        const fields = [e.comment, e.name, ...(Array.isArray(e.key) ? e.key : []), ...(Array.isArray(e.keys) ? e.keys : [])];
        for (const f of fields) {
          if (typeof f !== 'string' || !f.trim()) continue;
          for (const part of f.split(/[\s,，、/|·]+/)) {
            addNameVariants(hard, part);
            for (const tok of segmentWords(part)) if (!STYLE_ADV_VERBS.has(tok.w)) hard.add(tok.w);
          }
        }
      }
    }

    const settingParts = [];
    const userParts = [];
    let setLen = 0;
    for (let i = 0; i < rows.length && setLen < 16000; i++) {
      const r = rows[i], m = r?.msg || r;
      if (!m || m.role !== 'system' || r?.owner || r?.tail) continue;
      const t = textOf(m.content);
      if (!t) continue;
      settingParts.push(t.slice(0, 16000 - setLen));
      setLen += t.length;
    }
    for (let i = rows.length - 1; i >= 0 && userParts.length < 4; i--) {
      const r = rows[i], m = r?.msg || r;
      if (!m || m.role !== 'user') continue;
      const t = textOf(m.content);
      if (t) userParts.push(t);
    }
    const settingText = settingParts.join('\n').slice(0, 16000);
    for (const m of settingText.matchAll(/(?:姓名|角色名|名字|昵称|称号|Name)\s*[：:=]\s*["“]?([\u4e00-\u9fff]{2,4})/gi)) addNameVariants(hard, m[1]);
    for (const m of settingText.matchAll(/<([\u4e00-\u9fff]{2,6})>/g)) addNameVariants(hard, m[1]);
    for (const m of settingText.matchAll(/[「《【]([\u4e00-\u9fff]{2,6})[」》】]/g)) addNameVariants(hard, m[1]);

    // 玩家最近 4 轮发言里提到的词一律放行（除纯描写副词外），绝不把当前剧情关键物件误判为复读词。
    for (const ut of userParts) {
      for (const tok of segmentWords(stripProse(ut).slice(-1600))) {
        if (!STYLE_ADV_VERBS.has(tok.w)) hard.add(tok.w);
      }
    }

    // 自动识别正文中反复作为主语/发言者出现的新人名（如临时 NPC），防止把 NPC 名字当高频复读词。
    const joined = floors.join('\n');
    const subj = new Map();
    for (const m of joined.matchAll(/(?:^|[，。！？\n“”「」\s])([\u4e00-\u9fff]{2,3})(?=(?:[说道问答笑叹哼嘀咕开口抬头低头转身看向望向伸手抬手走近起身坐下抿唇挑眉微微轻轻直接]|[，、]?(?:的|把|将|朝|对|向|冲|给|在|从|也|又|便|才|正|却|没|不|一)))/g)) {
      const cand = m[1];
      if (STOP.has(cand) || STYLE_ADV_VERBS.has(cand)) continue;
      if (cand.length === 3 && SURNAME_SET.has(cand[0])) subj.set(cand, (subj.get(cand) || 0) + 1);
      else if (cand.length === 2 && !BAD_EDGE.test(cand) && /[：:]\s*[“「]/.test(joined.slice(m.index, m.index + 12))) subj.set(cand, (subj.get(cand) || 0) + 1);
    }
    for (const [n, c] of subj) if (c >= 2) addNameVariants(hard, n);

    return hard;
  }

  function analyze(rows, opts = {}) {
    if (!Array.isArray(rows) || !rows.length) return null;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const floors = [];
    for (let i = rows.length - 1; i >= 0 && floors.length < 5; i--) {
      const r = rows[i], m = r?.msg || r;
      if (!m || m.role !== 'assistant' || m.tool_calls) continue;
      if (typeof HeminiResponse!=='undefined' && !HeminiResponse.protectedReply(m)) {
        let j=i-1;
        while (j>=0 && (rows[j]?.msg || rows[j])?.role==='system') j--;
        const prev=rows[j]?.msg || rows[j];
        if (prev?.role==='user' && HeminiResponse.serviceOnly(m.content,prev.content)) continue;
      }
      const prose = stripProse(textOf(m.content)).trim().slice(-6000);
      if (prose.length >= 60) floors.unshift(prose);
    }
    if (floors.length < 3) return null;
    // 非中文对话（如纯英文卡）直接跳过，不做中文词频统计。
    const totalHan = floors.reduce((n, s) => n + (s.match(/[\u4e00-\u9fff]/g)?.length || 0), 0);
    if (totalHan < 150) return null;

    const hardExempt = collectExempt(rows, { ctx: opts.ctx, worlds: opts.worlds, floors });
    const agg = new Map(), near = new Map();
    // 像名字的词：多半站在句子开头当主语，或者总和同一个词连在一起（名字被拆开了）
    const likeName = (w) => {
      const s = near.get(w); if (!s) return false;
      const most = (m) => Math.max(0, ...m.values());
      return s.head >= s.n * 0.5 || s.n >= 3 && (most(s.prev) >= s.n * 0.8 || most(s.next) >= s.n * 0.8);
    };

    floors.forEach((t, idx) => {
      const seen = new Map();
      const hints = new Map();
      const words = segmentWords(t), bounds = words.bounds;
      for (const { w, i, prev, next } of words) {
        seen.set(w, (seen.get(w) || 0) + 1);
        const after = t.slice(i + w.length, i + w.length + 2);
        const before = t.slice(Math.max(0, i - 2), i);
        let h = hints.get(w);
        if (!h) hints.set(w, h = { adv: 0, verb: 0, noun: 0 });
        if (after[0] === '地') h.adv++;
        if (/^[着了起出过住下开]$/.test(next ?? '')) h.verb++;
        const side = near.get(w) || { n: 0, head: 0, prev: new Map(), next: new Map() }; near.set(w, side); side.n++;
        if (!prev || !/[\u4e00-\u9fff]/.test(prev)) side.head++; else side.prev.set(prev, (side.prev.get(prev) || 0) + 1);
        if (/^[\u4e00-\u9fff]+$/.test(next || '')) side.next.set(next, (side.next.get(next) || 0) + 1);
        if (/(?:这|那|个|只|张|块|根|条|把|座|间|在|进|到|从|把)$/.test(before)) h.noun++;
      }
      // 补捕 A了A（顿了顿/笑了笑/看了看）与 ABB（软绵绵/湿漉漉/圆滚滚）
      for (const m of t.matchAll(/([\u4e00-\u9fff])了\1|[\u4e00-\u9fff]([\u4e00-\u9fff])\2/g)) {
        const w = m[0];
        if (bounds && w[1] !== '了' && !bounds.has(m.index)) continue;
        if (!/[的了着在是我你他她它这那]/.test(w[0])) seen.set(w, (seen.get(w) || 0) + 1);
      }
      for (const [w, c] of seen) {
        let a = agg.get(w);
        if (!a) agg.set(w, a = { floors: 0, total: 0, lastIdx: -1, adv: 0, verb: 0, noun: 0 });
        a.floors++;
        a.total += c;
        a.lastIdx = idx;
        const h = hints.get(w);
        if (h) { a.adv += h.adv; a.verb += h.verb; a.noun += h.noun; }
      }
    });

    const scored = [];
    for (const [w, a] of agg) {
      if (STOP.has(w) || hardExempt.has(w)) continue;
      if (NUM_RE.test(w)) continue;
      if (BAD_EDGE.test(w) && !LEX_PARTICLE_OK.has(w)) continue;
      // 最近两楼都没再冒头的旧词不唤醒，避免粉红大象效应。
      if (a.lastIdx < floors.length - 2) continue;
      const isStyleLex = STYLE_ADV_VERBS.has(w);
      const isManner = MANNER_BOOST.test(w) || isStyleLex;
      const isFourIdiom = w.length === 4 && !CONCRETE_END.test(w.at(-1)) && a.noun === 0 && (a.adv > 0 || a.verb > 0 || /^[不无若似微轻慢漫自一半有没]/.test(w));
      // 句法门禁：普通 2～3 字非风格词必须有真实副词/动词用法（后接“地”或“着/了/起/出/过/住/下/开”>=2次），
      // 彻底拦住各类场景/职场/道具名词（如屏幕/分部/前端/交付/行政/蕾丝/葫芦/石板/门廊/照明），无需无穷扩词典。
      if (!isManner && !isFourIdiom && a.adv === 0 && a.verb < 2) continue;
      if (CONCRETE_END.test(w.at(-1)) && a.adv === 0 && !isStyleLex) continue;
      if (!isStyleLex && a.adv === 0 && !isFourIdiom && likeName(w)) continue;
      const minTotal = (isManner || isFourIdiom) ? 3 : 5;
      const passed = (a.floors >= 3 && a.total >= minTotal) ||
        (a.floors >= 2 && a.total >= 6 && (isManner || isFourIdiom) && a.lastIdx === floors.length - 1);
      if (!passed) continue;

      let score = a.floors * 2.2 + Math.min(a.total, 18) * 0.75;
      if (isManner || isFourIdiom) score *= 1.65;
      if (a.adv > 0 || a.verb >= 2) score *= 1.25;
      if (a.noun >= 2 && a.adv === 0 && !isStyleLex) score *= 0.35;
      if (score >= 9.0) scored.push({ w, score: Number(score.toFixed(1)), floors: a.floors, total: a.total });
    }

    scored.sort((a, b) => b.score - a.score || b.w.length - a.w.length || b.total - a.total);
    // 先在全量候选中去重子串（例如同时命中「软绵绵」与「绵绵」时优先留更完整的长词），最后再截 Top 4。
    const deduped = [];
    for (const item of scored) {
      const subIdx = deduped.findIndex(x => x.w.includes(item.w) || item.w.includes(x.w));
      if (subIdx >= 0) {
        if (item.w.length > deduped[subIdx].w.length && item.score >= deduped[subIdx].score * 0.7) {
          deduped[subIdx] = item;
        }
        continue;
      }
      deduped.push(item);
    }
    const picked = deduped.slice(0, 4);

    if (!picked.length) return null;
    const words = picked.map(x => x.w);
    const body = `近几轮反复出现：${words.join('、')}。本轮直接用具体动作、停顿或白话细节自然带过，不必生硬找近义词替换。`;
    const content = `<echo_radar>\n${body}\n</echo_radar>`;
    const ms = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(2));
    return { words, body, content, stats: { words, hits: picked, scannedFloors: floors.length, ms } };
  }

  return { analyze };
})();
