import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { AppRouter } from './routes/AppRouter';
import { DemoModeBanner } from './components';
import { StagingUnlockModal } from './components/StagingUnlockModal';
import { registerSpaNavigator } from './services/api';

export const App: React.FC = () => {
  const navigate = useNavigate();

  useEffect(() => {
    return registerSpaNavigator(navigate);
  }, [navigate]);

  return (
    <AuthProvider>
      <DemoModeBanner />
      <StagingUnlockModal />
      <AppRouter />
    </AuthProvider>
  );
};

export default App;
