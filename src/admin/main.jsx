import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@fontsource/anton/400.css';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';

import '../styles/tokens.css';
import './admin.css';
import AdminApp from './AdminApp';

document.documentElement.classList.add('is-admin');

createRoot(document.getElementById('admin-root')).render(
  <StrictMode>
    <AdminApp />
  </StrictMode>,
);
