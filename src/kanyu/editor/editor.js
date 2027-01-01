import { createOutline, alignOutline } from './outline.js';
import { cornerGuard } from './corner-guard.js';
import { reshapeWall } from './wall-reshape.js';
import { wallDraftIssue } from './wall-draft.js';
import { movable, positionChange } from './positioning.js';
import { snapFurniture } from './furniture-snap.js';
import { ROOM_TYPES } from '../core/fengshui/geju.js';
import { selectionAt, cursorFor } from './selection.js';
import { wallGap } from './wall-gap.js';
import { templateScale } from '../../plan/schema.js';
import { draftPoint, distance, roundGrid, lengthLabel } from './drafting.js';
import {
  beginEdit,
  sideAt,
  binding,
  slideOnHost,
  fitOpening,
  openingConflict,
  openingIssue,
} from './constraints.js';
import { isItem, makeItem, furniture } from './furniture.js';
import { asWalls, partitionedRooms, previewSplit, supportsOpening, wallLines } from './partitions.js';
import { inside, eraseWallSection } from './geometry.js';
import { roomRings, closest, edges, pick, bounds, openingSpan, isOpening, syncRooms } from './model.js';

export function createEditor(
  stage,
  refresh,
  getType,
  getUnits = () => templateScale,
  warn = () => {},
  setUnits = () => {},
) {
  const past = [],
    future = [];
  let drag;
  const ed = {
    objects: [],
    center: { x: 0, y: 0 },
    selected: null,
    tool: 'select',
    snap: true,
    ortho: false,
  };
  // 悬停反馈只在交互层保留，不参与撤销、保存和户型分析。
  function setHover(hit, alt = false) {
    if (stage.canvas?.style && ed.tool === 'select')
      stage.canvas.style.cursor = cursorFor(hit, stage.rotation, alt);
    const old = ed.hover;
    if (
      old?.object === hit?.object &&
      old?.side === hit?.side &&
      old?.handle?.kind === hit?.handle?.kind &&
      old?.handle?.index === hit?.handle?.index
    )
      return false;
    ed.hover = hit;
    ed.onHoverChange?.(hit);
    return true;
  }
  ed.outline = createOutline(
    ed,
    getType,
    () => {
      if (ed.onOutlineChange) ed.onOutlineChange();
      else stage.render();
    },
    warn,
    (plan, initialUnits) => {
      remember(snapshot(), ed.objects.indexOf(ed.selected));
      ed.finish();
      ed.objects = plan.objects;
      ed.selected = plan.selected;
      ed.unique(ed.selected);
      if (initialUnits && !getUnits()) setUnits(initialUnits);
      refresh({ outlineCommitted: true });
    },
  );
  ed.finish = () => {
    ed.outline.reset();
    setHover(null);
    ed.anchor = ed.chainStart = ed.guide = ed.measurement = null;
    ed.chainLength = 0;
  };
  ed.finish();
  ed.busy = () => !!drag;
  ed.history = () => ({
    undo: !!(drag || ed.anchor || ed.measurement || past.length),
    redo: ed.outline.canRedo() || (!ed.outline.points.length && !!future.length),
  });
  const drawing = () => ({ objects: ed.objects, center: ed.center, tracing: ed.tracing });
  const snapshot = () => structuredClone(drawing());
  ed.resetHistory = () => {
    past.length = future.length = 0;
    ed.finish();
  };
  const chain = () =>
    ed.anchor ? { anchor: ed.anchor, chainStart: ed.chainStart, chainLength: ed.chainLength } : null;
  const remember = (before, selection, path) => {
    past.push({ state: before, units: getUnits(), selection, path });
    if (past.length > 50) past.shift();
    future.length = 0;
  };
  ed.calibrate = (units) => {
    if (drag || (units !== null && (!Number.isFinite(units) || units <= 0))) return;
    if (getUnits() !== units) remember(snapshot());
    ed.finish();
    setUnits(units);
    refresh();
  };
  function restore(state, chain, selection) {
    ed.erasePreview = null;
    Object.assign(ed, state);
    ed.selected = ed.objects[selection] || null;
    ed.finish();
    if (chain) Object.assign(ed, chain);
    drag = null;
    refresh();
  }
  ed.load = (state) => {
    past.length = future.length = 0;
    syncRooms(state);
    restore(state);
  };
  ed.undo = () => {
    if (drag) return stage.onDraw.cancel();
    if (ed.outline.points.length) return ed.outline.undo();
    if (ed.measurement || (ed.anchor && !ed.chainLength)) {
      ed.finish();
      refresh();
      return;
    }
    if (past.length) {
      const last = past.pop();
      const continuing = last.path && ed.chainStart === last.path.chainStart;
      future.push({
        state: snapshot(),
        units: getUnits(),
        path: continuing ? chain() : null,
        selection: last.selection === undefined ? undefined : ed.objects.indexOf(ed.selected),
      });
      setUnits(last.units);
      restore(last.state, continuing ? last.path : null, last.selection);
    }
  };
  ed.redo = () => {
    if (drag) return;
    if (ed.outline.canRedo()) return ed.outline.redo();
    if (ed.outline.points.length) return;
    if (future.length) {
      const next = future.pop();
      const continuing = next.path && ed.chainStart === next.path.chainStart;
      past.push({
        state: snapshot(),
        units: getUnits(),
        path: continuing ? chain() : null,
        selection: next.selection === undefined ? undefined : ed.objects.indexOf(ed.selected),
      });
      setUnits(next.units);
      restore(next.state, continuing ? next.path : null, next.selection);
    }
  };
  function checkOpenings(before, conflicts, selectedIndex) {
    if (![...openingConflict(ed.objects)].some((item) => !conflicts.has(item))) return true;
    Object.assign(ed, before);
    ed.selected = ed.objects[selectedIndex] || null;
    drag = null;
    ed.finish();
    refresh();
    warn('墙长不足、门窗重叠或墙体穿过门窗，已恢复原状');
    return false;
  }
  function rebuildWall(wall) {
    const rooms = partitionedRooms(ed.objects, wall);
    if (rooms.length) {
      const plan = asWalls(
        ed.objects.filter((o) => o !== wall),
        rooms,
      );
      if (plan.error) return plan;
      ed.objects = [...plan.objects, wall];
    }
    syncRooms(ed);
    if (rooms.length) {
      ed.selected =
        ed.objects.find(
          (o) => o.rings && o.type === 'unassigned' && rooms.some((r) => inside(roomRings(r), o)),
        ) || wall;
    }
    return { divided: rooms.length > 0 };
  }
  let lastNudge;
  ed.moveSelected = (command) => {
    if (drag || !movable(ed.selected)) return false;
    const result = positionChange(ed.objects, ed.selected, stage.rotation ?? 0, getUnits(), command);
    if (result.error) {
      warn(result.error);
      return false;
    }
    if (result.unchanged) return true;
    return ed.change(result.apply, ed.selected.type === 'wall' ? ed.selected : null, command);
  };
  ed.change = (fn, changedWall, command) => {
    if (drag) return;
    setHover(null);
    const before = snapshot(),
      conflicts = openingConflict(ed.objects),
      index = ed.objects.indexOf(ed.selected);
    const issue = fn();
    if (command && issue) {
      restore(before, null, index);
      warn(issue);
      return false;
    }
    if (changedWall?.type === 'wall') {
      const result = rebuildWall(changedWall);
      if (result.error) {
        restore(before, null, index);
        warn(result.error);
        return false;
      }
    }
    if (!checkOpenings(before, conflicts, index)) return false;
    if (ed.anchor || ed.measurement) ed.finish();
    if (JSON.stringify(before) !== JSON.stringify(drawing())) {
      // 按住同一方向键连续移动只占用一次撤销。
      const nudge = command?.kind === 'nudge';
      const repeating =
        nudge &&
        command.repeat &&
        lastNudge?.entry === past.at(-1) &&
        lastNudge?.object === ed.selected &&
        lastNudge.key === command.key;
      if (!repeating) remember(before, command ? index : undefined);
      lastNudge = nudge ? { entry: past.at(-1), object: ed.selected, key: command.key } : null;
    }
    refresh();
    return true;
  };
  ed.reshapeWall = (command) => {
    if (drag || ed.selected?.type !== 'wall' || !ed.objects.includes(ed.selected)) return false;
    const plan = reshapeWall(ed.objects, ed.selected, command);
    if (plan.error) {
      warn(plan.error);
      return false;
    }
    return ed.change(
      () => {
        ed.objects = plan.objects;
        ed.selected = plan.selected;
      },
      null,
      command,
    );
  };
  ed.convertRooms = () => {
    if (!ed.objects.some((o) => o.w) || drag) return false;
    const plan = asWalls(ed.objects);
    if (plan.error) {
      warn(plan.error);
      return false;
    }
    ed.change(() => {
      ed.selected = null;
      ed.objects = plan.objects;
      syncRooms(ed);
    });
    return true;
  };
  ed.splitRoom = (options) => {
    if (drag || !ed.selected) return false;
    const plan = previewSplit(ed.objects, ed.selected, options);
    if (plan.error) {
      warn(plan.error);
      return false;
    }
    ed.change(() => {
      ed.objects = plan.objects;
      ed.selected = plan.selected;
    });
    return ed.selected === plan.selected;
  };
  function removeWall(wall, parts = []) {
    const others = ed.objects.filter((a) => a !== wall);
    const next = [...others, ...parts];
    if (others.some((a) => isOpening(a) && binding([wall], a) && !supportsOpening(next, a))) {
      warn('这段墙上有门窗，请先移走门窗');
      return false;
    }
    ed.objects = next;
    syncRooms(ed);
    return true;
  }
  ed.closeGap = () => {
    if (drag) return;
    const gap = wallGap(ed.objects, ed.selected, getUnits());
    if (!gap) return;
    ed.change(() => {
      ed.guide = null;
      for (const { wall, key } of gap.patches) {
        wall['x' + key] = gap.b.x;
        wall['y' + key] = gap.b.y;
      }
    }, ed.selected);
  };
  ed.toggleDivider = () => {
    const wall = ed.selected;
    if (wall?.type !== 'wall') return;
    if (!wall.virtual && ed.objects.some((o) => isOpening(o) && binding([wall], o))) {
      warn('请先移走墙上的门窗');
      return;
    }
    ed.change(() => {
      wall.virtual = !wall.virtual;
    });
  };
  ed.remove = () => {
    if (ed.selected?.rings) {
      ed.change(() => (ed.selected.type = 'unassigned'));
      return;
    }
    if (ed.selected)
      ed.change(() => {
        if (ed.selected.type === 'wall') removeWall(ed.selected);
        else ed.objects = ed.objects.filter((o) => o !== ed.selected);
        ed.selected = null;
      });
  };
  ed.recenter = () =>
    ed.change(() => {
      const { x, y } = bounds(ed.objects.filter((o) => !isItem(o)));
      ed.center = { x, y };
    });
  ed.unique = (o) => {
    if (o.type === 'master')
      for (const a of ed.objects) if (a !== o && a.type === 'master') a.type = 'bedroom';
    if (o.type === 'entry') ed.objects = ed.objects.filter((a) => a === o || a.type !== 'entry');
  };
  ed.pendingRooms = () => ed.objects.filter((o) => o.rings && o.type === 'unassigned');
  ed.nextPending = () => {
    const rooms = ed.pendingRooms();
    if (!rooms.length) return null;
    return rooms[(rooms.indexOf(ed.selected) + 1) % rooms.length];
  };
  ed.assignRoom = (type, advance = false) => {
    const room = ed.selected,
      index = ed.objects.indexOf(room);
    if (drag || index < 0 || !(room.rings || Object.hasOwn(ROOM_TYPES, room.type)) || type === room.type)
      return false;
    if (!Object.hasOwn(ROOM_TYPES, type) && !(room.rings && type === 'unassigned')) return false;
    const next = advance && room.type === 'unassigned' ? ed.nextPending() : room;
    remember(snapshot(), index);
    ed.finish();
    room.type = type;
    ed.unique(room);
    ed.selected = next || room;
    refresh();
    return true;
  };
  const point = (e) => {
    const p = stage.screenToRotateLayer(e.clientX, e.clientY);
    return { x: p.x + ed.center.x, y: p.y + ed.center.y };
  };
  function drawingPoint(p, e, origin, segments) {
    const options = {
      origin,
      snap: ed.snap && !e.altKey,
      ortho: !!origin && (e.shiftKey || (ed.ortho && !e.altKey)),
      measure: ed.tool === 'measure',
      range:
        (e.pointerType === 'touch' ? 15 : ['measure', 'divider'].includes(ed.tool) ? 14 : 9) / stage.scale,
    };
    const base = draftPoint(p, segments, options);
    const point = ed.traceSnap?.(p, base, options) ?? base;
    return ed.tool === 'outline' ? alignOutline(ed.outline.points, p, point, options) : point;
  }
  const wallSegments = (exclude) =>
    ed.objects.filter((a) => a !== exclude && (a.w || a.type === 'wall')).flatMap(edges);
  const isPath = () => ['wall', 'divider', 'measure'].includes(ed.tool);
  function rectangle(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
  }
  // 拖动、点选与数值绘制共用提交路径。数值终点不再取整，以免改变输入尺寸。
  function commitShape(before, o, p, end, origin, initialUnits) {
    const wall = o.type === 'wall';
    const path = wall && origin ? chain() : null;
    const issue = wallDraftIssue(ed.objects, o);
    if (issue) {
      ed.objects.pop();
      ed.selected = ed.guide = null;
      refresh();
      warn(issue);
      return false;
    }
    const result = wall ? rebuildWall(o) : {};
    if (result.error) {
      ed.objects.pop();
      ed.selected = ed.guide = null;
      refresh();
      warn(result.error);
      return false;
    }
    ed.unique(o);
    ed.guide = null;
    if (wall && !result.divided && origin && distance(ed.chainStart, end) > 1e-6) {
      ed.anchor = end;
      ed.chainLength++;
    } else ed.finish();
    if (wall && !result.divided && origin && !ed.anchor) {
      const pending = ed.objects.filter((a) => a.type === 'unassigned' && a.rings);
      if (pending.length === 1 && !before.objects.some((a) => a.type === 'unassigned'))
        ed.selected = pending[0];
    }
    remember(before, undefined, path);
    if (initialUnits) setUnits(initialUnits);
    refresh();
    return true;
  }
  ed.previewEdge = (a, b, room = false) => {
    if (ed.tool === 'outline') return ed.outline.guide(b);
    const guide = { a, b, room, preview: true, measure: ed.tool === 'measure' };
    if (a && !guide.measure && distance(a, b) >= 4) {
      const item = room
        ? rectangle(a, b)
        : { type: 'wall', x: a.x, y: a.y, x2: b.x, y2: b.y, virtual: ed.tool === 'divider' };
      guide.invalid = wallDraftIssue(ed.objects, item);
    }
    return guide;
  };
  ed.drawExact = (dx, dy, initialUnits) => {
    if (drag || !ed.anchor || !['wall', 'divider', 'room', 'outline'].includes(ed.tool)) return false;
    const p = ed.anchor;
    const end = { x: p.x + dx, y: p.y + dy };
    const room = ed.tool === 'room';
    if (
      ![dx, dy, end.x, end.y].every(Number.isFinite) ||
      (room ? Math.min(Math.abs(dx), Math.abs(dy)) < 15 : Math.hypot(dx, dy) < 4)
    )
      return false;
    if (ed.tool === 'outline') return ed.outline.accept(end, initialUnits);
    const before = snapshot();
    const o = room
      ? { type: getType(), ...rectangle(p, end) }
      : { type: 'wall', x: p.x, y: p.y, x2: end.x, y2: end.y };
    if (ed.tool === 'divider') o.virtual = true;
    ed.selected = o;
    ed.objects.push(o);
    return commitShape(before, o, p, end, p, initialUnits);
  };
  function newOpening(tool, p, e) {
    const { x, y, angle = 0 } = snap(p, e, true);
    const item = { type: tool, x, y, angle, detached: !!e.altKey };
    if (tool === 'window') item.span = openingSpan(item);
    else {
      item.span = Math.min(1280, Math.max(1, (getUnits() || templateScale) * (tool === 'entry' ? 1 : 0.85)));
      item.reverseSwing = true;
    }
    const h = binding(ed.objects, item);
    if (h && ed.snap) slideOnHost(h, item, item);
    return item;
  }
  function snap(p, e, opening = false) {
    if (!ed.snap || e.altKey) return p;
    const seg = opening
        ? ed.objects.filter((o) => !o.virtual && (o.w || o.type === 'wall')).flatMap(edges)
        : drag.segments,
      range = (e.pointerType === 'touch' ? 15 : 9) / stage.scale;
    const nearest = (!opening && closest(p, seg, range, true)) || closest(p, seg, range);
    if (nearest) return nearest;
    if (opening) {
      const thick = ed.objects.filter(
        (o) =>
          !o.virtual && o.type === 'wall' && o.thickness > range * 2 && closest(p, edges(o), o.thickness / 2),
      );
      if (thick.length) return closest(p, thick.flatMap(edges), Infinity);
    }
    return { x: Math.round(p.x / 10) * 10, y: Math.round(p.y / 10) * 10 };
  }
  function previewErase(end) {
    const wall = ed.selected;
    const parts = eraseWallSection(wall, drag.lines, drag.p, end);
    drag.parts = parts;
    if (parts[0] === wall) {
      ed.erasePreview = null;
      return;
    }
    const head = parts.find((o) => o.x === wall.x && o.y === wall.y);
    const tail = parts.find((o) => o.x2 === wall.x2 && o.y2 === wall.y2);
    ed.erasePreview = {
      x: head?.x2 ?? wall.x,
      y: head?.y2 ?? wall.y,
      x2: tail?.x ?? wall.x2,
      y2: tail?.y ?? wall.y2,
      thickness: wall.thickness || 5,
    };
  }
  stage.onDraw = {
    leave() {
      if (drag) return;
      const changed = setHover(null);
      if (changed || ed.guide) {
        ed.guide = null;
        stage.render();
      }
    },
    hover(e) {
      if (drag || ed.measurement) return;
      const p = point(e);
      if (ed.tool === 'select') {
        const hit = selectionAt(ed.objects, ed.selected, p, stage.scale, e.pointerType);
        if (setHover(hit, e.altKey)) stage.render();
        return;
      }
      if (isPath() || ed.tool === 'room' || ed.tool === 'outline') {
        const room = ed.tool === 'room';
        const b = drawingPoint(p, e, room ? null : ed.anchor, wallSegments());
        ed.guide = ed.previewEdge(ed.anchor, b, room);
      } else if (['door', 'entry', 'window'].includes(ed.tool)) {
        const item = newOpening(ed.tool, p, e);
        const bound = binding(ed.objects, item);
        const invalid = !bound && ed.snap && !item.detached ? '靠近实体墙' : openingIssue(ed.objects, item);
        ed.guide = {
          b: { x: item.x, y: item.y, kind: bound ? '已吸附' : '自由放置' },
          opening: { angle: item.angle, span: openingSpan(item) },
          invalid,
        };
      } else return;
      stage.render();
    },
    down(e) {
      ed.guide = ed.measurement = null;
      const p = point(e),
        tool = ed.tool === 'divider' ? 'wall' : ed.tool;
      if (tool === 'outline') {
        const segments = wallSegments();
        const end = drawingPoint(p, e, ed.anchor, segments);
        drag = { tool, segments, end };
        ed.guide = ed.outline.guide(end);
        stage.render();
        return;
      }
      const selection =
        tool === 'select' ? selectionAt(ed.objects, ed.selected, p, stage.scale, e.pointerType) : null;
      const handle = selection?.handle;
      const hit =
        tool === 'select'
          ? selection?.object || null
          : tool === 'erase'
            ? pick(ed.objects, p, (e.pointerType === 'touch' ? 12 : 8) / stage.scale)
            : null;
      if (tool === 'select') setHover(selection, e.altKey);
      // 空白处轻点取消选择，拖动只移动视图。无需复制整张图纸或记录撤销。
      if (tool === 'select' && !hit) {
        drag = { tool: 'pan', x: e.clientX, y: e.clientY, x0: stage.offsetX, y0: stage.offsetY };
        return;
      }
      drag = {
        before: snapshot(),
        p,
        tool,
        segments: wallSegments(tool === 'select' ? hit : null),
        screen: { x: e.clientX, y: e.clientY },
        origin: ed.anchor,
        chain: chain(),
        index: ed.objects.indexOf(hit),
        previousSelection: ed.objects.indexOf(ed.selected),
        conflicts: openingConflict(ed.objects),
      };
      if (isPath()) {
        const b = drawingPoint(p, e, ed.anchor, drag.segments);
        drag.p = ed.anchor || b;
        drag.end = b;
        ed.guide = { a: drag.p, b, measure: tool === 'measure' };
        if (tool === 'measure') {
          ed.selected = null;
          stage.render();
          return;
        }
      }
      if (tool === 'select' || tool === 'erase') {
        if (tool === 'erase') {
          ed.selected = hit?.w || hit?.rings ? null : hit;
          if (hit?.type === 'wall') {
            drag.lines = wallLines(ed.objects.filter((a) => a !== hit));
            previewErase();
          } else if (hit?.w && sideAt(hit, p, 8 / stage.scale) >= 0) {
            warn('请先点击「转换为共用墙」，再拆除房间边线');
          }
          stage.render();
          return;
        }
        ed.selected = hit;
        if (hit) {
          drag.source = structuredClone(hit);
          if (isOpening(hit) && !e.altKey) drag.host = binding(ed.objects, hit);
          if (hit.w || hit.type === 'wall') drag.geometry = beginEdit(ed.objects, hit, e.altKey);
          if (hit.w) drag.side = selection.side;
          if (hit.w)
            drag.children = ed.objects
              .filter((t) => isItem(t) && inside(roomRings(hit), t))
              .map((item) => ({ item, x: item.x, y: item.y }));
          if (handle?.kind === 'corner') {
            drag.first = handle.index === 0;
            if (!e.altKey && hit.type === 'wall') drag.guard = cornerGuard(ed.objects, hit, drag.first);
            drag.corner = hit.w
              ? { x: 2 * hit.x - handle.x, y: 2 * hit.y - handle.y }
              : drag.first
                ? { x: hit.x2, y: hit.y2 }
                : { x: hit.x, y: hit.y };
            drag.grab = { x: handle.x - p.x, y: handle.y - p.y };
          }
        }
      } else if (Object.hasOwn(furniture, tool)) {
        ed.selected = makeItem(tool, p.x, p.y);
        ed.objects.push(ed.selected);
      } else if (tool !== 'center') {
        const opening = ['entry', 'door', 'window'].includes(tool);
        if (tool === 'room') {
          drag.end = drawingPoint(p, e, null, drag.segments);
          drag.p = ed.anchor || drag.end;
        }
        const { x, y } = tool === 'room' || tool === 'wall' ? drag.p : opening ? p : snap(p, e);
        drag.p = { x, y };
        const o =
          tool === 'room'
            ? { type: getType(), ...rectangle(drag.p, drag.end) }
            : tool === 'mark'
              ? { type: getType(), x, y }
              : tool === 'wall'
                ? { type: tool, x, y, x2: x, y2: y }
                : tool === 'pen'
                  ? { type: tool, points: [[p.x, p.y]] }
                  : newOpening(tool, p, e);
        if (tool === 'room') ed.guide = { b: drag.end };
        if (tool === 'wall') Object.assign(o, { x2: drag.end.x, y2: drag.end.y });
        if (ed.tool === 'divider') o.virtual = true;
        ed.objects.push(o);
        ed.selected = o;
      }
      stage.render();
    },
    move(e) {
      if (!drag) return;
      if (drag.tool === 'pan') {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < (e.pointerType === 'touch' ? 6 : 3)) return;
        drag.moved = true;
        stage.viewAdjusted = true;
        stage.offsetX = drag.x0 + dx;
        stage.offsetY = drag.y0 + dy;
        if (stage.canvas?.style) stage.canvas.style.cursor = 'grabbing';
        stage.render();
        return;
      }
      const { p, tool, source, corner } = drag,
        o = ed.selected,
        q = point(e);
      if (tool === 'outline') {
        drag.end = drawingPoint(q, e, ed.anchor, drag.segments);
        ed.guide = ed.outline.guide(drag.end);
        stage.render();
        return;
      }
      if (drag.grab) {
        q.x += drag.grab.x;
        q.y += drag.grab.y;
      }
      if (tool === 'select' || isPath() || tool === 'room') {
        if (
          !drag.moved &&
          distance(drag.screen, { x: e.clientX, y: e.clientY }) < (e.pointerType === 'touch' ? 6 : 3)
        )
          return;
        drag.moved = true;
      }
      if (isPath()) {
        const b = drawingPoint(q, e, p, drag.segments);
        drag.end = b;
        ed.guide = { a: p, b, measure: tool === 'measure' };
        if (tool === 'wall') {
          Object.assign(o, { x2: b.x, y2: b.y });
          ed.guide.invalid = wallDraftIssue(ed.objects, o);
        }
        stage.render();
        return;
      }
      if (tool === 'erase' && o?.type === 'wall') {
        if (Math.hypot(q.x - p.x, q.y - p.y) * stage.scale > 5) drag.dragged = true;
        if (drag.dragged) previewErase(q);
        stage.render();
        return;
      }
      if (tool === 'center' || tool === 'erase' || !o) return;
      if (isItem(o)) {
        const target = source ? { x: source.x + q.x - p.x, y: source.y + q.y - p.y } : q;
        const range = Math.min(
          (e.pointerType === 'touch' ? 14 : 9) / stage.scale,
          (getUnits() || templateScale) * 0.4,
        );
        const contact = ed.snap && !e.altKey && snapFurniture(ed.objects, o, target, range);
        o.x = contact ? contact.x : target.x;
        o.y = contact ? contact.y : target.y;
        ed.guide = contact ? { b: { ...contact.b, kind: '家具贴墙' }, contact } : null;
        stage.render();
        return;
      }
      if (drag.host && !e.altKey) {
        o.detached = false;
        slideOnHost(drag.host, o, { x: source.x + q.x - p.x, y: source.y + q.y - p.y });
        const invalid = openingIssue(ed.objects, o);
        ed.guide = invalid ? { b: o, invalid } : null;
        stage.render();
        return;
      }
      if (tool === 'pen') {
        const [x, y] = o.points.at(-1);
        if (Math.hypot(x - q.x, y - q.y) < 2) return;
        o.points.push([q.x, q.y]);
        stage.render();
        return;
      }
      const b = tool === 'room' || (corner && o.w) ? drawingPoint(q, e, null, drag.segments) : q,
        a = corner || p;
      if (drag.side >= 0 && !corner) {
        const i = drag.side;
        const start =
          i % 2
            ? source.x + ((i === 1 ? 1 : -1) * source.w) / 2
            : source.y + ((i === 2 ? 1 : -1) * source.h) / 2;
        const delta = i % 2 ? q.x - p.x : q.y - p.y;
        // 已按实测尺寸绘制的房间不一定落在网格上，只对拖动增量取整。
        drag.geometry.resize(i, start + (ed.snap && !e.altKey ? roundGrid(delta) : delta));
      } else if (corner && o.w) {
        drag.geometry.resize(a.x < source.x ? 1 : 3, b.x);
        drag.geometry.resize(a.y < source.y ? 2 : 0, b.y);
      } else if (tool === 'room') {
        drag.end = b;
        Object.assign(o, rectangle(a, b));
        ed.guide = o.w && o.h ? { b } : { a, b, room: true, preview: true };
      } else if (corner) {
        const end = drawingPoint(q, e, corner, drag.segments);
        ed.guide = { a: corner, b: end };
        drag.geometry.wall(drag.first ? { x: end.x, y: end.y } : { x2: end.x, y2: end.y });
      } else if (source?.type === 'wall') {
        let dx = q.x - p.x,
          dy = q.y - p.y;
        if (ed.snap && !e.altKey) {
          dx = Math.round(dx / 10) * 10;
          dy = Math.round(dy / 10) * 10;
        }
        if (!e.altKey) {
          const u = source.x2 - source.x,
            v = source.y2 - source.y;
          const k = (dx * u + dy * v) / (u * u + v * v || 1);
          dx -= u * k;
          dy -= v * k;
        }
        drag.error = drag.geometry.wall({
          x: source.x + dx,
          y: source.y + dy,
          x2: source.x2 + dx,
          y2: source.y2 + dy,
        });
        const count = drag.geometry.linkedCount;
        const kind =
          (count > 1 ? '联动 ' + count + ' 段 · ' : '平移 ') + lengthLabel(Math.hypot(dx, dy), getUnits());
        const blocked = [...openingConflict(ed.objects)].some((item) => !drag.conflicts.has(item));
        ed.guide = { b: { ...q, kind }, invalid: drag.error || (blocked ? '门窗冲突' : '') };
      } else if (source?.rings) return;
      else if (source) {
        let dx = q.x - p.x,
          dy = q.y - p.y;
        if (source.points) o.points = source.points.map(([x, y]) => [x + dx, y + dy]);
        else {
          const t =
            o.w && ed.snap && !e.altKey
              ? { x: source.x + roundGrid(dx), y: source.y + roundGrid(dy) }
              : snap({ x: source.x + dx, y: source.y + dy }, e, o.angle != null);
          dx = t.x - source.x;
          dy = t.y - source.y;
          o.x = t.x;
          o.y = t.y;
          for (const child of drag.children || []) {
            child.item.x = child.x + dx;
            child.item.y = child.y + dy;
          }
          if (o.w) drag.geometry.update();
          if (o.angle != null) o.detached = !!e.altKey;
          if (o.angle != null && t.angle != null) o.angle = t.angle;
        }
      } else if (isOpening(o)) {
        Object.assign(o, newOpening(tool, q, e));
      } else if (tool === 'mark') {
        const t = snap(q, e);
        o.x = t.x;
        o.y = t.y;
      }
      if (source?.type === 'wall') {
        ed.objects = [...ed.objects.filter((a) => !a.rings), ...drag.before.objects.filter((a) => a.rings)];
        syncRooms(ed);
        if (drag.guard) {
          drag.error = drag.guard(ed.objects);
          ed.guide.invalid = drag.error;
        }
      }
      stage.render();
    },
    up(e) {
      if (!drag) return;
      const { before, tool } = drag,
        o = ed.selected;
      setHover(null);
      if (tool === 'pan') {
        const tapped = !drag.moved;
        drag = null;
        if (tapped && ed.selected) {
          ed.selected = null;
          refresh();
        }
        return;
      }
      if (tool === 'outline') {
        const { end } = drag;
        drag = null;
        ed.guide = null;
        ed.outline.accept(end);
        return;
      }
      if (drag.error) {
        const error = drag.error;
        restore(before, null, drag.index);
        warn(error + '，已恢复原状');
        return;
      }
      if (tool === 'center') {
        ed.center = point(e);
        ed.selected = null;
      }
      ed.guide = null;
      if (isPath()) {
        const { origin, p, end } = drag;
        const short = distance(p, end) < (tool === 'measure' ? 0.01 : 4);
        if (short || tool === 'measure') {
          if (tool === 'wall') ed.objects.pop();
          if (short && !origin) {
            ed.anchor = ed.chainStart = p;
            ed.chainLength = 0;
          } else if (tool === 'measure') {
            ed.finish();
            if (!short) ed.measurement = { a: p, b: end, measure: true };
          }
          ed.selected = null;
          drag = null;
          refresh();
          return;
        }
        drag = null;
        commitShape(before, o, p, end, origin);
        return;
      }
      if (tool === 'room') {
        const { origin, p, end } = drag;
        drag = null;
        if (!origin && distance(p, end) < 4) {
          ed.objects.pop();
          ed.selected = null;
          ed.anchor = p;
          refresh();
        } else if (Math.min(o.w, o.h) < 15) {
          ed.objects.pop();
          ed.selected = null;
          refresh();
          warn('房间太小，请重新选择对角点');
        } else commitShape(before, o, p, end, origin);
        return;
      }
      if (tool === 'erase' && o) {
        ed.erasePreview = null;
        if (o.type === 'wall') {
          if (drag.parts[0] !== o) removeWall(o, drag.parts);
        } else ed.objects = ed.objects.filter((a) => a !== o);
        ed.selected = null;
      }
      if (
        tool !== 'erase' &&
        o &&
        ((o.w != null && Math.min(o.w, o.h) < 15) ||
          (o.type === 'wall' && Math.hypot(o.x - o.x2, o.y - o.y2) < 4) ||
          o.points?.length === 1)
      ) {
        restore(before);
        return;
      }
      if (o && tool !== 'erase') {
        if (isOpening(o) && !drag.source && !o.detached && ed.snap && !binding(ed.objects, o)) {
          restore(before);
          warn('请靠近墙线放置门窗，按 Alt 可自由放置');
          return;
        }
        const movedOpening = isOpening(o) && (!drag.source || o.x !== drag.source.x || o.y !== drag.source.y);
        if (movedOpening) {
          fitOpening(ed.objects, o);
          if (drag.source && !checkOpenings(before, drag.conflicts, drag.index)) return;
        }
        const issue = movedOpening && openingIssue(ed.objects, o);
        if (issue) {
          restore(before);
          warn(issue + '，请换一个位置');
          return;
        }
        ed.unique(o);
      }
      if (
        tool !== 'erase' &&
        o?.type === 'wall' &&
        (tool !== 'select' || JSON.stringify(o) !== JSON.stringify(drag.source))
      ) {
        const result = rebuildWall(o);
        if (result.error) {
          restore(before);
          warn(result.error);
          return;
        }
      }
      if (drag.geometry && !checkOpenings(before, drag.conflicts, drag.index)) return;
      if (JSON.stringify(before) !== JSON.stringify(drawing())) remember(before);
      drag = null;
      refresh();
    },
    cancel() {
      if (drag?.tool === 'pan') {
        drag = null;
        setHover(null);
      } else if (drag?.tool === 'outline') {
        drag = null;
        ed.guide = null;
        stage.render();
      } else if (drag?.tool === 'select' && !drag.moved) {
        // 第二指落下时首指只做了命中检查。还原选区即可，不保存也不重建图纸。
        ed.selected = ed.objects[drag.previousSelection] || null;
        drag = null;
        setHover(null);
        stage.render();
      } else if (drag) restore(drag.before, drag.chain, drag.previousSelection);
    },
  };
  return ed;
}
