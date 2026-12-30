import { distance } from './drafting.js';
import { outlineIssue, outlineClosures } from './outline-geometry.js';
import { buildOutline, outlineEdgeIssue } from './outline-plan.js';

// 未闭合的角点仅用于草稿。退出、切换户型或打断一次触摸都不向图纸写入半面墙。
export function createOutline(ed, getType, update, warn, commit) {
  const points = [],
    undone = [];
  const draft = { points, choices: [], index: 0, units: null, closeError: '', session: {} };
  let directError = '';
  draft.reset = () => {
    draft.session = {};
    points.length = undone.length = 0;
    draft.choices = [];
    directError = draft.closeError = '';
    draft.index = 0;
    draft.units = null;
  };
  draft.chosen = () => draft.choices[draft.index];
  draft.canRedo = () => !!undone.length;
  draft.choose = (index) => {
    if (!draft.choices[index] || ed.busy()) return;
    draft.index = index;
    ed.guide = null;
    update();
  };
  function sync(previousChoice) {
    ed.anchor = points.at(-1) || null;
    ed.guide = null;
    draft.index = 0;
    // 只有落点改变时才校验完整围合。边界全在空白处也可能把旧房间整个包在里面。
    directError = draft.closeError = '';
    draft.choices = outlineClosures(points).filter(({ via }) => {
      const { error } = buildOutline(ed.objects, via ? [...points, via] : points, getType());
      if (!error) return true;
      if (!via) directError = error;
      draft.closeError ||= error;
      return false;
    });
    if (draft.choices.length) draft.closeError = '';
    draft.index = Math.max(
      0,
      draft.choices.findIndex((c) => c.label === previousChoice),
    );
    update();
  }
  // 先在临时数组中重验每一段。恢复不能调用 accept，否则重复的末点会直接提交房间。
  draft.restore = (snapshot, onReady) => {
    if (ed.busy() || ed.tool !== 'outline' || points.length) return '请先结束当前绘制';
    const checked = [];
    for (const p of snapshot.points) {
      const error = outlineIssue(checked, p);
      if (error) return error;
      if (checked.length) {
        if (distance(checked[0], p) < 1e-6) return '草稿已闭合，请检查角点';
        const edgeError = outlineEdgeIssue(ed.objects, checked.at(-1), p);
        if (edgeError) return edgeError;
      }
      checked.push({ x: p.x, y: p.y, ...(p.units ? { units: p.units } : {}) });
    }
    onReady();
    undone.length = 0;
    for (const p of checked) points.push(p);
    draft.units = snapshot.units;
    sync(snapshot.choice);
    return '';
  };
  draft.undo = () => {
    if (!points.length) return;
    undone.push({ point: points.pop(), units: draft.units, choice: draft.chosen()?.label });
    draft.units = points.find((p) => p.units)?.units ?? null;
    sync();
  };
  draft.redo = () => {
    const next = undone.pop();
    if (!next) return;
    points.push(next.point);
    draft.units = next.units;
    sync(next.choice);
  };
  function issue(b) {
    const error = outlineIssue(points, b);
    if (error || !points.length) return error;
    if (distance(points[0], b) < 1e-6 && directError) return directError;
    return outlineEdgeIssue(ed.objects, points.at(-1), b);
  }
  draft.guide = (b) => ({ a: points.at(-1), b, preview: true, invalid: issue(b), units: draft.units });
  function finish(vertices, units) {
    const result = buildOutline(ed.objects, vertices, getType());
    if (result.error) {
      ed.guide = null;
      update();
      warn(result.error);
      return false;
    }
    commit(result, units);
    return true;
  }
  draft.accept = (b, initialUnits) => {
    const error = issue(b);
    if (error) {
      ed.guide = null;
      update();
      warn(error);
      return false;
    }
    if (points.length && distance(b, points[0]) < 1e-6) return finish(points, draft.units || initialUnits);
    points.push({ x: b.x, y: b.y, ...(initialUnits ? { units: initialUnits } : {}) });
    draft.units ||= initialUnits || null;
    undone.length = 0;
    sync();
    return true;
  };
  draft.close = () => {
    if (ed.busy() || ed.tool !== 'outline') return false;
    const choice = draft.chosen();
    if (!choice) {
      warn(draft.closeError || (points.length < 3 ? '请再添加一个墙角' : '当前无法直接闭合，请继续添加墙角'));
      return false;
    }
    return finish(choice.via ? [...points, choice.via] : points, draft.units);
  };
  return draft;
}

// 投影对齐到前面已画的角点，允许非整数坐标的长边准确回到原轴。
export function alignOutline(points, p, base, options) {
  if (!options.snap || !points.length) return base;
  const origin = points.at(-1),
    first = points[0];
  const horizontal = Math.abs(origin.x - p.x) >= Math.abs(origin.y - p.y);
  const lock = options.ortho;
  const canClose = !lock || Math.abs(horizontal ? first.y - origin.y : first.x - origin.x) < 1e-6;
  if (points.length >= 3 && canClose && distance(first, p) <= options.range * 1.35)
    return { x: first.x, y: first.y, kind: '闭合房间' };
  if (['墙线', '端点', '底图边线'].includes(base.kind)) return base;
  const result = { ...base };
  for (const axis of ['x', 'y']) {
    if (lock && (axis === 'x') !== horizontal) continue;
    let min = options.range * 0.8;
    for (const q of points) {
      const d = Math.abs(p[axis] - q[axis]);
      if (d >= min) continue;
      result[axis] = q[axis];
      min = d;
      if (q !== origin) result.kind = '对齐墙角';
    }
  }
  return result;
}
