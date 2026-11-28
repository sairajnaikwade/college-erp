import React from 'react';
import { AuthProvider } from './context/AuthContext';
import { AppRouter } from './routes/AppRouter';
import { DemoModeBanner } from './components';

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <DemoModeBanner />
      <AppRouter />
    </AuthProvider>
  );
};

export default App;
