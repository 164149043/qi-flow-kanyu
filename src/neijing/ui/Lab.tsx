// 渲染对照（方案里的第 0 步）：只摆脏腑、不画界面的画面，用来看不同渲染方案差在哪。
// neijing.html?lab=A 到 D，A 是普通灯光，往后逐项加上光照贴图、凹陷加暗、轮廓线。
// 另有几个可选参数：az 方位角、el 仰角、ty 看的高度、r 视野半径、extra=1 连淋巴结也画上。
import { useEffect } from 'react';
import * as THREE from 'three-next';
import { useNeijing, type Effects } from '../store';
import { LAYER_IDS } from '../core/tables';
import type { Viewer } from '../viewer/Viewer';
import { Stage } from './Stage';
import { dropBoot } from '../boot';

const VARIANTS: Record<string, { label: string; e: Partial<Effects> }> = {
  A: { label: 'A　普通灯光', e: { matcap: false, ao: 0, cavity: 0, outline: 0 } },
  B: { label: 'B　光照贴图', e: { matcap: true, ao: 0, cavity: 0, outline: 0 } },
  C: { label: 'C　光照贴图 + 凹陷加暗', e: { matcap: true, ao: 0.85, cavity: 0.6, outline: 0 } },
  D: { label: 'D　光照贴图 + 凹陷加暗 + 轮廓线', e: { matcap: true, ao: 0.85, cavity: 0.6, outline: 1 } },
  E: { label: 'E　方向光 + 凹陷加暗 + 轮廓线', e: { matcap: false, ao: 0.85, cavity: 0.6, outline: 1 } },
  F: { label: 'F　方向光 + 凹陷加暗（不描边）', e: { matcap: false, ao: 0.85, cavity: 0.6, outline: 0 } },
};

const num = (q: URLSearchParams, k: string, d: number) => { const v = Number(q.get(k)); return Number.isFinite(v) && q.has(k) ? v : d; };

function labCamera(v: Viewer) {
  const q = new URLSearchParams(location.search);
  const az = THREE.MathUtils.degToRad(num(q, 'az', 18)), el = THREE.MathUtils.degToRad(num(q, 'el', 6));
  const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
  v.lensShift = 0;
  v.focusSphere(new THREE.Vector3(0, num(q, 'ty', 1215), 0), num(q, 'r', 300), false, dir);
}

export function Lab() {
  const lab = useNeijing((s) => s.lab) ?? 'D';
  const variant = VARIANTS[lab] ?? VARIANTS.D;
  useEffect(() => {
    const s = useNeijing.getState();
    for (const id of LAYER_IDS) s.setLayerRaw(id, id === 'organ');
    s.setExtraOrgans(new URLSearchParams(location.search).has('extra'));
    // 只看脏腑的渲染，不画悬在体表的经线和穴位
    s.setShow('points', false); s.setShow('lines', false);
    s.setEffects(variant.e);
  }, [lab, variant]);

  return (
    <div className="studio lab">
      <Stage bare onReady={(v) => { labCamera(v); dropBoot(); }} onError={dropBoot} />
      <p className="labtag">{variant.label}</p>
    </div>
  );
}
