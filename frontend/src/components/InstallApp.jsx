import { useEffect, useState } from 'react';
import { Modal } from '../chart/Dialogs.jsx';

const standalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** "Install app" button: installs Sanathya Trading on the phone / computer (hidden once installed). */
export default function InstallApp() {
  const [prompt, setPrompt] = useState(() => window.__installPrompt || null);
  const [installed, setInstalled] = useState(standalone);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    const ready = () => setPrompt(window.__installPrompt);
    const done = () => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener('sanathya:installable', ready);
    window.addEventListener('appinstalled', done);
    return () => {
      window.removeEventListener('sanathya:installable', ready);
      window.removeEventListener('appinstalled', done);
    };
  }, []);

  // iPhone/iPad have no install prompt: show how to add it to the home screen instead
  if (installed || (!prompt && !isIos())) return null;

  const install = async () => {
    if (!prompt) return setHelp(true);
    prompt.prompt();
    const { outcome } = await prompt.userChoice.catch(() => ({}));
    if (outcome === 'accepted') setInstalled(true);
    window.__installPrompt = null;
    setPrompt(null);
  };

  return (
    <>
      <button className="install-btn" onClick={install} title="Install Sanathya Trading as an app">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
        </svg>
        <span>Install app</span>
      </button>
      {help && (
        <Modal title="Install Sanathya Trading" onClose={() => setHelp(false)} width={380}>
          <ol className="install-steps">
            <li>
              Tap the <b>Share</b> button <span className="ios-share">⬆︎</span> at the bottom of Safari.
            </li>
            <li>
              Choose <b>Add to Home Screen</b>.
            </li>
            <li>
              Tap <b>Add</b>. Sanathya Trading appears on your home screen like an app.
            </li>
          </ol>
        </Modal>
      )}
    </>
  );
}
