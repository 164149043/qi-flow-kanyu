// SceneManager.js —— 老子的 Three.js 3D 场景总管
// 对照原站 3162-3210: WebGLRenderer + PerspectiveCamera(50) + 地板 + 热力图CanvasTexture贴Plane
import { frameDistance, planBounds } from './Framing.js';
import * as THREE from 'three-next';
import { OrbitControls } from 'three-next/examples/jsm/controls/OrbitControls.js';

export class SceneManager {
  // container: DOM 容器；heatCanvas: HeatmapRenderer 的 canvas（作地板热力图纹理）
  constructor(container, W, H, cell, heatCanvas) {
    this.W = W; this.H = H; this.cell = cell;
    this.FW = W * cell; this.FD = H * cell;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xeceef2);   // 浅灰白（对齐参考版）
    this.scene.fog = new THREE.Fog(0xeceef2, this.FW * 4.5, this.FW * 12);   // 雾随大灰地后退（灰地边缘才起雾）

    // 相机（原站 PerspectiveCamera(50,...)），斜俯视
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
    this.camera.position.set(this.FW * 1.2, this.FW * 1.35, this.FD * 1.6);   // 拉近：模拟域尽量占满取景，建筑外空地好点
    this.camera.lookAt(0, 0, 0);

    // 渲染器（触屏设备降档：关 AA + dpr 帽 1.5——手机 GPU 全屏 dpr2+AA 会发烫掉帧，2026-08-19 移动适配）
    const COARSE = matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ antialias: !COARSE });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, COARSE ? 1.5 : 2));
    container.appendChild(this.renderer.domElement);

    // 控制器
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 0, 0);
    this.controls.mouseButtons.RIGHT = THREE.MOUSE.PAN;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;  // 不让相机钻到地板下
    this.controls.minDistance = this.FW * 0.3;
    this.controls.maxDistance = this.FW * 8;

    // 灯光
    // 强度是按旧版（three 0.144）的观感换算的：新版光照用物理单位、不再默认乘 π，两盏灯各自提亮后受光面和背光面才都对得上
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.22));
    const dir = new THREE.DirectionalLight(0xffffff, 4.82);
    dir.position.set(this.FW * 0.6, this.FW * 1.2, this.FD * 0.8);
    this.scene.add(dir);

    // 地板（浅灰，大画布——远超模拟域的开阔感；域外点击给"域外无流体场"提示）
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(this.FW * 4.2, this.FD * 4.2),
      new THREE.MeshBasicMaterial({ color: 0xe1e5eb })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.002;
    this.scene.add(floor);
    // 以一米为间隔标出场景外缘的尺度，不覆盖热力图。
    const grid=new THREE.GridHelper(100,100,0x94a7b4,0x94a7b4);
    grid.material.transparent=true;
    grid.material.opacity=0.18;
    grid.material.depthWrite=false;
    this.scene.add(grid);

    // 热力图 plane：把 HeatmapRenderer 的 canvas 当纹理贴地板（原站 heatPlane @3193）
    this.heatTex = new THREE.CanvasTexture(heatCanvas);
    this.heatTex.colorSpace = THREE.SRGBColorSpace;   // 画布上是 sRGB 颜色；新版不标会当成线性数据显示，整片地面发白
    this.heatTex.magFilter = THREE.LinearFilter;
    this.heatPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(this.FW, this.FD),
      new THREE.MeshBasicMaterial({ map: this.heatTex, transparent: true, opacity: 0.40, depthWrite: false })
    );
    this.heatPlane.rotation.x = -Math.PI / 2;
    this.heatPlane.position.y = 0.004;   // 略高于地板，避免 z-fighting
    this.scene.add(this.heatPlane);

    // 墙体容器（WallBuilder 往里塞 InstancedMesh）
    this.wallsGroup = new THREE.Group();
    this.scene.add(this.wallsGroup);

    this.container=container;
    this.resize();
    this.observer=new ResizeObserver(()=>this.resize());
    this.observer.observe(container);
    this.controls.addEventListener('start',()=>this.releaseCamera());
  }

  // 网格坐标 (i,j) [1..W, 1..H] → 世界坐标 (x,z)，与 WallBuilder 对齐
  gridToWorld(i, j) {
    return [(i - 0.5) * this.cell - this.FW / 2, (j - 0.5) * this.cell - this.FD / 2];
  }
  // 世界 (x,z) → 网格 (i,j)
  worldToGrid(x, z) {
    return [Math.round((x + this.FW / 2) / this.cell + 0.5), Math.round((z + this.FD / 2) / this.cell + 0.5)];
  }

  clearWalls() {
    while (this.wallsGroup.children.length) {
      const c = this.wallsGroup.children.pop();
      c.geometry?.dispose(); c.material?.dispose();
    }
  }

  updateHeatTexture() { this.heatTex.needsUpdate = true; }

  /** 相机补间飞抵（easeInOutQuad，~350ms）——俯视/复位视角用，比瞬跳柔和 */
  viewTo(pos, target, ms = 350) {
    cancelAnimationFrame(this.flight);
    if(ms===0 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
      return;
    }
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone();
    const p1 = pos.clone(), t1 = target.clone();
    const start = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - start) / ms);
      const e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      this.camera.position.lerpVectors(p0, p1, e);
      this.controls.target.lerpVectors(t0, t1, e);
      this.controls.update();
      if (k < 1) this.flight=requestAnimationFrame(step);
    };
    this.flight=requestAnimationFrame(step);
  }

  releaseCamera() {
    cancelAnimationFrame(this.flight);
    this.framed=false;
  }

  setPlan(mask, height, direction) {
    this.bounds=planBounds(mask,this.W,this.H,this.cell,height);
    if(direction) this.direction=direction.normalize();
    this.viewDefault(false);
  }

  fit(top, animate) {
    this.top=top;
    this.framed=true;
    const {center,half}=this.bounds;
    const heading=this.direction || new THREE.Vector3(.36,.82,.49).normalize();
    const dir=top?new THREE.Vector3(heading.x*.001,1,heading.z*.001).normalize():heading;
    const {clientWidth:w,clientHeight:h}=this.container;
    const usable=Math.min(.91,Math.max(.50,(h-142)/h));
    const d=frameDistance(half,dir,this.camera.fov,w/h,usable);
    this.viewTo(center.clone().addScaledVector(dir,d),center,animate?350:0);
  }

  viewTop(){ this.fit(true,true); }
  viewDefault(animate=true){this.fit(false,animate);}

  resize() {
    const {clientWidth:w,clientHeight:h}=this.container;
    if(!w||!h)return;
    this.camera.aspect=w/h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w,h);
    if(this.framed) this.fit(this.top,false);
  }

  render() {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
