import { it, expect } from 'vitest';
import { buildChart } from '../src/mingli/core/chart.js';
import { liuNianDetail } from '../src/mingli/core/liunian.js';
import { edges, elements, relationPositions, compareElements, yearColumns, yearBounds } from '../src/mingli/core/visuals.js';
import { comparison, relationPicker, cyclePanel, timeline } from '../src/mingli/visuals.js';

const a = buildChart({year:1990,month:1,day:8,hour:12});
const b = buildChart({year:1990,month:2,day:10,hour:12});

it('三合连线使用三个不同的原局柱位', () => {
  const r = a.relations.find(x=>x.type==='三合');
  expect(relationPositions(a,r)).toEqual([0,1,2]);
  expect(relationPicker(a)).toContain('年·月·日');
  expect(relationPicker({relations:[]})).not.toContain('data-arc');
});

it.each(elements)('五行节点 %s 对应生克各一条入边和出边', w => {
  for (const type of ['生','克']) {
    const group = edges.filter(e=>e.type===type);
    expect(group.filter(e=>e.from===w)).toHaveLength(1);
    expect(group.filter(e=>e.to===w)).toHaveLength(1);
  }
  expect(cyclePanel()).toContain('data-element="'+w+'"');
});

it('合盘比较保留零值，交换甲乙只交换差值方向和各自的喜用', () => {
  const ab = compareElements(a,b), ba = compareElements(b,a);
  expect(ab.find(x=>x.element==='水').b).toBe(0);
  expect(comparison({A:a,B:b})).toContain('width:0%');
  ab.forEach((item,i)=>{
    expect(item.diff + ba[i].diff).toBe(0);
    expect(item.aLikes).toBe(ba[i].bLikes);
  });
  expect(compareElements(a,a).every(x=>x.diff===0)).toBe(true);
});

it('出生当年起运时，出生年已经归入首步大运', () => {
  expect(liuNianDetail(a,yearBounds(a).min).dy).toBe(a.dayun.list[1]);
});

it('起运前与首步大运交接年，时间轴沿用详查的年龄与四柱落点', () => {
  const a = buildChart({year:1990,month:1,day:31,hour:12});
  const {min,max} = yearBounds(a);
  expect(min).toBe(1990);
  expect(max).toBeGreaterThanOrEqual(a.dayun.list.at(-1).endYear);
  expect(timeline(a)).toContain('min="1990"');
  const start = a.dayun.list[1].startYear;
  expect(start).toBeGreaterThan(min);
  expect(liuNianDetail(a,min).age).toBe(1);
  expect(liuNianDetail(a,start-1).dy).toBeNull();
  expect(liuNianDetail(a,start).dy).toBe(a.dayun.list[1]);
  for (const year of [min,start-1,start,max]) {
    const d = liuNianDetail(a,year);
    const cols = yearColumns(a,d);
    expect(cols.map(c=>c.gz)).toEqual(a.pillars.map(p=>p.gz));
    expect(cols.flatMap(c=>c.actions).sort()).toEqual(d.acts.map(act=>act.text).sort());
  }
});
