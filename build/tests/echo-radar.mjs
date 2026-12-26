// 路线二：协议层「跨轮词频雷达」离线回归测试（纯本地零外网请求）
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sliceModule(panelCode, startMarker, endMarker) {
  const a = panelCode.indexOf(startMarker);
  if (a < 0) throw new Error('找不到模块起点：' + startMarker);
  const b = panelCode.indexOf(endMarker, a + startMarker.length);
  if (b < 0) throw new Error('找不到模块终点：' + endMarker);
  return panelCode.slice(a, b);
}

function loadRadar(panelCode) {
  const ctx = { characterId: 0, name1: '林辰', name2: '黄芷晴', characters: [{ name: '黄芷晴', avatar: 'hzq.png' }] };
  const mod = vm.runInNewContext(sliceModule(panelCode, 'const HeminiEchoRadar =', 'function createProtocolUI(') + '\n({ HeminiEchoRadar })', { Intl, performance });
  return { ...mod, ctx };
}

export async function testEchoRadar({ panelCode, check }) {
  const { HeminiEchoRadar, ctx } = loadRadar(panelCode);

  // 1. 不足 3 楼或纯英文对话直接跳过（零注入）
  {
    const shortRows = [
      { msg: { role: 'user', content: '推门进去。' } },
      { msg: { role: 'assistant', content: '她微微一笑，顺手把茶杯推过来，微微眯眼，顺手扣上笔帽。'.repeat(3) } },
      { msg: { role: 'user', content: '坐下。' } },
      { msg: { role: 'assistant', content: '她微微点头，顺手合上本子，微微偏头，顺手整理袖口。'.repeat(3) } },
    ];
    check(HeminiEchoRadar.analyze(shortRows, { ctx }) === null, '跨轮词频雷达：不足 3 楼助手回复时零注入');

    const enRows = Array.from({ length: 4 }, () => ({
      msg: { role: 'assistant', content: 'She glanced quietly across the hallway, quietly tapping the wooden desk and quietly folding the old letter without a word.' },
    }));
    check(HeminiEchoRadar.analyze(enRows, { ctx }) === null, '跨轮词频雷达：非中文对话直接跳过');
  }

  // 2. 精准检出跨 3+ 楼的描写词/副词/ABB 复读，同时豁免角色名、NPC 名、世界书专名、玩家本轮物件词与标签内词
  {
    const rows = [
      { msg: { role: 'system', content: '姓名：黄芷晴；配角：叶明珠、苏清浅；道具：【青丘盟约玉牌】。' } },
      { msg: { role: 'user', content: '我把怀表和门禁卡放在桌上，问叶明珠和苏清浅关于怀表的来历。' } },
      {
        msg: {
          role: 'assistant',
          content: '<think>【局势】漫不经心漫不经心漫不经心</think><clock>18:00｜周五｜茶水间｜阴</clock>' +
            '叶明珠把怀表推到桌边，顺手理了理衣袖，顺着灯影看了一眼门禁卡。苏清浅微微皱眉，声音软绵绵地应了一声，又顺手端起杯子，目光顺着桌面滑向窗外。陈冉冉站在一旁插话，说怀表和门禁卡都不简单。',
        },
      },
      { msg: { role: 'user', content: '我追问门禁卡上的编号，把怀表翻过来给陈冉冉看。' } },
      {
        msg: {
          role: 'assistant',
          content: '叶明珠顺手接过怀表，指尖顺着表壳边缘滑过。苏清浅微微抬头，语调依旧软绵绵的，顺手把门禁卡推回你面前。陈冉冉凑过来仔细瞅了瞅怀表，顺着刻痕念出两行小字，又微微点了点头。',
        },
      },
      { msg: { role: 'user', content: '让叶明珠继续说怀表的事。' } },
      {
        msg: {
          role: 'assistant',
          content: '叶明珠顺手把怀表扣在掌心，顺着茶渍抹平桌布。苏清浅微微偏头，软绵绵地叹了口气，顺手拿过门禁卡塞进文件袋。陈冉冉笑了一声，顺着门缝往外看了一眼，压低话头继续讲怀表的旧账。',
        },
      },
      { msg: { role: 'user', content: '我把门禁卡收起来准备出门。' } },
    ];
    const worlds = [{ comment: '怀表与门禁卡', keys: ['怀表', '门禁卡', '茶水间'] }];
    const res = HeminiEchoRadar.analyze(rows, { ctx, worlds });
    check(!!res && res.words.length >= 2 && res.words.length <= 4,
      `跨轮词频雷达：精准检出 2～4 个跨轮高频词（实得：${res?.words?.join('、')}）`);
    check(res.words.includes('顺手') && res.words.includes('顺着') &&
      (res.words.includes('微微') || res.words.includes('软绵绵')),
      '跨轮词频雷达：命中顺手/顺着/微微或软绵绵等真实复读描写词');
    const forbidden = ['黄芷晴', '芷晴', '叶明珠', '明珠', '苏清浅', '清浅', '陈冉冉', '冉冉', '怀表', '门禁卡', '漫不经心', '绵绵'];
    check(forbidden.every(w => !res.words.includes(w)),
      `跨轮词频雷达：豁免人名/NPC名/专名/玩家物件/标签内词与子串重复（绝不误伤：${forbidden.filter(w => res.words.includes(w)).join(',')}）`);
    check(res.content.startsWith('<echo_radar>\n') && res.content.includes('不必生硬找近义词替换'),
      '跨轮词频雷达：输出温和防生硬换词的尾注格式');
  }

  // 3. 已在最近两楼自然停用的旧复读词不再唤醒（防粉红大象）
  {
    const mk = (extra) => ({
      msg: {
        role: 'assistant',
        content: `屋里灯光昏黄，桌角堆着几份旧账本和半凉的茶水，窗外风吹动铁皮招牌发出轻响，${extra}，两人各自记下明日碰头的地点便散了。`,
      },
    });
    const cooledRows = [
      mk('他摩挲着茶杯沿，又摩挲着袖口，反复摩挲着指节'),
      mk('她摩挲着信封折角，又摩挲着桌角，反复摩挲着瓷盏'),
      mk('老周摩挲着铜扣，又摩挲着算盘，反复摩挲着烟杆'),
      mk('众人各自收拾随身行李，把账本锁进抽屉后关灯走下楼梯'),
      mk('次日清晨街口摊贩刚支好炉子，热豆浆的香气顺风飘过石街'),
    ];
    const resCooled = HeminiEchoRadar.analyze(cooledRows, { ctx });
    check(!resCooled || !resCooled.words.includes('摩挲'),
      '跨轮词频雷达：最近两楼已自然停用的旧词绝不重新唤醒');
  }

  // 3b. 句法门禁：场景/职场/道具名词跨多楼重复也不误拦，同时保留真实动作/副词复读
  {
    const mkNoun = (i) => ({
      msg: {
        role: 'assistant',
        content: `第${i}幕里，分部行政正盯着屏幕核对前端交付单，走廊门廊的照明打在石板上，窗台挂着蕾丝与葫芦摆件；他嗤笑一声，晃了晃手腕，顺手把文件推过去。分部行政再看屏幕与前端交付，门廊照明、石板、蕾丝、葫芦都在原地。`,
      },
    });
    const nounRows = [mkNoun(1), mkNoun(2), mkNoun(3), mkNoun(4)];
    const resNoun = HeminiEchoRadar.analyze(nounRows, { ctx });
    const nouns = ['屏幕', '分部', '前端', '交付', '行政', '蕾丝', '葫芦', '石板', '门廊', '照明'];
    check(!!resNoun && resNoun.words.some(w => ['嗤笑', '晃了晃', '顺手'].includes(w)) &&
      nouns.every(n => !resNoun.words.includes(n)),
      `跨轮词频雷达：句法门禁 100% 拦住场景/职场/道具名词（实得：${resNoun?.words?.join('、')}）`);
  }

  // 4. 人名后面跟着“起身、开口、下楼、出去”时，不能把人名当成重复词报出去
  {
    const acts = ['起身去倒水', '开口问他饿不饿', '下楼取了快递', '出去接了个电话', '过来拍掉他肩上的灰', '住了嘴'];
    const bad = [];
    for (const names of [['知夏', '晚晴', '青瓷'], ['温岚', '许愿', '白露'], ['小满', '安宁', '圆圆'], ['师父', '队长', '管家'], ['爱丽丝', '莉莉丝', '小泉真昼']]) for (const say of [false, true]) {
      const list = Array.from({ length: 5 }, (_, k) => ({ msg: { role: 'assistant', content: names.map((n, i) => `${n}${acts[(i + k) % 6]}。${say ? `\n<say ${n} 女/>“今天轮到谁洗碗？”\n` : ''}${n}${acts[(i + k + 3) % 6]}，顺手关了灯。`).join('') + '窗外的雨一直没停，几个人围着小桌子坐了一圈。' } }));
      const words = HeminiEchoRadar.analyze(list, { ctx, worlds: [] })?.words || [];
      if (!words.includes('顺手') || words.some(w => names.some(n => n.includes(w)))) bad.push(names[0] + '：' + words.join('、'));
    }
    check(!bad.length, '跨轮词频雷达：人名不报、该报的照报（' + bad.join('；') + '）');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const panelCode = fs.readFileSync(path.join(ROOT, 'dist', '设置面板.js'), 'utf8');
  let pass = 0;
  const fails = [];
  await testEchoRadar({ panelCode, check: (ok, msg) => { if (ok) pass++; else fails.push(msg); } });
  console.log(`跨轮词频雷达：通过 ${pass} 项${fails.length ? '，失败：\n- ' + fails.join('\n- ') : '，全部通过'}`);
  process.exit(fails.length ? 1 : 0);
}
