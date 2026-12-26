import { liuNianDetail } from './liunian.js';
import { compareElements } from './visuals.js';

export function annual(chart, year) {
  if (year < chart.dayun.list[0].startYear) return year+' 年早于出生年，略过此年的分析。';
  const d=liuNianDetail(chart,year);
  const period=d.dy ? '行'+d.dy.ganZhi+'大运' : year<chart.dayun.list[1].startYear?'尚未起运':'已超出所排大运';
  const links=d.acts.map(a=>a.pillar+'见'+a.text).join('、');
  const extra=d.dyActs.map(a=>a.text).join('、');
  return `${year} 年（${d.gz}）${period}。流年天干为${d.ss}，地支本气为${d.zhiSS}。${links || '与原局未见所列作用'}。${extra ? extra+'。':''}`;
}

function support(c) {
  const s=c.strength;
  const scores=c.wuxing.scores;
  const peak=Math.max(...Object.values(scores));
  const leading=Object.keys(scores).filter(w=>scores[w]===peak).join('、');
  return `日主为${c.dayGan}${c.dayWuxing}。本页按月支双倍、其他地支按藏干分配的规则计分。${s.dayWuxing} ${scores[s.dayWuxing]} 分与${s.yinWuxing} ${scores[s.yinWuxing]} 分合计占 ${s.pct}%，按扶抑法标为「${s.label}」。${leading}得分最高（${peak} 分）。分值不代表现实能力，也不能直接推导出需要补什么。`;
}

export function reading(chart, pair, year) {
  if (!pair) {
    const ys=chart.yongshen;
    const roots=ys.tonggen.roots;
    const links=chart.relations.map(r=>r.pillars.join('、')+'柱的'+r.type);
    return [
      ['日主与分布',support(chart)],
      ['格局与取用',`${chart.geju.main}，${chart.geju.via}。按本页通根规则，${roots.length?'见根于'+roots.join('、'):'四支未见根'}。扶抑法从强弱出发，列出${ys.fuyi.yong.join('、')}。${ys.tiaohou?'调候法侧重寒暖燥湿，列出'+ys.tiaohou.yong.join('、')+'。':''}${ys.congGe?'本页还标注了从势倾向，需分开看待。':''}`],
      ['原局关系',links.length?'可对照四柱连线查看'+links.join('，')+'。相合是否成化，还需考虑月令等条件。':'本页规则未检出所列干支关系。'],
      ['所选流年',annual(chart,year)],
    ];
  }
  const diff=compareElements(pair.A,pair.B).sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff))[0];
  return [
    ['甲方',support(pair.A)],
    ['乙方',support(pair.B)],
    ['双方对照',(diff.diff?`分差最大的一项为${diff.element}，甲方 ${diff.a} 分，乙方 ${diff.b} 分。`:'双方五行得分相同。')+
      '合盘参考分由条目加减得出，不能用来预测关系成败。可结合日常相处讨论双方的沟通方式与实际需要。'],
    ['甲方流年',annual(pair.A,year)],['乙方流年',annual(pair.B,year)],
  ];
}
