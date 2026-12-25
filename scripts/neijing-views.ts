import { readFileSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { Group, MeshBasicMaterial, Vector3 } from 'three-next';
import { GLTFLoader } from 'three-next/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three-next/examples/jsm/libs/meshopt_decoder.module.js';
import { Body } from '../src/neijing/viewer/Body';
import { Surface } from '../src/neijing/viewer/Surface';
import { Viewer } from '../src/neijing/viewer/Viewer';
import type { TourRoute } from '../src/neijing/core/tour';
import type { Vec3 } from '../src/neijing/types';
import { pointAt, tourPlan } from '../src/neijing/core/tour';
import type { Lift, Meridians, Point } from '../src/neijing/types';

const file = (name: string) => readFileSync('src/neijing/assets/' + name);
const json = (name: string) => JSON.parse(file(name).toString());
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
async function model(name: string) {
  const { scene } = await loader.parseAsync(Uint8Array.from(file('body/'+name+'.glb')).buffer,'');
  scene.updateMatrixWorld(true);
  return scene;
}

// 按显示路径每 8mm 选择一个镜位。运行 npm run neijing:views 刷新。
function planViews(code: string, route: TourRoute, display: Vec3[], surface: Surface, normal: (p: Vec3) => Vector3) {
  const count = Math.max(1, Math.ceil(route.total / 8));
  const samples = { ...route, pts: display };
  const points: Vector3[] = [];
  // 从球面候选方向中找一条全程可见、累计转角代价最小的路径。
  // 前后两帧的取景连续性优先于每一帧正对局部皮肤。
  const directions = 64;
  const dirs = Array.from({length: directions}, (_,k) => {
    const y = (k+0.5)*2/directions-1, radius = Math.sqrt(1-y*y);
    return new Vector3(radius*Math.cos(2.4*k),y,radius*Math.sin(2.4*k));
  });
  if (code === 'GB') {
    for (const x of [-1,1]) for (let k=-5;k<=5;k++) {
      dirs.push(new Vector3(x*0.42,-0.90,k*0.085).normalize());
    }
  }
  const previous: number[][] = [];
  let costs = dirs.map(() => 0);
  for (let i=0; i<=count; i++) {
    const at = route.total * i / count;
    const p = new Vector3(...pointAt(samples,at));
    points.push(p);
    const d = normal(pointAt(route,at)).clone();
    d.y += 0.13;
    d.normalize();
    // 髋部侧方被垂下的手挡住，提前从手下方绕行。
    if (code === 'GB' && p.y<980 && p.y>700) {
      const below = new Vector3(Math.sign(p.x)*0.42,-0.90,0).normalize();
      d.lerp(below,Math.min(1,(980-p.y)/65,(p.y-700)/80)).normalize();
    }
    // 狭窄部位给前后采样留出转向余量，避免直到被挡的瞬间才转身。
    const neighbors = (code === 'KI' || code === 'GB') ?
      [-10,10].map(delta => new Vector3(...pointAt(samples,at+delta))) : [];
    const links: number[] = [];
    const next = dirs.map((dir,k) => {
      if (surface.blocked(p,dir,1200)) return Infinity;
      let best = Infinity;
      for (let j=0; j<dirs.length; j++) {
        if (costs[j] >= best) continue;
        const turn = 1-dir.dot(dirs[j]);
        const cost = costs[j]+turn*(1+turn*10);
        if (cost < best) { best = cost; links[k] = j; }
      }
      const tight = neighbors.some(q => surface.blocked(q,dir,1200));
      return best + 0.018*(1-dir.dot(d)) + (tight ? 0.075 : 0);
    });
    if (!next.some(Number.isFinite)) {
      const k = costs.indexOf(Math.min(...costs));
      next[k] = costs[k]; links[k] = k;
    }
    previous.push(links);
    costs = next;
  }
  let track: Vector3[] = [];
  let k = costs.indexOf(Math.min(...costs));
  for (let i=count; i>=0; i--) {
    track[i] = dirs[k];
    k = previous[i][k];
  }
  for (const radius of [10,7,5,4,3,2,1,1]) {
    const next: Vector3[] = [];
    for (let i=0; i<=count; i++) {
      const d = new Vector3();
      for (let j=Math.max(0,i-radius); j<=Math.min(count,i+radius); j++)
        d.addScaledVector(track[j],radius+1-Math.abs(i-j));
      d.normalize();
      const visible = (dir: Vector3) => !surface.blocked(points[i],dir,1200);
      if (visible(d)) next.push(d);
      else {
        d.lerp(track[i],0.65).normalize();
        next.push(visible(d) ? d : track[i]);
      }
    }
    track = next;
  }
  // 视线贴着肢体边缘时，用较小步长逼近两侧镜位的中间方向。
  for (let pass=0;pass<24;pass++) {
    const next = track.slice();
    for (let i=1;i<count;i++) {
      const mid = track[i-1].clone().add(track[i+1]).normalize();
      if (mid.dot(track[i])>0.9999999) continue;
      for (const weight of [0.7,0.25,0.08]) {
        const d = track[i].clone().lerp(mid,weight).normalize();
        if (!surface.blocked(points[i],d,1200)) { next[i]=d; break; }
      }
    }
    track = next;
  }
  return track.flatMap(d => d.toArray().map(x => Math.round(x*10000)));
}

async function generate() {
  const [skin, garment] = await Promise.all([model('skin'),model('garment')]);
  // 使用正式的坐标烘焙和裁面逻辑，省去浏览器的 WebGL 工作台。
  const body = Object.assign(Object.create(Body.prototype), {
    studio: { skinMat: new MeshBasicMaterial() },
    layers: new Map([['skin', { group: new Group() }]]),
  });
  body.takeSkin(skin);
  const surface = new Surface(body.skinMesh, garment);
  const meridians: Meridians = json('data/meridians.json').meridians;
  const points: Point[] = json('data/points.json').points;
  const lift: Lift = json('body/lift.json');
  const views: Record<string,number[]> = {};
  const camera = Object.assign(Object.create(Viewer.prototype), { body, _n:new Vector3() });
  for (const [code, mer] of Object.entries(meridians)) {
    for (const [side,segs] of Object.entries(mer.lines)) {
      const plan = tourPlan(code,segs,i => points.find(p => p.id === code+i+'_'+side)?.pos ?? null)!;
      plan.routes.forEach((r,index) => {
        const id = [code,side,index].join(':');
        const moved = r.src.map(src => {
          const row = src && lift.lines[code]?.[side]?.[src[0]]?.find(x => x[0] === src[1]);
          return row ? [row[1],row[2],row[3]] as [number,number,number] : null;
        });
        const { route,display } = surface.prepare(id,r,moved);
        views[id] = planViews(code,route,display,surface,p => camera.tourNormal(new Vector3(...p)));
      });
    }
  }
  writeFileSync('src/neijing/data/tour-views.json', JSON.stringify(views));
}

await generate();
