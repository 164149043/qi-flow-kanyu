import { Box3, Mesh, Object3D, Ray, Triangle, Vector3 } from 'three-next';
import { pointAt, type TourRoute } from '../core/tour';
import views from '../data/tour-views.json';
import type { Vec3 } from '../types';
import { ORB_RADIUS } from './Orb';

// 静态人体的世界坐标索引。每个格子额外收录邻近三角面，覆盖球半径和视线采样间隔。
const cell = (x: number) => Math.floor(x / 16);
const key = (x: number, y: number, z: number) => x + 128 * (y + 256 * z);
const clearance = ORB_RADIUS + 1.5;

export class Surface {
  private grid = new Map<number, Triangle[]>();
  private hit = new Vector3();
  private normal = new Vector3();
  private cursor = new Vector3();
  private ray = new Ray();

  constructor(...roots: Object3D[]) {
    for (const root of roots) {
      root.updateWorldMatrix(true, true);
      root.traverse(m => {
        if (!(m instanceof Mesh)) return;
        const g = m.geometry, pos = g.attributes.position;
        const verts = Array.from({ length: pos.count }, (_, i) =>
          new Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
        const at = (i: number) => verts[g.index ? g.index.getX(i) : i];
        const box = new Box3();
        for (let i = 0; i < (g.index?.count ?? pos.count); i += 3) {
          const t = new Triangle(at(i), at(i + 1), at(i + 2));
          const { min, max } = box.setFromPoints([t.a, t.b, t.c]).expandByScalar(7);
          for (let x = cell(min.x); x <= cell(max.x); x++)
            for (let y = cell(min.y); y <= cell(max.y); y++)
              for (let z = cell(min.z); z <= cell(max.z); z++) {
                const k = key(x,y,z);
                const list = this.grid.get(k);
                if (list) list.push(t); else this.grid.set(k, [t]);
              }
        }
      });
    }
  }

  private near(p: Vector3) { return this.grid.get(key(cell(p.x), cell(p.y), cell(p.z))) ?? []; }

  // 以最近面为约束，沿外法线修正，凹角处反复检查相邻面。
  private project(p: Vector3) {
    const start = p.clone();
    for (let pass = 0; pass < 8; pass++) {
      let nearest: Triangle | undefined, best = clearance ** 2;
      for (const t of this.near(p)) {
        const d = t.closestPointToPoint(p, this.hit).distanceToSquared(p);
        if (d < best) { nearest = t; best = d; }
      }
      if (!nearest) break;
      nearest.getNormal(this.normal);
      nearest.closestPointToPoint(p, this.hit);
      const gap = p.clone().sub(this.hit);
      if (gap.dot(this.normal) > 0) this.normal.copy(gap).normalize();
      p.copy(this.hit).addScaledVector(this.normal, clearance + 0.01);
      if (p.distanceToSquared(start) > 144) break;
    }
    return p;
  }

  safe(p: Vector3, margin = 4.3) {
    return !this.near(p).some(t => t.closestPointToPoint(p,this.hit).distanceToSquared(p) < margin*margin);
  }

  // 狭缝两侧同时约束时，沿可用方向找最近的安全位置，避免在两面之间反复弹跳。
  private escape(p: Vector3, previous?: Vector3) {
    if (this.safe(p)) return p;
    let best = Infinity, result = p;
    for (let i = 0; i < 72; i++) {
      const y = (i + 0.5)/36 - 1, r = Math.sqrt(1-y*y);
      const d = new Vector3(r*Math.cos(i*2.4),y,r*Math.sin(i*2.4));
      for (let j = 1; j < Math.min(48,best); j++) {
        const q = p.clone().addScaledVector(d,j);
        if (!this.safe(q,4.8) || this.blocked(q,d,80)) continue;
        const score = j + (previous ? previous.distanceTo(q) : 0);
        if (score < best) { best = score; result = q; }
        break;
      }
    }
    return result;
  }

  // 腋窝两侧是相对的皮肤面。沿胸前方向搜索同一条连续的间隙，
  // 不允许最近面在手臂、躯干两侧来回切换。
  private axilla(p: Vector3) {
    for (let z = 0; z <= 60; z++) {
      for (let x = 0; x <= 30; x++) {
        const q = p.clone();
        // 在腋窝下缘逐渐进入手臂与躯干之间的通道。
        q.z = Math.max(q.z, Math.min(-8, -18 + (q.y-1190)*2)) + z;
        q.x += (x%2 ? -1 : 1)*Math.ceil(x/2);
        if (Math.abs(q.x) > 170) continue;
        if (this.safe(q,4.45) && !this.blocked(q,new Vector3(0,0,1),130)) return q;
      }
    }
    return this.project(p);
  }

  private cache = new Map<string, { route: TourRoute; display: Vec3[] }>();

  // 直连段也细分至 2mm，保留原站序与原始弧长供进度着色器和光珠共用。
  prepare(id: string, r: TourRoute, moved: (Vec3|null)[]) {
    const cached = this.cache.get(id);
    if (cached) return cached;
    const pts: Vec3[] = [], lifted: Vec3[] = [], cum: number[] = [];
    for (let i = 0; i < r.pts.length; i++) {
      const prev = Math.max(0,i-1);
      const n = Math.max(1, Math.ceil((r.cum[i]-r.cum[prev])/2));
      for (let j = 1; j <= n; j++) {
        const mix = (a: Vec3,b: Vec3): Vec3 => new Vector3(...a).lerp(new Vector3(...b),j/n).toArray();
        pts.push(mix(r.pts[prev],r.pts[i]));
        lifted.push(mix(moved[prev] ?? r.pts[prev], moved[i] ?? r.pts[i]));
        cum.push(r.cum[prev] + (r.cum[i]-r.cum[prev]) * (j/n));
      }
    }
    const route = { ...r, pts, cum, src: pts.map(() => null) };
    const prepared = { route, display: this.path(lifted,id.split(':')[0]) };
    const packed = (views as Record<string,number[]>)[id];
    if (packed) {
      const track: Vector3[] = [];
      for (let i=0;i<packed.length;i+=3) track.push(new Vector3().fromArray(packed,i).normalize());
      this.tracks.set(route,track);
    }
    this.cache.set(id,prepared);
    return prepared;
  }

  private path(points: Vec3[], code: string): Vec3[] {
    const projected = points.map(coords => {
      const p = new Vector3(...coords);
      if (code === 'HT' && p.y > 1160) return this.axilla(p);
      // 督脉经过遮挡件上沿，必须从外面绕过边缘，不能连到下方的皮肤。
      if (code === 'GV' && p.y > 870 && p.y < 990) {
        const back = new Vector3(0,0,-1);
        for (let i=0; i<40; i++) {
          const q = p.clone().addScaledVector(back,i);
          if (this.safe(q,5) && !this.blocked(q,back,100)) return q;
        }
      }
      if (code === 'CV' && p.y < 785) {
        const dir = new Vector3(0,-1,Math.max(0.6,(p.z+35)/16)).normalize();
        for (let i=0; i<85; i++) {
          const q = p.clone().addScaledVector(dir,i);
          if (this.safe(q,5) && !this.blocked(q,dir,100)) return q;
        }
      }
      return this.project(p);
    });
    const path: Vector3[] = [];
    projected.forEach((p, i) => {
      const q = p.clone().multiplyScalar(2).add(projected[i-1] ?? p).add(projected[i+1] ?? p).multiplyScalar(0.25);
      path.push(this.safe(q) ? q : this.safe(p) ? p : this.escape(this.project(q),path.at(-1)));
    });
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 1; i < path.length-1; i++) {
        const mid = path[i-1].clone().lerp(path[i+1],0.5);
        if (this.safe(mid)) path[i] = mid;
      }
    }
    return path.map(p => p.toArray());
  }

  blocked(p: Vector3, dir: Vector3, distance: number) {
    this.ray.set(p, dir);
    for (let s = 0; s <= distance + 6; s += 12) {
      for (const t of this.near(this.ray.at(s, this.cursor))) {
        if (this.ray.intersectTriangle(t.a,t.b,t.c,false,this.hit) && this.hit.distanceToSquared(p) < distance ** 2) return true;
      }
    }
    return false;
  }

  // 跟拍时，光珠和镜头中心会有小幅偏移。视线受阻就逐步缩短偏移，
  // 最后回到 view 已经检查过的中心视线。
  fitTarget(p: Vector3, target: Vector3, dir: Vector3, distance: number) {
    for (let i = 0; i < 3; i++) {
      const sight = this.sight.copy(target).addScaledVector(dir, distance).sub(p);
      const length = sight.length();
      if (!this.blocked(p, sight.normalize(), length)) break;
      target.lerp(p, i === 2 ? 1 : 0.5);
    }
  }

  private sight = new Vector3();
  private tracks = new WeakMap<TourRoute, Vector3[]>();

  // 路线镜位在生成模型数据时选好，运行时只插值和复检遮挡。
  direction(route: TourRoute, s: number, normal: (p: Vec3) => Vector3) {
    const track = this.tracks.get(route);
    if (!track || track.length < 2) return normal(pointAt(route,s)).clone();
    const u = Math.max(0,Math.min(1,s/(route.total || 1))) * (track.length-1);
    const k = Math.min(track.length-2,Math.floor(u));
    return track[k].clone().lerp(track[k+1],u-k).normalize();
  }

  // 优先保留上一帧方向，受阻时再扩大搜索锥。
  view(p: Vector3, desired: Vector3, distance: number) {
    if (!this.blocked(p, desired, distance)) return desired;
    const u = new Vector3(0,1,0).cross(desired).normalize();
    const v = desired.clone().cross(u);
    for (const angle of [0.04,0.10,0.18,0.26,0.38,0.5,0.85,1.25,1.7,2.3,3]) {
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        const d = desired.clone().multiplyScalar(Math.cos(angle))
          .addScaledVector(u, Math.sin(angle)*Math.cos(a))
          .addScaledVector(v, Math.sin(angle)*Math.sin(a)).normalize();
        if (!this.blocked(p,d,distance)) return d;
      }
    }
    return desired;
  }
}
