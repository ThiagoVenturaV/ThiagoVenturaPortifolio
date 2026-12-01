import { useState, useEffect, useCallback, Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import Navbar from './components/Navbar';
import Hero from './components/Hero';
import About from './components/About';
import Skills from './components/Skills';
import Projects from './components/Projects';
import Contact from './components/Contact';
import KatanaModel from './components/KatanaModel';
import CustomCursor from './components/CustomCursor';
import LoadingScreen from './components/LoadingScreen';
import { useLenis } from './hooks/useLenis';
import LibrasWidget from './libras-widget';

function SceneReady({ onReady }: { onReady: () => void }) {
  useEffect(onReady, [onReady]);
  return null;
}

function App() {
  const [loading, setLoading] = useState(true);
  const [sceneReady, setSceneReady] = useState(false);
  const markSceneReady = useCallback(() => setSceneReady(true), []);
  const dismissLoader = useCallback(() => setLoading(false), []);
  useLenis();

  useEffect(() => {
    // Inicializa o widget do VLibras
    const widget = new LibrasWidget();

    return () => {
      widget.destroy();
    };
  }, []);

  useEffect(() => {
    if (loading) return;

    // Force a viewport recalculation right after the loading overlay ends.
    const rafId = requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
    });
    const timeoutId = window.setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 200);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
    };
  }, [loading]);

  return (
    <>
      {loading && <LoadingScreen ready={sceneReady} onComplete={dismissLoader} />}

      <CustomCursor />
      <Navbar />

      {/* Three.js Canvas - fixed, rendered ABOVE the hero background but below hero text */}
      <Canvas
        className="three-canvas"
        frameloop="always"
        shadows
        fallback={<SceneReady onReady={markSceneReady} />}
        camera={{ position: [0, 0, 5], fov: 45 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100vw',
          height: '100vh',
          zIndex: 8,
          pointerEvents: 'none',
        }}
      >
        <Suspense fallback={null}>
          <KatanaModel />
          <SceneReady onReady={markSceneReady} />
        </Suspense>
      </Canvas>

      {/* Main Content */}
      <main style={{ position: 'relative' }}>
        <Hero loading={loading} />
        <About />
        <Skills />
        <Projects />
        <Contact />

        <footer className="footer">
          <div className="footer-content">
            <a
              href="#hero"
              className="footer-logo"
              aria-label="Voltar para o topo"
            >
              <img
                src="/logozoroquadradaSemFundo.png"
                alt="Logo Thiago Ventura"
                className="footer-logo-img"
              />
            </a>
            <p>
              Desenvolvido por Thiago Ventura <br />© {new Date().getFullYear()}{' '}
               Todos os direitos reservados.
            </p>
            <p className="footer-back-to-top">
              <a href="#hero">Voltar ao topo ↑</a>
            </p>
          </div>
        </footer>
      </main>
    </>
  );
}

export default App;
