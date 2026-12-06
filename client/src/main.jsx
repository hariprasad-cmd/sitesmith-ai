import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { Toaster } from 'sonner';
import { AuthProvider } from './context/AuthContext.jsx';
import App from './App.jsx';
import './index.css';

// No <StrictMode>: in development it mounts components twice, which leaves
// Sandpack's loading overlay stuck on top of the preview.
createRoot(document.getElementById('root')).render(
  <BrowserRouter>
      <AuthProvider>
        <App />
        <Toaster theme="light" position="bottom-right" richColors />
      </AuthProvider>
  </BrowserRouter>,
);
