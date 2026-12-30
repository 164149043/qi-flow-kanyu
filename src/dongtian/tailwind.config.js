/** @type {import('tailwindcss').Config} */
// 月下山水 · 五行和物品稀有度保持独立语义色。
export default {
  content: ['./index.html', './**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        // 楷体系统栈（零下载），替代原 Noto Serif SC
        serif: ['KaiTi', 'STKaiti', '楷体', '"Noto Serif SC"', 'serif'],
      },
      colors: {
        // 夜空冷黑阶（覆盖原 ink 暖灰）
        ink: {
          900: '#081519',
          800: '#0c1d21',
          700: '#192f33',
        },
        // 星幕冷阶（覆盖原 paper 宣纸暖米）
        paper: {
          100: '#eef3fa',
          200: '#dde6f2',
          800: '#132629',
          900: '#0d1d21',
        },
        // astra 双色（主站同源：霁青+赭橙）
        astra: {
          cyan: '#6DCBF4',
          ember: '#F87915',
        },
        mystic: {
          gold: '#ebce97',
          jade: '#66bfab', // 玉绿冷化
          blood: '#cf7061', // 血色保留
        },
        // 夜空色阶覆盖默认 stone（数百处 stone-* 类名自动变冷阶，亮度关系对齐原版）
        stone: {
          50: '#f4f8fc',
          100: '#e8eef7',
          200: '#e0e6dd',
          300: '#bdd0c8',
          400: '#a0b3ad',
          500: '#829995',
          600: '#385354',
          700: '#233c3e',
          800: '#14292c',
          900: '#0d1d21',
          950: '#081519',
        },
      },
      animation: {
        shake: 'shake 0.5s cubic-bezier(.36,.07,.19,.97) both',
        'float-up': 'floatUp 1s ease-out forwards',
        slash: 'slash 0.3s ease-out forwards',
        'fade-in': 'fadeIn 0.3s ease-out forwards',
        'glow-pulse': 'glowPulse 3s ease-in-out infinite',
      },
      keyframes: {
        shake: {
          '10%, 90%': { transform: 'translate3d(-1px, 0, 0)' },
          '20%, 80%': { transform: 'translate3d(2px, 0, 0)' },
          '30%, 50%, 70%': { transform: 'translate3d(-4px, 0, 0)' },
          '40%, 60%': { transform: 'translate3d(4px, 0, 0)' },
        },
        floatUp: {
          '0%': {
            opacity: '1',
            transform: 'translate(-50%, -50%) scale(0.5)',
          },
          '20%': {
            opacity: '1',
            transform: 'translate(-50%, -150%) scale(1.2)',
          },
          '100%': {
            opacity: '0',
            transform: 'translate(-50%, -300%) scale(1)',
          },
        },
        slash: {
          '0%': {
            opacity: '0',
            transform: 'translate(-50%, -50%) rotate(45deg) scaleX(0)',
          },
          '50%': {
            opacity: '1',
            transform: 'translate(-50%, -50%) rotate(45deg) scaleX(1)',
          },
          '100%': {
            opacity: '0',
            transform: 'translate(-50%, -50%) rotate(45deg) scaleX(1.2)',
          },
        },
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        glowPulse: {
          '0%, 100%': {
            opacity: '1',
            filter: 'drop-shadow(0 0 30px rgba(109, 203, 244, 0.5))',
          },
          '50%': {
            opacity: '0.9',
            filter: 'drop-shadow(0 0 50px rgba(109, 203, 244, 0.8))',
          },
        },
      },
    },
  },
  plugins: [],
};
