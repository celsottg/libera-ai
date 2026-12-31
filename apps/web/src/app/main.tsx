import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createApp } from './App';

const root = document.getElementById('root');
if (!root) throw new Error('Elemento raiz da aplicação ausente.');

createRoot(root).render(<StrictMode>{createApp().element}</StrictMode>);
