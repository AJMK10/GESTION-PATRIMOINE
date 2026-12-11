import './styles.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { Site } from './site.js';

createRoot(document.getElementById('racine')!).render(
  <StrictMode>
    <Site />
  </StrictMode>,
);
