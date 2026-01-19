import React from 'react';
import { Construction } from 'lucide-react';

export const Step3Page: React.FC = () => {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-8">
      <div className="text-center max-w-md">
        <div className="inline-flex items-center justify-center w-16 h-16 bg-natpower-600 rounded-full mb-4">
          <Construction className="w-8 h-8 text-white" />
        </div>
        <h1 className="text-2xl font-semibold text-gray-900 mb-2">Step 3</h1>
        <p className="text-gray-600">
          This step is currently under development. Please proceed to Step 4 to access the simulation dashboard.
        </p>
      </div>
    </div>
  );
};
