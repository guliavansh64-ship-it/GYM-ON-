import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import AdminApp from './views/AdminApp.jsx'
import './admin.css'
import './coach.css'
import './index.css'
import { guardFocusZoom } from './lib/viewport-zoom.js'
import { applyDisplay } from './lib/display-prefs.js'

guardFocusZoom()
applyDisplay()

createRoot(document.getElementById('root')).render(
  <StrictMode><AdminApp /></StrictMode>
)
