import React from 'react';
import './theme.js';
import { createRoot } from 'react-dom/client';
import ClassApp from './ClassApp.jsx';
import { PageScrollBar } from './Scroller.jsx';
import '@fontsource-variable/plus-jakarta-sans';
import './styles.css';

createRoot(document.getElementById('root')).render(<><ClassApp /><PageScrollBar /></>);
