import { expect, it } from 'vitest';
import { tracePoint, traceRect, traceSettings } from '../src/kanyu/editor/tracing.js';
import { draftPoint } from '../src/kanyu/editor/drafting.js';

const rect = { left: 0, top: 0, width: 160, height: 100 };
const options = { snap: true, range: 9 };
function bitmap(isDark) {
  const gray = Uint8Array.from({ length: rect.width * rect.height }, (_, i) =>
    isDark(i % rect.width, Math.floor(i / rect.width)) ? 12 : 246,
  );
  return { width: rect.width, height: rect.height, gray };
}

const plan = bitmap((x, y) => x >= 43 && y >= 28 && x < 110 && y < 90);

it('旧版透明度和图片长宽比不变，边线辅助默认关闭', () => {
  expect(traceSettings(undefined, '0')).toMatchObject({ opacity: 0, assist: false });
  const previous = traceSettings(null, '.5');
  expect(previous.opacity).toBe(.5);
  expect(traceRect({ width: 1600, height: 1000 },640,previous)).toEqual({
    left: -320, top: -200, width: 640, height: 400,
  });
  expect(traceSettings({opacity:2, scale:-2, x: NaN, y: 9999})).toMatchObject({
    opacity:1,scale:.25,x:0,y:2048,
  });
});

it('在清晰拐角匹配两条实线，图外和短噪声保持原落点', () => {
  const p = { x:45,y:29 };
  const base = draftPoint(p, [], options);
  expect(tracePoint(plan,rect,p,base,options)).toEqual({x:43,y:28,kind:'底图边线'});
  expect(tracePoint(plan,rect,{x:-1,y:30},base,options)).toBe(base);
  const fleck = bitmap((x,y) => x>=40 && x<=45 && y>=25 && y<=32);
  expect(tracePoint(fleck,rect,p,base,options)).toBe(base);
});

it('图纸移动、底图缩放后仍以相同像素为落点', () => {
  const moved = traceRect(plan,160,traceSettings({scale:2,x:180,y:90}));
  const p = {x:107,y:49};
  expect(tracePoint(plan,moved,p,p,options)).toEqual({x:106,y:46,kind:'底图边线'});
});

it('既有墙体和端点优先于底图，禁用吸附保持原坐标', () => {
  const p = {x:45,y:29};
  for (const segment of [[0,32,140,32],[45,27,45,80]]) {
    const base = draftPoint(p, [segment], options);
    expect(tracePoint(plan,rect,p,base,options)).toBe(base);
  }
  expect(tracePoint(plan,rect,p,p,{...options,snap:false})).toBe(p);
});

it('正交模式只校正可移动轴，底图吸附不改变锁定坐标', () => {
  const p={x:45,y:29};
  const horizontal = draftPoint(p,[],{...options,ortho:true,origin:{x:0,y:31}});
  expect(tracePoint(plan,rect,p,horizontal,options)).toMatchObject({x:43,y:31});
  const vertical = draftPoint(p,[],{...options,ortho:true,origin:{x:46,y:0}});
  expect(tracePoint(plan,rect,p,vertical,options)).toMatchObject({x:46,y:28});
});
