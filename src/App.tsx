import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { SimulationProvider } from './context/SimulationContext';
import { AuthGuard } from './components/AuthGuard';
import { LoginPage } from './pages/LoginPage';
import { MainLayout } from './layouts/MainLayout';
import { Step1Page } from './pages/Step1Page';
import { Step2Page } from './pages/Step2Page';
import { Step3Page } from './pages/Step3Page';
import { Step4Page } from './pages/Step4Page';
import Dashboard from './components/Dashboard';
import ScenarioEditor from './components/ScenarioEditor';
import RoiCalculator from './components/RoiCalculator';

const App: React.FC = () => {
  return (
    <SimulationProvider>
      <Routes>
        {/* Public Route: Login */}
        <Route path="/auth" element={<LoginPage />} />

        {/* Protected Routes: Wrap with AuthGuard */}
        <Route
          path="/app/*"
          element={
            <AuthGuard>
              <Routes>
                <Route element={<MainLayout />}>
                  <Route path="step1" element={<Step1Page />} />
                  <Route path="step2" element={<Step2Page />} />
                  <Route path="step3" element={<Step3Page />} />

                  {/* Step 4 with nested tabs */}
                  <Route path="step4/*" element={<Step4Page />}>
                    <Route path="dashboard" element={<Dashboard />} />
                    <Route path="scenario" element={<ScenarioEditor />} />
                    <Route path="sizing" element={<RoiCalculator />} />
                    {/* Default to dashboard within step 4 */}
                    <Route index element={<Navigate to="dashboard" replace />} />
                  </Route>

                  {/* Default to step 4 */}
                  <Route index element={<Navigate to="step4/dashboard" replace />} />
                </Route>
              </Routes>
            </AuthGuard>
          }
        />

        {/* Root redirect to app */}
        <Route path="/" element={<Navigate to="/app" replace />} />

        {/* Catch-all redirect */}
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Routes>
    </SimulationProvider>
  );
};

export default App;
