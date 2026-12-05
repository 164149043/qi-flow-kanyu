// 各层的加载状态。单独放一个小仓库：加载进度更新得很密，只让图层开关那几个组件跟着重画。
import { create } from 'zustand';
import { LAYER_IDS, type LayerId } from './core/tables';

export interface LayerLoad { state: 'idle' | 'loading' | 'ready' | 'error'; f: number }

const init = () => Object.fromEntries(LAYER_IDS.map((id) => [id, { state: 'idle', f: 0 }])) as Record<LayerId, LayerLoad>;

export interface LayersState { load: Record<LayerId, LayerLoad>; setLoad: (id: LayerId, l: LayerLoad) => void }

export const useLayers = create<LayersState>()((set) => ({
  load: init(),
  setLoad: (id, l) => set((s) => ({ load: { ...s.load, [id]: l } })),
}));
