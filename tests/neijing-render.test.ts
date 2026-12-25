import { expect, it, vi } from 'vitest';
import { Color, NearestFilter, PerspectiveCamera, Scene, type WebGLRenderer } from 'three-next';
import { PointCloud } from '../src/neijing/viewer/PointCloud';
import { Studio } from '../src/neijing/viewer/Studio';
import { TourLine } from '../src/neijing/viewer/TourLine';

it('结构每帧只提交两遍，拾取与法线共享深度，关闭遮蔽时跳过遮蔽计算', () => {
  const body = new Scene(), overlay = new Scene();
  const renderer = {
    autoClear: true,
    setRenderTarget: vi.fn(),
    setClearColor: vi.fn(),
    render: vi.fn(),
  };
  const studio = new Studio(renderer as unknown as WebGLRenderer);
  try {
    studio.setSize(720, 500, 1);
    const target = studio.idTarget;
    expect(target.textures).toHaveLength(2);
    expect(target.texture.minFilter).toBe(NearestFilter);
    expect(target.depthTexture).toBeTruthy();
    for (const ao of [0, 0.64]) {
      renderer.render.mockClear();
      studio.render(body, overlay, new PerspectiveCamera(), { ao, cavity: 0, outline: 0.34 });
      const scenes = renderer.render.mock.calls.map(([scene]) => scene);
      expect(scenes.filter(scene => scene === body)).toHaveLength(2);
      expect(scenes.filter(scene => scene === overlay)).toHaveLength(1);
      expect(scenes).toHaveLength(ao ? 5 : 4);
      expect(body.overrideMaterial).toBeNull();
      expect(renderer.autoClear).toBe(true);
    }
    studio.setSize(312, 630, 0.8);
    for (const texture of target.textures) expect(texture.image.width).toBe(312);
  } finally { studio.dispose(); }
});

it('循行流光复用原来的线段，换向、停站和静态内行支只更新参数', () => {
  const line = new TourLine([[0, 0, 0], [0, 1, 0]], [], new Color(0xffffff));
  try {
    const material = line.line.material;
    const geometry = line.line.geometry;
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' };
    material.onBeforeCompile(shader as Parameters<typeof material.onBeforeCompile>[0], {} as WebGLRenderer);
    for (const direction of [1, -1, 0]) {
      line.setProgress(0.5, true, direction);
      expect(shader.uniforms).toMatchObject({ uTourDirection: { value: direction }, uTourT: { value: 0.5 } });
    }
    line.setProgress(0, false);
    expect(shader.uniforms).toMatchObject({ uTourOn: { value: 0 }, uTourDirection: { value: 0 } });
    expect(line.line.geometry).toBe(geometry);
    expect(line.line.material).toBe(material);
  } finally { line.dispose(); }
});

it('画质切换时，穴位显示与拾取共用当前像素比', () => {
  const points = new PointCloud(new Float32Array(3), new Float32Array(3),
    { worldMm: 5, minPx: 6, maxPx: 15, lift: 3 });
  for (const ratio of [2, 0.8, 1.5]) {
    points.setPixelRatio(ratio);
    expect(points.material.uniforms.uPixelRatio.value).toBe(ratio);
    expect(points.pickMaterial.uniforms.uPixelRatio.value).toBe(ratio);
  }
  points.mesh.geometry.dispose();
  points.material.dispose();
  points.pickMaterial.dispose();
});
