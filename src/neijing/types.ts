// Acu361 数据文件的结构。坐标单位是毫米，脚底在 y = 0，人体面向 +z。

export type Vec3 = [number, number, number];
export type Side = 'L' | 'R' | 'M';

export interface Point {
  id: string; code: string; side: Side; meridian: string; index: number;
  name_pinyin: string; name_zh: string; pos: Vec3; nearest_bone: string; bone_distance_mm: number;
}
export interface Segment { id: string; codes: string[]; points: Vec3[] }
export type Meridians = Record<string, { name_en: string; lines: Record<string, Segment[]> }>;
export type Lift = {
  points: Record<string, Vec3>;
  lines: Record<string, Record<string, Record<string, [number, number, number, number][]>>>;
};
export interface BodyIndex { flags: string; layers: Record<string, { file: string; bytes: number; nodes: number }> }
export interface CodeInfo { code: string; meridian: string; index: number; pinyin: string; zh: string; ids: string[] }

export interface Atlas {
  points: Point[];
  byId: Map<string, Point>;
  codes: CodeInfo[];
  meridians: Meridians;
  lift: Lift;
  body: BodyIndex;
}
