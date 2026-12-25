import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 老子的配置：dev 阶段不挂 singlefile（它是 build 内联用的，dev 挂上纯添乱）
// build 阶段才启用 singlefile 把一切内联成单文件（复刻原站 418KB 交付）
//
// 六入口（index=星空门户 / qiliu=炁流3D / kanyu=堪舆 / mingli=命理 / dongtian=洞天 / neijing=内景）——
// singlefile 官方不支持多入口（wontfix, issue #51），所以跑六次独立构建（npm run build 串联），
// 每次单入口各产一个单文件：
//   vite build                 → dist/index.html（第一次，清空 dist；不带 --mode 时 mode='production'）
//   vite build --mode kanyu    → dist/kanyu.html（后几次 emptyOutDir:false 别删前面产物）
//   vite build --mode qiliu    → dist/qiliu.html
//   vite build --mode mingli   → dist/mingli.html
//   vite build --mode dongtian → dist/dongtian.html（多文件产物）
//   vite build --mode neijing  → dist/neijing.html（多文件产物，带 12MB 人体模型）
// dev 无 singlefile，/ 与 /qiliu.html、/kanyu.html 直接按路径访问，input 配置无所谓但留着没坏处。
//
// 洞天（dongtian，文字修仙游戏，2026-10 接入，基于开源 react-xiuxian-game 改造）：
//   - react() 插件全局挂无副作用（主项目四入口纯原生 JS，无 .tsx 文件）
//   - 豁免 singlefile：19 个 lazy 弹窗走 hash 资产管线，体量不适合单文件内联
//   - 源码内全相对导入（无 @ 别名），整树锁在 src/dongtian 子树内不与主项目冲突
//   - 剥离了原项目的账号/云存档/排行榜/人物志/聊天/联机市场等网络层，纯本地单机
//
// 内景（neijing，人身五行 3D 图谱，2026-11 新建）：
//   - React 19 + TypeScript，整树锁在 src/neijing 子树；tsconfig 只检查这个目录
//   - three 0.179.1 以别名包 three-next 引入（炁流页 2026-12-21 也从 0.144 对齐到这一份）；各入口各自打包互不相干
//   - 豁免 singlefile：七层人体模型 12MB，多文件产物；模型随入口打包（src/neijing/assets，不进 public，
//     别的入口的构建不会带上它）
//   - 类型检查不在构建里（Vite 只转译不查类型），想查跑 npm run typecheck

const multiFile = (mode) => mode === 'dongtian' || mode === 'neijing';
const entry = (mode) =>
  mode === 'kanyu' ? { kanyu: 'kanyu.html' }
  : mode === 'qiliu' ? { qiliu: 'qiliu.html' }
  : mode === 'mingli' ? { mingli: 'mingli.html' }
  : mode === 'dongtian' ? { dongtian: 'dongtian.html' }
  : mode === 'neijing' ? { neijing: 'neijing.html' }
  : { main: 'index.html' };

export default defineConfig(({ command, mode }) => ({
  // base 相对路径：四单文件入口全内联无感；dongtian / neijing 多文件产物（js/css/字体/模型引用）必须相对，
  // 部署到 Vercel / GitHub Pages 子路径都不 404。dev 下 './' 等价 '/'。
  base: './',
  plugins: [react(), ...(command === 'build' && !multiFile(mode) ? [viteSingleFile()] : [])],
  worker: {
    format: 'es'
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1000,
    emptyOutDir: mode === 'production',   // 仅第一次构建清空 dist；其余入口阶段绝不能清
    // 自定义 mode 下 vite 会把 process.env.NODE_ENV 替换成 'development'——钉回 production 封死漂移
    // （three/lunar 无 NODE_ENV 分支，@vercel/analytics 有 dev 警告分支，钉住只赚不亏）
    ...(command === 'build' ? { define: { 'process.env.NODE_ENV': '"production"' } } : {}),
    // 内景的模型和数据是随入口打包的静态文件：再小也不内联成 base64
    ...(mode === 'neijing' ? { assetsInlineLimit: () => false } : {}),
    rollupOptions: {
      input: entry(mode),
      ...(mode === 'neijing' ? {
        output: {
          manualChunks(id) {
            if (id.includes('/node_modules/three-next/')) return 'neijing-three';
          },
        },
      } : {}),
    },
  },
  // lunar-javascript 是大 CJS 包：运行时首次 import 会触发“新依赖→重新预构建”卡死 server，
  // 启动时显式预构建可避免（kanyu 页黄历/干支模块用）
  optimizeDeps: { include: ['lunar-javascript'] },
  server: {
    open: true,
    port: 5173
  },
  // vitest（P4）：堪舆 core 术数算法单测（bazhai/feixing-year/scoring）；内景的五行传导也在这里（.ts）
  // setup.js 把 globalThis.window mock 成 globalThis——legacy IIFE 垫片（bagua/feixing/xuankong）要挂 window.XQ
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js', 'tests/**/*.test.ts'],
    setupFiles: ['tests/setup.js'],
  },
}));
