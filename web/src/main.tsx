import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { MantineProvider, createTheme } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import './ui.css';
import { AppProvider } from './ctx';
import { App } from './App';

const theme = createTheme({ primaryColor: 'indigo', defaultRadius: 'md', fontFamily: 'Inter, system-ui, -apple-system, Segoe UI, sans-serif' });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MantineProvider theme={theme} defaultColorScheme={(() => { try { const t = JSON.parse(localStorage.getItem('lueg_ui') ?? '{}').theme; return t === 'dark' ? 'dark' : t === 'system' ? 'auto' : 'light'; } catch { return 'light'; } })()}>
      <Notifications position="top-right" />
      <BrowserRouter>
        <AppProvider>
          <App />
        </AppProvider>
      </BrowserRouter>
    </MantineProvider>
  </React.StrictMode>,
);
