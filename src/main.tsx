import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './common/common.css';
import './styles.css';

// Disable the default WebView context menu everywhere except text fields.
window.addEventListener('contextmenu', (e) => {
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag !== 'INPUT' && tag !== 'TEXTAREA') e.preventDefault();
});

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
