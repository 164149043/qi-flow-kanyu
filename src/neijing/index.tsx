// 内景的入口。
import ReactDOM from 'react-dom/client';
import { inject } from '@vercel/analytics';
import './neijing.css';
import App from './App';
import { labFromUrl, useNeijing } from './store';

// 本地预览没有 Vercel 的统计端点。
if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) inject();

useNeijing.getState().setLab(labFromUrl());

const root = document.getElementById('root');
if (!root) throw new Error('找不到 #root');

ReactDOM.createRoot(root).render(<App />);
