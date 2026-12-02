import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './App'
import { ToastProvider } from './components/ui'
import RenderView from './canva/RenderView'

// A janela escondida da exportação abre a mesma interface em `#render`: só a página, sem o app.
createRoot(document.getElementById('root')).render(
  location.hash === '#render' ? (
    <RenderView />
  ) : (
    <ToastProvider>
      <App />
    </ToastProvider>
  ),
)
