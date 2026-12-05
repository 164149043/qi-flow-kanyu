// 七层人体在界面上的样子：中文名、英文标签、图标、标出来的色点。左栏、舞台、详情共用。
import { Activity, Bone, Droplets, Hand, HeartPulse, PersonStanding, Zap, type LucideIcon } from 'lucide-react';
import type { LayerId } from '../core/tables';

export interface LayerMeta { zh: string; en: string; Icon: LucideIcon; tint: string }

export const LAYER_META: Record<LayerId, LayerMeta> = {
  skin: { zh: '皮肤', en: 'SKIN', Icon: Hand, tint: '#d9a887' },
  organ: { zh: '脏腑', en: 'VISCERA', Icon: HeartPulse, tint: '#c48a72' },
  muscle: { zh: '肌肉', en: 'MUSCULAR', Icon: PersonStanding, tint: '#b25b4b' },
  bone: { zh: '骨骼', en: 'SKELETAL', Icon: Bone, tint: '#e7c397' },
  ligament: { zh: '筋', en: 'LIGAMENT · TENDON', Icon: Activity, tint: '#bfd0d2' },
  vessel: { zh: '血脉', en: 'VASCULAR', Icon: Droplets, tint: '#e0605c' },
  nerve: { zh: '神经', en: 'NEURAL', Icon: Zap, tint: '#f2e58a' },
};
