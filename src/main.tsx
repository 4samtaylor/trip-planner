import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './v4.css'
import './v5.css'
import './v6.css'
import { registerSW } from './lib/push'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

/* The service worker makes the site installable and shows notifications. It does nothing else. */
void registerSW()
