import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { Application } from './application.js';
import { FlashProvider } from './flash.js';
import './styles.css';

createRoot(document.getElementById('racine')!).render(
  <StrictMode>
    <FlashProvider>
      <Application />
    </FlashProvider>
  </StrictMode>,
);
