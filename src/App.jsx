import { useEffect, useState } from 'react';
import { PlayerProvider } from './context/PlayerContext';
import { ProjectsProvider, useProjects } from './context/ProjectsContext';
import { UiProvider, useUi } from './context/UiContext';
import usePrefersReducedMotion from './hooks/usePrefersReducedMotion';
import { destroySmoothScroll, initSmoothScroll } from './lib/smoothScroll';
import { ScrollTrigger } from './lib/gsap';

import Preloader from './components/Preloader';
import CustomCursor from './components/CustomCursor';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import VideoModal from './components/VideoModal';
import Marquee from './components/Marquee';
import RobotCompanion from './components/RobotCompanion';

import Hero from './sections/Hero';
import Showreel from './sections/Showreel';
import Reels from './sections/Reels';
import Motion from './sections/Motion';
import Work from './sections/Work';
import About from './sections/About';
import Services from './sections/Services';
import Testimonials from './sections/Testimonials';
import Contact from './sections/Contact';
import ContactForm from './sections/ContactForm';

function Experience() {
  const reduced = usePrefersReducedMotion();
  const { t } = useUi();
  const { ready: projectsReady } = useProjects();
  const [introComplete, setIntroComplete] = useState(false);
  const [introDone, setIntroDone] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  // The intro curtain lifts only once its timeline has finished AND the live project list is ready,
  // so the sections mount with their final data and every scroll animation measures correctly.
  useEffect(() => {
    if (introComplete && projectsReady) setIntroDone(true);
  }, [introComplete, projectsReady]);

  // If the user switches to reduced motion, never hold the page behind a preloader.
  useEffect(() => {
    if (reduced) {
      setIntroComplete(true);
      setIntroDone(true);
    }
  }, [reduced]);

  // Lenis smooth scrolling starts only after the intro curtain has lifted.
  useEffect(() => {
    if (!introDone || reduced) return undefined;
    initSmoothScroll();
    return () => destroySmoothScroll();
  }, [introDone, reduced]);

  // Recalculate scroll triggers once fonts and media have settled.
  useEffect(() => {
    if (!introDone) return undefined;
    const refresh = () => ScrollTrigger.refresh();
    const raf = window.requestAnimationFrame(refresh);
    if (document.fonts?.ready) document.fonts.ready.then(refresh).catch(() => {});
    window.addEventListener('load', refresh);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('load', refresh);
    };
  }, [introDone]);

  return (
    <>
      {!introDone && !reduced && <Preloader onComplete={() => setIntroComplete(true)} />}

      {projectsReady && (
        <>
          <a href="#main" className="skip-link">
            {t('common.skip')}
          </a>

          <CustomCursor />
          <div className="grain" aria-hidden="true" />

          <Navbar introDone={introDone} />

          <main id="main">
            <Hero ready={introDone} />
            <Marquee />
            <Showreel />
            <Reels />
            <Motion />
            <Work />
            <About />
            <Services />
            <Testimonials />
            <Contact />
            <ContactForm />
          </main>

          <Footer />
          <VideoModal />

          {introDone && <RobotCompanion ready={introDone} />}
        </>
      )}
    </>
  );
}

export default function App() {
  return (
    <UiProvider>
      <ProjectsProvider>
        <PlayerProvider>
          <Experience />
        </PlayerProvider>
      </ProjectsProvider>
    </UiProvider>
  );
}
