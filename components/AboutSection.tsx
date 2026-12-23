import React from 'react';

const AboutSection: React.FC<{ onClose: () => void; isDarkMode?: boolean }> = ({ onClose, isDarkMode = false }) => {
  return (
    <div
      className={`fixed inset-0 z-[2000] overflow-y-auto p-8 sm:p-12 transition-colors ${
        isDarkMode ? 'bg-dark-bg text-bg-paper' : 'bg-bg-paper text-text-ink'
      }`}
    >
      <button onClick={onClose} aria-label="Close about section" className="fixed top-6 right-6 p-3 bg-dark-bg text-white rounded-full border border-white/15">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M18 6L6 18M6 6l12 12" />
        </svg>
      </button>
      <div className="max-w-3xl mx-auto pt-20">
        <h2 className="font-serif text-5xl mb-8">About Etymos</h2>
        <p className={`text-xl mb-6 ${isDarkMode ? 'text-white/75' : 'text-text-light'}`}>
          Etymos is a botanical tribute to the evolution of human thought. We believe that words are living organisms—seeds that germinate in antiquity, branching out into a forest of meaning.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-10 mt-12">
          <div>
            <h3 className="font-bold text-lg mb-3">Linguistic Rootwork</h3>
            <p className={isDarkMode ? 'text-white/70' : 'text-text-light'}>
              Trace the specific derivations of concepts from ancestral roots such as Proto-Indo-European to the modern English vernacular.
            </p>
          </div>
          <div>
            <h3 className="font-bold text-lg mb-3">Data Visualized</h3>
            <p className={isDarkMode ? 'text-white/70' : 'text-text-light'}>
              Explore 9 distinct visualization formats—Manuscript, Timeline, Fishbone, Flow, Astrolabe, Growth Rings, Root System, Constellation, and River Delta—and export each view as PNG, JPEG, PDF, or SVG.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AboutSection;