import React from 'react';
import ReactDOM from 'react-dom/client';
import { inject } from '@vercel/analytics';
import './index.css';
import './journal.css';
import App from './App';

// 与主站三入口同款：Vercel 访问统计（本地/非 Vercel 环境自动空转）
if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) inject();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Could not find root element to mount to');
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
