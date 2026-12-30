import { createRoot } from 'react-dom/client';
import '@fontsource/kalam/400.css';
import '@fontsource/kalam/700.css';
import '@fontsource/source-serif-4/400.css';
import '@fontsource/source-serif-4/600.css';
import './styles.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(<App />);
