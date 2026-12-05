// 内景的入口。
import ReactDOM from 'react-dom/client';
import { inject } from '@vercel/analytics';
import './neijing.css';
import App from './App';
import { labFromUrl, useNeijing } from './store';

// 与主站其他入口同款：Vercel 访问统计（本地或非 Vercel 环境自动空转）
inject();

useNeijing.getState().setLab(labFromUrl());

const root = document.getElementById('root');
if (!root) throw new Error('找不到 #root');

ReactDOM.createRoot(root).render(<App />);
