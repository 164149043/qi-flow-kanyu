'''从 Z-Anatomy 的 Blender 工程里导出内景用的脏腑（未减面版）。在 Blender 里运行，由 scripts/neijing-viscera.mjs 调用。

Acu361 的模型把每个结构减面到源工程的三分之一多一点，脏腑单独查看时凑得很近，就看得出来。
这里把脏腑按源工程的原样导出：应用修改器、三角化、曲线转网格，单位换成毫米，+Y 朝上。
不带材质和分组：运行时只按节点名把几何换上去，颜色、归属、编号都沿用原来的。

用法（后台模式。必须带 --disable-autoexec，工程里内嵌了自启动脚本）：
  blender.exe --background --factory-startup --disable-autoexec <Startup.blend> --python neijing-viscera.py -- --out <目录> [--only 名字,名字] [--subdiv 1]

输出 <目录>/viscera-raw.glb：每个结构一个节点，节点名就是 Z-Anatomy 里的原名，顶点已经是世界坐标。
stdout 上每个结构一行 VISCERA|名字|三角形数|顶点数|x0,y0,z0,x1,y1,z1（包围盒，毫米）。
'''
import json
import struct
import sys

import bpy
from mathutils import Matrix

# 脏腑在人体模型器官层里的全部成员：整体的那块肝、8 个肝分段，和其余 40 个部件
NAMES = [
    'Liver',
    'Left posterior lateral segment of liver (II)', 'Left anterior lateral segment of liver (III)', 'Left medial segment of liver (IV)',
    'Anterior medial segment of liver (V)', 'Anterior lateral segment of liver (VI)', 'Posterior lateral segment of liver (VII)',
    'Posterior segment of liver (I)', 'Posterior medial segment of liver (VIII)',
    'Gallbladder', 'Bile duct',
    'Right atrium', 'Right ventricle', 'Left atrium', 'Left ventricle',
    'Inferior papillary muscle of right ventricle', 'Anterior papillary muscle of right ventricle', 'Septal papillary muscle of right ventricle',
    'Inferior papillary muscle of left ventricle',
    'Inferior leaflet of right atrioventricular valve', 'Septal leaflet of right atrioventricular valve', 'Posterior leaflet of left atrioventricular valve',
    'Left coronary leaflet', 'Non-coronary leaflet', 'Right coronary leaflet',
    'Anterior semilunar leaflet of pulmonary valve', 'Left semilunar leaflet of pulmonary valve', 'Right semilunar leaflet of pulmonary valve',
    'Spleen', 'Stomach', 'Mucosa of stomach',
    'Duodenum', 'Jejunum',
    'Vermiform appendix', 'Free taenia', 'Mesocolic taenia', 'Omental taenia',
    'Sigmoid colon', 'Ascending colon', 'Descending colon', 'Transverse colon',
    'Superior lobe of right lung', 'Middle lobe of right lung', 'Inferior lobe of right lung', 'Superior lobe of left lung', 'Inferior lobe of left lung',
    'Kidney.l', 'Kidney.r', 'Urinary bladder',
]


def read_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    out = {'out': None, 'only': None, 'subdiv': None}
    i = 0
    while i < len(argv):
        k = argv[i].lstrip('-')
        if k in out and i + 1 < len(argv):
            out[k] = argv[i + 1]
            i += 2
        else:
            i += 1
    if out['only']:
        out['only'] = [n for n in out['only'].split(',') if n]
    if out['subdiv']:
        out['subdiv'] = int(out['subdiv'])
    return out


def evaluate(name, subdiv):
    '''把一个对象求值成三角化的网格（应用修改器；曲线转成它倒角出来的管子），顶点换成世界坐标，再放大到毫米'''
    o = bpy.data.objects.get(name)
    if o is None or o.type not in {'MESH', 'CURVE'}:
        return None, 'missing'
    # 想要更圆的话，临时把细分曲面的级数调高（不动工程：这是后台进程，不保存）
    if subdiv is not None:
        for m in o.modifiers:
            if m.type == 'SUBSURF':
                m.levels = subdiv
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=False, depsgraph=dg)
    me.transform(Matrix.Scale(1000.0, 4) @ o.matrix_world)  # 米换成毫米
    me.calc_loop_triangles()
    return me, o.type


def to_glb(me, name, a0):
    '''一个网格的数据段。只有位置、法线、三角形。Blender 的 Z 朝上换成 glTF 的 Y 朝上。
    a0 是这个结构的数据描述（accessor）在整个文件里从第几个开始：三个描述依次是位置、法线、三角形'''
    vs, ns, idx = [], [], []
    for v in me.vertices:
        x, y, z = v.co
        vs += (x, z, -y)
        nx, ny, nz = v.normal
        ns += (nx, nz, -ny)
    for t in me.loop_triangles:
        idx += t.vertices
    lo = [min(vs[c::3]) for c in range(3)]
    hi = [max(vs[c::3]) for c in range(3)]
    wide = len(me.vertices) > 65535
    pos = struct.pack('<%df' % len(vs), *vs)
    nrm = struct.pack('<%df' % len(ns), *ns)
    ind = struct.pack('<%d%s' % (len(idx), 'I' if wide else 'H'), *idx)

    blob = bytearray()
    views, accessors = [], []

    def view(data, target):
        while len(blob) % 4:
            blob.append(0)
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data), 'target': target})
        blob.extend(data)  # 这个内层函数里只调用方法、不做赋值，改的才是外面那个 blob
        return len(views) - 1

    a_pos = a0
    accessors.append({'bufferView': view(pos, 34962), 'componentType': 5126, 'count': len(vs) // 3, 'type': 'VEC3', 'min': lo, 'max': hi})
    accessors.append({'bufferView': view(nrm, 34962), 'componentType': 5126, 'count': len(ns) // 3, 'type': 'VEC3'})
    accessors.append({'bufferView': view(ind, 34963), 'componentType': 5125 if wide else 5123, 'count': len(idx), 'type': 'SCALAR'})
    return {'name': name, 'primitives': [{'attributes': {'POSITION': a_pos, 'NORMAL': a_pos + 1}, 'indices': a_pos + 2, 'mode': 4}]}, views, accessors, blob, lo, hi


def main():
    args = read_args()
    if not args['out']:
        raise SystemExit('缺 --out 输出目录')
    names = args['only'] or NAMES
    meshes, views, accessors, nodes, blob = [], [], [], [], bytearray()
    report = []
    for name in names:
        me, kind = evaluate(name, args['subdiv'])
        if me is None:
            report.append((name, kind, 0, 0, None, None))
            continue
        mesh, v, a, b, lo, hi = to_glb(me, name, len(accessors))
        # to_glb 里各项编号都从 0 数起，是这一个结构内部的：
        # 数据段（bufferView）的编号要加上前面已有的段数，位置要加上前面已有的数据长度
        base = len(views)
        for x in a:
            x['bufferView'] += base
        while len(blob) % 4:
            blob += b'\0'
        for x in v:
            x['byteOffset'] += len(blob)
        views += v
        accessors += a
        blob += b
        nodes.append({'name': name, 'mesh': len(meshes)})
        meshes.append(mesh)
        report.append((name, kind, len(me.loop_triangles), len(me.vertices), lo, hi))
        bpy.data.meshes.remove(me)
    doc = {
        'asset': {'version': '2.0', 'generator': 'neijing-viscera'},
        'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes,
        'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}],
    }
    js = json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
    js += b' ' * (-len(js) % 4)
    blob += b'\0' * (-len(blob) % 4)
    total = 12 + 8 + len(js) + 8 + len(blob)
    path = args['out'].rstrip('/\\') + '/viscera-raw.glb'
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(js), 0x4E4F534A))
        f.write(js)
        f.write(struct.pack('<II', len(blob), 0x004E4942))
        f.write(blob)
    for name, kind, tri, vert, lo, hi in report:
        box = '' if lo is None else ','.join('%.1f' % c for c in lo + hi)
        print('VISCERA|%s|%s|%d|%d|%s' % (name, kind, tri, vert, box))
    print('VISCERA-WROTE|%s|%.0f KB|%d 个结构' % (path, total / 1024, len(nodes)))


main()
