import React, { useState, useEffect } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { Steps } from 'primereact/steps';
import { MenuItem } from 'primereact/menuitem';
import { Header } from '../components/Header';

export const MainLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [activeIndex, setActiveIndex] = useState(3); // Default to step 4 (index 3)

  // Update active step based on current route
  useEffect(() => {
    if (location.pathname.includes('/step1')) {
      setActiveIndex(0);
    } else if (location.pathname.includes('/step2')) {
      setActiveIndex(1);
    } else if (location.pathname.includes('/step3')) {
      setActiveIndex(2);
    } else if (location.pathname.includes('/step4')) {
      setActiveIndex(3);
    }
  }, [location]);

  const items: MenuItem[] = [
    {
      label: 'Step 1',
      command: () => navigate('/app/step1')
    },
    {
      label: 'Step 2',
      command: () => navigate('/app/step2')
    },
    {
      label: 'Step 3',
      command: () => navigate('/app/step3')
    },
    {
      label: 'Step 4',
      command: () => navigate('/app/step4/dashboard')
    }
  ];

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Header />

      <div className="bg-white border-b border-gray-200 px-6 py-4">
        <Steps
          model={items}
          activeIndex={activeIndex}
          readOnly={false}
          className="mb-0"
        />
      </div>

      <main className="flex-1">
        <Outlet />
      </main>
    </div>
  );
};
