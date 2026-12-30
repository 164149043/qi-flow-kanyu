// 每个版本用独立键，避免两个页面追加时重写整份历史和复活已删除的版本。
const prefix = 'kanyu:version:';
export const manualLimit = 8;
export const autoLimit = 8;
const interval = 5 * 60 * 1000;

export function listVersions(storage, id) {
  const scope = id ? prefix + id + ':' : prefix;
  const rows = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(scope)) continue;
    try {
      const row = JSON.parse(storage.getItem(key));
      if (row?.state && Number.isFinite(row.time)) rows.push({ ...row, key });
    } catch {
      // 单个损坏的版本不影响其他版本或当前图纸。
    }
  }
  return rows.sort((a, b) => b.time - a.time);
}

export const imageKeys = (state) =>
  [state?.imageKey, ...(state?.floors || []).map((f) => f.imageKey)].filter(Boolean);

// rooms 是从 objects 派生的分析数据，可在重新打开时计算。
function compact(state) {
  const copy = { ...state };
  if (Array.isArray(copy.objects)) delete copy.rooms;
  if (copy.floors) copy.floors = copy.floors.map(compact);
  delete copy.revision;
  return copy;
}

function drawing(state) {
  const { objects, imageKey, center, tracing, unitsPerMeter, floors, connections } = state;
  // 隐藏底图、调透明度和切换工具不占用自动备份。只比较影响描摹位置的变换。
  const transform = imageKey ? [tracing?.x ?? 0, tracing?.y ?? 0, tracing?.scale ?? 1] : null;
  return {
    objects,
    imageKey: imageKey ?? null,
    center: center ?? { x: 0, y: 0 },
    transform,
    unitsPerMeter: unitsPerMeter ?? null,
    floors: floors?.map(drawing),
    connections,
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function autoLabel(before, after) {
  const old = before.floors || [before];
  if (!old.some((floor) => floor.objects?.length || floor.imageKey)) return;
  if (!same(imageKeys(before), imageKeys(after))) return '变更底图前';
  if ((before.unitsPerMeter ?? null) !== (after.unitsPerMeter ?? null)) return '调整比例尺前';
  const next = after.floors || [after];
  if (old.length > next.length) return '删除楼层前';
  if (
    old.some((floor, i) => {
      const current = next[i]?.objects || [];
      const ids = new Set(current.map((o) => o.uid));
      // 围合区域会因重算改变标识，关注被移除的实体和手绘对象。
      return (
        (floor.objects || []).filter((o) => !o.rings).length > current.filter((o) => !o.rings).length ||
        floor.objects?.some((o) => !o.rings && o.uid && !ids.has(o.uid))
      );
    })
  )
    return '移除或转换对象前';
  return same(drawing(before), drawing(after)) ? null : '编辑前';
}

// 先写新版本再回收最早的自动版本。空间不足时不会影响图纸和既有备份。
export function appendVersion(storage, id, token, before, { name, after }) {
  const label = after ? autoLabel(before, after) : name || '手动保存';
  if (!label) return;
  const history = listVersions(storage, id);
  const auto = history.filter((row) => row.auto);
  const time = Math.max(Date.now(), (history[0]?.time ?? 0) + 1);
  if (after && label === '编辑前' && auto[0] && time - auto[0].time < interval) return;
  if (!after && history.length - auto.length >= manualLimit)
    throw Error('手动版本已满，请删除不再需要的版本。');
  const state = compact(before);
  if (after && history[0] && same(drawing(history[0].state), drawing(state))) return;
  const key = prefix + id + ':' + token;
  const row = { auto: !!after, label, time, state };
  storage.setItem(key, JSON.stringify(row));
  return { key, expired: after ? auto.slice(autoLimit - 1) : [] };
}
