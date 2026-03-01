import { useState, useEffect } from 'react';
import Auth from './components/Auth';
import Chat from './components/Chat';
import './App.css';

// Available themes: yellow (default), colorful, blue, green
const THEMES = ['yellow', 'colorful', 'blue', 'green'];

function App() {
  const [user, setUser] = useState(() => {
    try {
      const stored = localStorage.getItem('chatapp_user');
      return stored ? JSON.parse(stored) : null;
    } catch {
      const stored = localStorage.getItem('chatapp_user');
      return stored ? { username: stored, firstName: '', lastName: '' } : null;
    }
  });

  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('chatapp_theme');
    return THEMES.includes(saved) ? saved : 'yellow';
  });

  useEffect(() => {
    // Remove all theme classes, then set the current one
    THEMES.forEach((t) => document.body.classList.remove(t));
    if (theme !== 'yellow') document.body.classList.add(theme);
    localStorage.setItem('chatapp_theme', theme);
  }, [theme]);

  const handleLogin = (userObj) => {
    localStorage.setItem('chatapp_user', JSON.stringify(userObj));
    setUser(userObj);
  };

  const handleLogout = () => {
    localStorage.removeItem('chatapp_user');
    setUser(null);
  };

  if (user) {
    return (
      <Chat
        username={user.username}
        firstName={user.firstName || ''}
        lastName={user.lastName || ''}
        theme={theme}
        onSetTheme={setTheme}
        onLogout={handleLogout}
      />
    );
  }
  return <Auth onLogin={handleLogin} />;
}

export default App;
