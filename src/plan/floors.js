// 楼层共用朝向、比例尺与平面坐标。旧版图纸只在显式升级时改写。
export function asBuilding(state) {
  if (Array.isArray(state.floors)) return state;
  const { objects = [], rooms, center, imageKey, ...shared } = state;
  return {
    ...shared,
    version: 5,
    activeFloorId: '1F',
    connections: [],
    floors: [{ id: '1F', name: '一层', elevation: 0, objects, rooms, center, imageKey }],
  };
}

export function floorView(state, id = state?.activeFloorId) {
  if (!Array.isArray(state?.floors)) return state;
  const { floors, ...shared } = state;
  const floor = id == null ? floors[0] : floors.find((f) => f.id === id);
  if (!floor || !Array.isArray(floor.objects)) throw Error('楼层数据不完整，请检查户型。');
  return {
    ...shared,
    activeFloorId: floor.id,
    objects: floor.objects,
    rooms: floor.rooms,
    center: floor.center,
    imageKey: floor.imageKey,
  };
}

export function updateFloor(building, state) {
  if (!building?.floors) return state;
  const { objects, rooms, center, imageKey, version, ...shared } = state;
  const id = floorView(building).activeFloorId;
  return {
    ...building,
    ...shared,
    activeFloorId: id,
    floors: building.floors.map((f) => (f.id === id ? { ...f, objects, rooms, center, imageKey } : f)),
  };
}
