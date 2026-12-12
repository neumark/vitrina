// immediately.run boots the repository entry for the self-running admin bundle ([VIT-45](../../tickets/VIT-45.md)).
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

const root = document.createElement('div');
document.body.appendChild(root);
createRoot(root).render(<App />);
