import { beginEdit, sideAt, binding, slideOnHost, fitOpening, overlapsOpening } from './constraints.js';
import { isItem, makeItem, furniture } from './furniture.js';
import { inside, eraseWallSection, sharedWalls } from './geometry.js';
import { roomRings, closest, edges, pick, bounds, openingSpan, isOpening, syncRooms } from './model.js';

export function createEditor(stage, refresh, getType, getUnits = () => 40, warn = () => {}) {
  const past = [],
    future = [];
  let drag;
  const ed = { objects: [], center: { x: 0, y: 0 }, selected: null, tool: 'select', snap: true };
  const snapshot = () => structuredClone({ objects: ed.objects, center: ed.center });
  const remember = (before) => {
    past.push(before);
    if (past.length > 50) past.shift();
    future.length = 0;
  };
  function restore(state) {
    ed.erasePreview = null;
    Object.assign(ed, state);
    ed.selected = null;
    ed.anchor = null;
    drag = null;
    refresh();
  }
  ed.load = (state) => {
    past.length = future.length = 0;
    syncRooms(state);
    restore(state);
  };
  ed.undo = () => {
    if (ed.anchor) {
      ed.anchor = null;
      stage.render();
    }
    if (past.length) {
      future.push(snapshot());
      restore(past.pop());
    }
  };
  ed.redo = () => {
    if (future.length) {
      past.push(snapshot());
      restore(future.pop());
    }
  };
  ed.change = (fn) => {
    const before = snapshot();
    fn();
    if (JSON.stringify(before) !== JSON.stringify({ objects: ed.objects, center: ed.center }))
      remember(before);
    refresh();
  };
  function supported(hosts, item) {
    return hosts.some((host) => {
      if (!host.w && host.type !== 'wall') return false;
      const link = binding([host], item);
      if (!link) return false;
      const [x, y, u, v] = link.line;
      return Math.min(link.t, 1 - link.t) * Math.hypot(u - x, v - y) >= openingSpan(item) / 2 - 1e-6;
    });
  }
  const wallLines = (objects) =>
    objects
      .filter((a) => a.w || a.type === 'wall')
      .flatMap(edges)
      .map(([x, y, x2, y2]) => ({ type: 'wall', x, y, x2, y2 }));
  ed.convertRooms = () => {
    const rects = ed.objects.filter((o) => o.w);
    if (!rects.length) return false;
    const walls = sharedWalls([...ed.objects.filter((o) => o.type === 'wall'), ...wallLines(rects)]);
    if (ed.objects.some((o) => isOpening(o) && supported(ed.objects, o) && !supported(walls, o))) {
      warn('有门窗跨过墙体交点，请移动后再转换');
      return false;
    }
    const prior = rects.map((o) => ({ x: o.x, y: o.y, type: o.type, uid: o.uid, rings: roomRings(o) }));
    ed.change(() => {
      ed.selected = ed.anchor = null;
      ed.objects = [...ed.objects.filter((o) => !o.w && o.type !== 'wall'), ...walls, ...prior];
      syncRooms(ed);
    });
    return true;
  };
  function removeWall(wall, parts = []) {
    const others = ed.objects.filter((a) => a !== wall);
    const next = [...others, ...parts];
    if (others.some((a) => isOpening(a) && binding([wall], a) && !supported(next, a))) {
      warn('这段墙上有门窗，请先移走门窗');
      return false;
    }
    ed.objects = next;
    syncRooms(ed);
    return true;
  }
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
  const point = (e) => {
    const p = stage.screenToRotateLayer(e.clientX, e.clientY);
    return { x: p.x + ed.center.x, y: p.y + ed.center.y };
  };
  function snap(p, e, opening = false) {
    if (!ed.snap || e.altKey) return p;
    const seg = opening
        ? ed.objects.filter((o) => !o.virtual && (o.w || o.type === 'wall')).flatMap(edges)
        : drag.segments,
      range = (ed.tool === 'divider' ? 14 : 9) / stage.scale;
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
    down(e) {
      const p = point(e),
        tool = ed.tool === 'divider' ? 'wall' : ed.tool;
      const old = ed.selected;
      // 共用角点先交给当前选区，避免相邻房间抢走缩放手柄。
      const handle =
        tool === 'select' &&
        old &&
        (old.w || old.type === 'wall') &&
        closest(p, edges(old), 10 / stage.scale, true);
      const hit = handle ? old : pick(ed.objects, p, 8 / stage.scale);
      drag = {
        before: snapshot(),
        p,
        tool,
        segments: ed.objects
          .filter((o) => o !== (tool === 'select' ? hit : null) && o.type !== 'pen')
          .flatMap(edges),
      };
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
          if (hit.w) drag.side = sideAt(hit, p, 7 / stage.scale);
          if (hit.w)
            drag.children = ed.objects
              .filter((t) => isItem(t) && inside(roomRings(hit), t))
              .map((item) => ({ item, x: item.x, y: item.y }));
          if (old === hit && (hit.w || hit.type === 'wall')) {
            for (const [x, y, u, v] of edges(hit)) {
              if (Math.hypot(p.x - x, p.y - y) < 10 / stage.scale)
                drag.corner = hit.w ? { x, y } : { x: u, y: v };
            }
            if (hit.w && drag.corner)
              drag.corner = { x: hit.x * 2 - drag.corner.x, y: hit.y * 2 - drag.corner.y };
            if (hit.type === 'wall' && Math.hypot(p.x - hit.x2, p.y - hit.y2) < 10 / stage.scale)
              drag.corner = { x: hit.x, y: hit.y };
            if (hit.type === 'wall' && drag.corner)
              drag.first = drag.corner.x === hit.x2 && drag.corner.y === hit.y2;
          }
        }
      } else if (Object.hasOwn(furniture, tool)) {
        ed.selected = makeItem(tool, p.x, p.y);
        ed.objects.push(ed.selected);
      } else if (tool !== 'center') {
        const opening = ['entry', 'door', 'window'].includes(tool);
        const { x, y, angle = 0 } = snap(p, e, opening);
        drag.p = { x, y };
        const o =
          tool === 'room'
            ? { type: getType(), x, y, w: 1, h: 1 }
            : tool === 'mark'
              ? { type: getType(), x, y }
              : tool === 'wall'
                ? { type: tool, x, y, x2: x, y2: y }
                : tool === 'pen'
                  ? { type: tool, points: [[p.x, p.y]] }
                  : { type: tool, x, y, angle, detached: !!e.altKey };
        if (tool === 'door' || tool === 'entry') {
          o.span = Math.min(1280, Math.max(1, (getUnits() || 40) * (tool === 'entry' ? 1 : 0.85)));
          o.reverseSwing = true;
        }
        if (ed.tool === 'divider') o.virtual = true;
        ed.objects.push(o);
        ed.selected = o;
      }
      stage.render();
    },
    move(e) {
      if (!drag) return;
      const { p, tool, source, corner } = drag,
        o = ed.selected,
        q = point(e);
      if (tool === 'erase' && o?.type === 'wall') {
        if (Math.hypot(q.x - p.x, q.y - p.y) * stage.scale > 5) drag.dragged = true;
        if (drag.dragged) previewErase(q);
        stage.render();
        return;
      }
      if (tool === 'center' || tool === 'erase' || !o) return;
      if (isItem(o)) {
        o.x = source ? source.x + q.x - p.x : q.x;
        o.y = source ? source.y + q.y - p.y : q.y;
        stage.render();
        return;
      }
      if (drag.host && !e.altKey) {
        o.detached = false;
        slideOnHost(drag.host, o, { x: source.x + q.x - p.x, y: source.y + q.y - p.y });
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
      const b = snap(q, e, ['entry', 'door', 'window'].includes(o.type)),
        a = corner || p;
      if (drag.side >= 0 && !corner) {
        const i = drag.side;
        const v =
          i % 2
            ? source.x + ((i === 1 ? 1 : -1) * source.w) / 2 + q.x - p.x
            : source.y + ((i === 2 ? 1 : -1) * source.h) / 2 + q.y - p.y;
        drag.geometry.resize(i, ed.snap && !e.altKey ? Math.round(v / 10) * 10 : v);
      } else if (corner && o.w) {
        drag.geometry.resize(a.x < source.x ? 1 : 3, b.x);
        drag.geometry.resize(a.y < source.y ? 2 : 0, b.y);
      } else if (tool === 'room') {
        Object.assign(o, {
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2,
          w: Math.abs(a.x - b.x),
          h: Math.abs(a.y - b.y),
        });
      } else if (tool === 'wall' || corner) {
        if (!e.altKey && ed.snap) {
          if (Math.abs(a.x - b.x) < 8 / stage.scale) b.x = a.x;
          if (Math.abs(a.y - b.y) < 8 / stage.scale) b.y = a.y;
        }
        if (corner) {
          drag.geometry.wall(drag.first ? { x: b.x, y: b.y } : { x2: b.x, y2: b.y });
        } else Object.assign(o, { x: a.x, y: a.y, x2: b.x, y2: b.y });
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
        drag.geometry.wall({ x: source.x + dx, y: source.y + dy, x2: source.x2 + dx, y2: source.y2 + dy });
      } else if (source?.rings) return;
      else if (source) {
        let dx = q.x - p.x,
          dy = q.y - p.y;
        if (source.points) o.points = source.points.map(([x, y]) => [x + dx, y + dy]);
        else {
          const t = snap({ x: source.x + dx, y: source.y + dy }, e, o.angle != null);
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
      } else if (o.angle != null || tool === 'mark') {
        o.x = b.x;
        o.y = b.y;
        if (isOpening(o)) {
          o.angle = b.angle ?? o.angle;
          o.detached = !!e.altKey;
        }
      }
      if (source?.type === 'wall') {
        ed.objects = [...ed.objects.filter((a) => !a.rings), ...drag.before.objects.filter((a) => a.rings)];
        syncRooms(ed);
      }
      stage.render();
    },
    up(e) {
      if (!drag) return;
      const { before, tool } = drag,
        o = ed.selected;
      if (tool === 'center') {
        ed.center = point(e);
        ed.selected = null;
      }
      if (tool === 'wall' && Math.hypot(o.x - o.x2, o.y - o.y2) < 4) {
        if (!ed.anchor) {
          ed.anchor = { x: o.x, y: o.y };
          ed.objects.pop();
          ed.selected = null;
          drag = null;
          refresh();
          return;
        }
        o.x2 = o.x;
        o.y2 = o.y;
        o.x = ed.anchor.x;
        o.y = ed.anchor.y;
        if (ed.snap && !e?.altKey) {
          if (Math.abs(o.x2 - o.x) < 8 / stage.scale) o.x2 = o.x;
          if (Math.abs(o.y2 - o.y) < 8 / stage.scale) o.y2 = o.y;
        }
        ed.anchor = { x: o.x2, y: o.y2 };
      } else ed.anchor = null;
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
        if (isOpening(o) && !drag.source && !o.detached && ed.snap) {
          const h = binding(ed.objects, o);
          if (!h) {
            restore(before);
            warn('请靠近墙线放置门窗，按 Alt 可自由放置');
            return;
          }
          const [x, y, u, v] = h.line;
          o.span = Math.min(openingSpan(o), Math.hypot(u - x, v - y));
        }
        const movedOpening = isOpening(o) && (!drag.source || o.x !== drag.source.x || o.y !== drag.source.y);
        if (movedOpening) fitOpening(ed.objects, o);
        if (movedOpening && overlapsOpening(ed.objects, o)) {
          restore(before);
          warn('门窗位置重叠，请换一个位置');
          return;
        }
        ed.unique(o);
      }
      if (
        tool !== 'erase' &&
        o?.type === 'wall' &&
        (tool !== 'select' || JSON.stringify(o) !== JSON.stringify(drag.source))
      )
        syncRooms(ed);
      if (JSON.stringify(before) !== JSON.stringify({ objects: ed.objects, center: ed.center }))
        remember(before);
      drag = null;
      refresh();
    },
    cancel() {
      if (drag) restore(drag.before);
    },
  };
  return ed;
}
