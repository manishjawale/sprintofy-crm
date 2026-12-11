import React from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider, ToastProvider, ListsProvider } from './core.jsx';
import App from './App.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ToastProvider>
      <AuthProvider>
        <ListsProvider>
          <App />
        </ListsProvider>
      </AuthProvider>
    </ToastProvider>
  </React.StrictMode>,
);
