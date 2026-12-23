import React from 'react';

const GardenSection: React.FC<{ onClose: () => void; onSelect: (w: string) => void; isDarkMode?: boolean }> = ({
  onClose,
  onSelect,
  isDarkMode = false,
}) => {
  const seeds = ['Cosmos', 'Language', 'Machine', 'Spirit', 'Forest', 'Alchemy', 'Infinity', 'Light', 'Shadow', 'Truth'];

  return (
    <div
      className={`fixed inset-0 z-[2000] overflow-y-auto p-8 sm:p-12 transition-colors ${
        isDarkMode ? 'bg-dark-bg text-bg-paper' : 'bg-bg-paper text-text-ink'
      }`}
    >
      <button onClick={onClose} aria-label="Close garden section" className="fixed top-6 right-6 p-3 bg-dark-bg text-white rounded-full border border-white/15">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M18 6L6 18M6 6l12 12" />
        </svg>
      </button>
      <div className="max-w-5xl mx-auto pt-20">
        <h2 className="font-serif text-5xl mb-4">The Linguistic Garden</h2>
        <p className={`text-xl mb-12 italic ${isDarkMode ? 'text-white/65' : 'text-text-light'}`}>
          Select a seed to watch it grow.
        </p>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-6">
          {seeds.map((seed) => (
            <button
              key={seed}
              onClick={() => {
                onClose();
                onSelect(seed);
              }}
              className={`group p-8 border rounded-2xl hover:shadow-deep transition-all text-center ${
                isDarkMode
                  ? 'bg-white/5 border-white/10 hover:border-accent-terra'
                  : 'bg-white border-accent-clay/20 hover:border-accent-green'
              }`}
            >
              <div
                className={`w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center group-hover:scale-110 transition-transform ${
                  isDarkMode ? 'bg-white/10' : 'bg-accent-clay/10'
                }`}
              >
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className={isDarkMode ? 'text-accent-terra' : 'text-accent-green'}
                >
                  <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                </svg>
              </div>
              <span className="font-serif text-xl">{seed}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default GardenSection;