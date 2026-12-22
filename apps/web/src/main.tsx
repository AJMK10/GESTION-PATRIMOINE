import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { Application } from './application.js';
import { FlashProvider } from './flash.js';
import { MiseAJour } from './mise-a-jour.js';
import './styles.css';

createRoot(document.getElementById('racine')!).render(
  <StrictMode>
    <FlashProvider>
      <Application />
      <MiseAJour />
    </FlashProvider>
  </StrictMode>,
);
