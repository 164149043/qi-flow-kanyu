import { closest, edges, isItem } from '../../plan/schema.js';
import { distance } from './drafting.js';
import { checkFurnitureOnWallMove } from './furniture-snap.js';
import { wallDraftIssue } from './wall-draft.js';

const eps = 1e-5;
const tip = (w, first) => (first ? { x: w.x, y: w.y } : { x: w.x2, y: w.y2 });
const length = (w) => distance(w, tip(w, false));
const touches = (w, p) => !!closest(p, edges(w), eps);

// 只约束两段实体墙的公共角。自由端仍能补墙，丁字、多路接点沿用原来的联动规则。
export function cornerGuard(objects, wall, first) {
  if (wall?.type !== 'wall' || wall.virtual) return null;
  const point = tip(wall, first);
  const others = objects.filter((o) => o !== wall && (o.type === 'wall' || o.w));
  const links = others.filter((o) => touches(o, point));
  if (links.length !== 1 || links[0].type !== 'wall' || links[0].virtual) return null;
  const mate = links[0];
  const mateFirst = distance(mate, point) <= eps;
  if (distance(tip(mate, mateFirst), point) > eps) return null;

  // beginEdit 原地更新墙和随动门窗，syncRooms 只替换围合区域。每帧均与按下时比较。
  const pair = [wall, mate];
  const minimum = pair.map((w) => Math.min(4, length(w)));
  const issues = pair.map((w) => wallDraftIssue(objects, w));
  const hitsFurniture = checkFurnitureOnWallMove([...pair, ...objects.filter(isItem)]);
  const rooms = objects.filter((o) => o.rings);
  // 邻段上的丁字接头可能被拉开，即使房间数不变也会留下多余墙端。
  const junctions = [];
  for (const other of others) {
    if (other === mate || other.type !== 'wall') continue;
    for (const start of [true, false]) {
      const end = tip(other, start);
      if (pair.some((w) => touches(w, end))) junctions.push({ other, start });
    }
  }
  return (updated) => {
    if (distance(tip(wall, first), tip(mate, mateFirst)) > eps) return '墙角已断开';
    for (const [i, w] of pair.entries()) {
      if (length(w) + eps < minimum[i]) return '相邻墙段太短，请拉开墙角';
      const issue = wallDraftIssue(updated, w);
      if (issue && issue !== issues[i]) return issue;
    }
    if (junctions.some(({ other, start }) => !pair.some((w) => touches(w, tip(other, start)))))
      return '会拉开相邻墙体的接点';
    if (hitsFurniture()) return '墙体会穿过家具，请先移动家具';
    if (rooms.length) {
      const fresh = updated.filter((o) => o.rings);
      if (
        fresh.length !== rooms.length ||
        rooms.some((old) => !fresh.some((r) => r.uid === old.uid && r.type === old.type))
      )
        return '会改变房间数量或用途，请调整墙角';
    }
    return '';
  };
}
