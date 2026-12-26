import { it, expect } from 'vitest';
import { buildChart } from '../src/mingli/core/chart.js';
import { ganZhiRelations } from '../src/mingli/core/relations.js';
import { GAN_HE_WUXING, ZHI_LIUHE_WUXING } from '../src/mingli/core/data.js';
import { chartHash, parseHash } from '../src/mingli/core/share.js';
import { liuNianDetail } from '../src/mingli/core/liunian.js';
import { hePan } from '../src/mingli/core/hepan.js';

const base = { year: 2024, month: 2, day: 10, hour: 12, minute: 0 };
it.each([[2023,2,29],[2024,2,31],[2024,4,31],[2024,0,1],[2024,1.5,1]])('拒绝无效公历 %i-%i-%i', (year, month, day) => {
  expect(() => buildChart({year,month,day})).toThrow();
});
it('农历与公历在跨时辰、跨日校正后仍同盘', () => {
  for (const hour of [0,12]) {
    const opt = {...base, hour, tstOffsetMin:-120};
    const a = buildChart(opt);
    const b = buildChart({...opt, calendar:'lunar',month:1,day:1});
    expect(b.info).toEqual(a.info);
    expect(b.pillars).toEqual(a.pillars);
    expect(b.dayun).toEqual(a.dayun);
  }
});
for (const [kind, table] of [['干合',GAN_HE_WUXING],['六合',ZHI_LIUHE_WUXING]]) {
  for (const [key,wx] of Object.entries(table)) it(kind + key + ' 双向匹配', () => {
    for (const [a,b] of [key, [...key].reverse()]) {
      const g = ['甲','乙','丙','丁'], z = ['子','丑','寅','卯'];
      (kind === '干合' ? g : z).splice(0,2,a,b);
      const r = ganZhiRelations(g,z).find(x=>x.type===kind && x.pillars.join('')==='年月');
      expect(r?.text).toContain(wx);
    }
  });
}

it('双人跨日校正和链接刷新完全一致', () => {
  const a = buildChart({year:1990,month:12,day:26,hour:0,city:'北京'});
  const b = buildChart({year:1992,month:6,day:15,hour:10,city:'上海',gender:0});
  const p = parseHash(chartHash(a.input,b.input));
  expect(a.info.solarText).toBe('1990-12-25 23:44');
  expect(b.info.solarText).toBe('1992-06-15 10:05');
  expect(buildChart(p.A)).toEqual(a);
  expect(buildChart(p.B)).toEqual(b);
  expect(hePan(buildChart(p.A),buildChart(p.B))).toEqual(hePan(a,b));
});
it('旧链接保留小数分钟并接受 31 日', () => {
  const old = parseHash('#ay=1990&am=1&ad=31&ah=0&ag=1&at=-15.7');
  expect(buildChart(old.A).info.solarText).toBe('1990-01-30 23:44');
  expect(() => parseHash('#ay=1990&am=1&ad=31')).toThrow();
});
it('闰月、时间与换日设置可往返', () => {
  const a = buildChart({calendar:'lunar',year:1990,month:-5,day:15,hour:23,minute:59,sect:1,city:'成都'});
  expect(buildChart(parseHash(chartHash(a.input)).A)).toEqual(a);
  expect(() => buildChart({...a.input,month:-6})).toThrow();
});
it('农历跨年与公历输入的流年虚岁一致', () => {
  const a = buildChart({calendar:'lunar',year:2023,month:12,day:29});
  expect(liuNianDetail(a,2024).age).toBe(1);
});
