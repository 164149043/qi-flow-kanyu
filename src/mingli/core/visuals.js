import { WUXING_SHENG, WUXING_KE } from './data.js';

export const elements = Object.keys(WUXING_SHENG);

// 五行图和文字标注共用方向，避免把“我克”和“克我”对调。
export const edges = elements.flatMap(from => [
  {from, to: WUXING_SHENG[from], type:'生'},
  {from, to: WUXING_KE[from], type:'克'},
]);

export function relationPositions(chart, relation) {
  return relation.pillars.map(name => chart.pillars.findIndex(p => p.name === name + '柱'))
    .sort((a,b) => a-b);
}

export function yearBounds(chart) {
  const list = chart.dayun.list;
  return { min: list[0].startYear, max: Math.max(2100, list.at(-1).endYear) };
}

export function yearColumns(chart, detail) {
  return chart.pillars.map(p => ({
    name: p.name, gz: p.gz,
    actions: detail.acts.filter(a => a.pillar === p.name).map(a => a.text),
  }));
}

export function compareElements(A, B) {
  return elements.map(element => {
    const a = A.wuxing.scores[element], b = B.wuxing.scores[element];
    return {element, a, b, diff: +(a-b).toFixed(1),
      aLikes:A.yongshen.fuyi.yong.includes(element),
      bLikes:B.yongshen.fuyi.yong.includes(element)};
  });
}
