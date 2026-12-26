import { it, expect } from 'vitest';
import { buildChart } from '../src/mingli/core/chart.js';
import { hePan } from '../src/mingli/core/hepan.js';
import { chartHash, parseHash } from '../src/mingli/core/share.js';
import { HISTORY_LIMIT, readArchive, updateArchive } from '../src/mingli/core/archive.js';
import { buildAiPrompt, buildHePanPrompt } from '../src/mingli/core/aiprompt.js';
import { cardModel, hePanCardModel } from '../src/mingli/sharecard.js';
import { reading } from '../src/mingli/core/reading.js';

const A=buildChart({year:1990,month:12,day:26,hour:0,minute:2,gender:1,city:'北京'});
const B=buildChart({year:1992,month:6,day:15,hour:10,minute:23,gender:0,city:'上海'});
const pair={A,B,he:hePan(A,B)};
const hash=chartHash(A.input,B.input);
const store=()=>({raw:null,getItem(){return this.raw;},setItem(key,v){this.raw=v;}});

it('默认不写历史，开启后仅保留最近的不同命盘',()=>{
  const db=store();
  updateArchive(db,'record',{hash});
  expect(db.raw).toBeNull();
  updateArchive(db,'enable',{enabled:true});
  for(let minute=0;minute<=HISTORY_LIMIT;minute++){
    updateArchive(db,'record',{hash:chartHash({...A.input,minute})});
  }
  updateArchive(db,'record',{hash});
  updateArchive(db,'record',{hash});
  const data=readArchive(db);
  expect(data.recent).toHaveLength(HISTORY_LIMIT);
  expect(data.recent.filter(e=>e.hash===hash)).toHaveLength(1);
  expect(data.recent[0].hash).toBe(hash);
  updateArchive(db,'enable',{enabled:false});
  const old=db.raw;
  updateArchive(db,'record',{hash:chartHash(B.input)});
  expect(db.raw).toBe(old);
});

it('改名不重复保存，清空历史保留合盘，重新打开还原双方',()=>{
  const db=store();
  updateArchive(db,'enable',{enabled:true});
  updateArchive(db,'record',{hash});
  for(const name of ['旧名称','新名称']) updateArchive(db,'save',{hash,name});
  updateArchive(db,'clear');
  const data=readArchive(db);
  expect(data.saved).toHaveLength(1);
  expect(data.saved[0].name).toBe('新名称');
  expect(data.recent).toEqual([]);
  const original=parseHash(data.saved[0].hash);
  expect(buildChart(original.A)).toEqual(A);
  expect(buildChart(original.B)).toEqual(B);
  expect(updateArchive(db,'remove',{hash}).saved).toEqual([]);
});

it('损坏的存储不会被新记录覆盖',()=>{
  const db=store();
  db.raw='bad';
  expect(()=>updateArchive(db,'save',{hash,name:'样例'})).toThrow();
  expect(db.raw).toBe('bad');
});
it('拒绝空名称和无效链接',()=>{
  const db=store();
  expect(()=>updateArchive(db,'save',{hash,name:' '})).toThrow();
  expect(()=>updateArchive(db,'save',{hash:'#invalid',name:'样例'})).toThrow();
  expect(db.raw).toBeNull();
});

it('隐藏生辰时单盘与合盘文本和图卡均保留所选流年，去除日期、城市及偏移',()=>{
  const options={privateMode:true,year:2034,deep:true,question:'关注今年'};
  const texts=[buildAiPrompt(A,options),buildHePanPrompt(pair,options)];
  const cards=[cardModel(A,options),hePanCardModel(pair,options)].map(m=>JSON.stringify(m));
  for(const result of [...texts,...cards]){
    expect(result).toContain('2034');
    for(const c of [A,B]){
      expect(result).not.toContain(c.info.solarText);
      expect(result).not.toContain(c.info.rawText);
      expect(result).not.toContain(c.info.lunarText);
      expect(result).not.toContain(c.input.city);
      expect(result).not.toContain(c.input.tstOffsetMin+' 分钟');
    }
  }
  for(const t of texts){
    expect(t).toContain('【深入解读】');
    expect(t).toContain('关注今年');
  }
  expect(buildAiPrompt(A)).toContain(A.info.solarText);
  expect(buildHePanPrompt(pair)).toContain(B.info.solarText);
});

it('同一关注年早于乙方出生时，不显示乙方的负年龄或流年断语',()=>{
  const rows=reading(A,pair,1991);
  expect(rows.at(-1)[1]).toContain('早于出生年');
  expect(rows.at(-2)[1]).toContain('1991 年');
});
