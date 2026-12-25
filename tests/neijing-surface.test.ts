import { readFileSync } from 'node:fs';
import { test, expect } from 'vitest';
import { Group, Mesh, MeshBasicMaterial, Vector3 } from 'three-next';
import { GLTFLoader } from 'three-next/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three-next/examples/jsm/libs/meshopt_decoder.module.js';
import { Body } from '../src/neijing/viewer/Body';
import { Surface } from '../src/neijing/viewer/Surface';
import { ORB_RADIUS } from '../src/neijing/viewer/Orb';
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

test('真实人体上所有体表循行的光珠和线段均避开皮肤和遮挡件', async () => {
  const [skin, garment] = await Promise.all([model('skin'),model('garment')]);
  // 使用正式的坐标烘焙和裁面逻辑，省去浏览器的 WebGL 工作台。
  const body = Object.assign(Object.create(Body.prototype), {
    studio: { skinMat: new MeshBasicMaterial() },
    layers: new Map([['skin', { group: new Group() }]]),
  });
  const meshes: Mesh[] = [];
  skin.traverse(o => { if (o instanceof Mesh) meshes.push(o); });
  const before = meshes[0].geometry.attributes.position.count;
  body.takeSkin(skin);
  // 两侧眼睑各增加一个中心点。必须是朝外且连续的补面，否则会透出脑后的经线。
  const geometry = body.skinMesh.geometry;
  expect(geometry.attributes.position.count).toBe(before + 2);
  expect(geometry.attributes.normal.count).toBe(before + 2);
  const vertex = (i: number) => new Vector3().fromBufferAttribute(geometry.attributes.position, i);
  for (const center of [before, before + 1]) {
    const edges = new Set<string>();
    for (let i = 0; i < geometry.index.count; i += 3) {
      if (geometry.index.getX(i+2) !== center) continue;
      const a = vertex(geometry.index.getX(i)), b = vertex(geometry.index.getX(i+1));
      expect(b.sub(a).cross(vertex(center).sub(a)).z).toBeGreaterThan(0);
      edges.add(a.toArray().join());
    }
    expect(edges.size).toBe(21);
  }
  const surface = new Surface(body.skinMesh, garment);
  const meridians: Meridians = json('data/meridians.json').meridians;
  const points: Point[] = json('data/points.json').points;
  const lift: Lift = json('body/lift.json');
  let count = 0;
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
        const path = { ...route,pts:display };
        for (let s=0; s<route.total; s+=2) {
          const p = new Vector3(...pointAt(path,s));
          if (!surface.safe(p,ORB_RADIUS)) throw new Error(id+' 球体碰撞 '+s);
          count++;
        }
        let previous: Vector3 | undefined;
        for (let s=0; s<route.total+8; s+=8) {
          const p = new Vector3(...pointAt(path,s));
          const planned = surface.direction(route,s,() => { throw new Error(id+' 缺少预计算镜位'); });
          const dir = surface.view(p,planned,640);
          if (surface.blocked(p,dir,640)) throw new Error(id+' 镜头遮挡 '+s);
          if (previous && previous.angleTo(dir)>Math.PI/12) throw new Error(id+' 镜头突变 '+s);
          // 跟拍预看前方或回看上一段时，检查实际相机到光珠的视线。
          for (const offset of [-42, 42]) {
            const target = new Vector3(...pointAt(path, s + offset));
            surface.fitTarget(p, target, dir, 640);
            const sight = target.addScaledVector(dir, 640).sub(p);
            const distance = sight.length();
            if (surface.blocked(p, sight.normalize(), distance)) throw new Error(id+' 跟拍遮挡 '+s);
          }
          previous = dir;
        }
        for (let i=1; i<display.length; i++) {
          const p = new Vector3(...display[i-1]);
          const d = new Vector3(...display[i]).sub(p);
          const length = d.length();
          // 距离函数是 1-Lipschitz。两端各多留半个采样间隔，覆盖整个线段。
          const steps = Math.max(1,Math.ceil(length/0.1));
          for (let k=0;k<=steps;k++) {
            const sample = p.clone().addScaledVector(d,k/steps);
            if (!surface.safe(sample,ORB_RADIUS + length/(2*steps))) throw new Error(id+' 区间内余量不足 '+i);
          }
          if (length && surface.blocked(p,d.normalize(),length)) throw new Error(id+' 线段碰撞 '+i);
        }
      });
    }
  }
  expect(count).toBeGreaterThan(20000);
}, 30000);
