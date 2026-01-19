import React, { useState, useEffect } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useSimulation } from '../context/SimulationContext';
import { Play, Pause, RotateCcw, Download, Video, StopCircle } from 'lucide-react';

export const Step4Page: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [activeTab, setActiveTab] = useState<'dashboard' | 'scenario' | 'sizing'>('dashboard');

  const {
    simulationState,
    optimizerConfig,
    setOptimizerConfig,
    setSimulationState,
    toggleSimulation,
    resetSimulation,
    handleExportScenario,
    isRecording,
    startRecording,
    stopRecording
  } = useSimulation();

  // Update active tab based on route
  useEffect(() => {
    if (location.pathname.includes('dashboard')) {
      setActiveTab('dashboard');
    } else if (location.pathname.includes('scenario')) {
      setActiveTab('scenario');
    } else if (location.pathname.includes('sizing')) {
      setActiveTab('sizing');
    }
  }, [location]);

  const handleTabChange = (tab: 'dashboard' | 'scenario' | 'sizing') => {
    setActiveTab(tab);
    navigate(`/app/step4/${tab}`);
  };

  return (
    <div className="min-h-screen bg-white flex flex-col">
      {/* Tab Navigation */}
      <div className="bg-white border-b border-gray-200 px-6">
        <div className="flex gap-1">
          <button
            onClick={() => handleTabChange('dashboard')}
            className={`px-6 py-3 font-medium border-b-2 transition-colors ${
              activeTab === 'dashboard'
                ? 'border-natpower-600 text-natpower-600'
                : 'border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300'
            }`}
          >
            Monitor
          </button>
          <button
            onClick={() => handleTabChange('scenario')}
            className={`px-6 py-3 font-medium border-b-2 transition-colors ${
              activeTab === 'scenario'
                ? 'border-natpower-600 text-natpower-600'
                : 'border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300'
            }`}
          >
            Scenario
          </button>
          <button
            onClick={() => handleTabChange('sizing')}
            className={`px-6 py-3 font-medium border-b-2 transition-colors ${
              activeTab === 'sizing'
                ? 'border-natpower-600 text-natpower-600'
                : 'border-transparent text-gray-600 hover:text-gray-900 hover:border-gray-300'
            }`}
          >
            Sizing
          </button>
        </div>
      </div>

      {/* Control Bar */}
      <div className="bg-gray-50 border-b border-gray-200 px-6 py-4">
        <div className="flex items-center gap-4 flex-wrap">
          {/* Start/Pause/Resume Button */}
          <button
            onClick={toggleSimulation}
            className={`flex items-center gap-2 px-4 py-2 rounded-md font-medium transition-colors ${
              !simulationState.hasStarted
                ? 'bg-green-600 hover:bg-green-700 text-white'
                : simulationState.isRunning
                ? 'bg-amber-500 hover:bg-amber-600 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {!simulationState.hasStarted ? (
              <>
                <Play className="w-4 h-4" />
                START
              </>
            ) : simulationState.isRunning ? (
              <>
                <Pause className="w-4 h-4" />
                PAUSE
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                RESUME
              </>
            )}
          </button>

          {/* Save Scenario Button */}
          <button
            onClick={handleExportScenario}
            className="flex items-center gap-2 px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-700 rounded-md font-medium transition-colors"
          >
            <Download className="w-4 h-4" />
            Save Scenario
          </button>

          {/* Record Button */}
          {!isRecording ? (
            <button
              onClick={startRecording}
              className="flex items-center gap-2 px-4 py-2 bg-red-100 hover:bg-red-200 text-red-700 rounded-md font-medium transition-colors"
            >
              <Video className="w-4 h-4" />
              Record
            </button>
          ) : (
            <button
              onClick={stopRecording}
              className="flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-md font-medium transition-colors animate-pulse"
            >
              <StopCircle className="w-4 h-4" />
              Stop Recording
            </button>
          )}

          {/* Reset Button */}
          <button
            onClick={resetSimulation}
            className="flex items-center gap-2 px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-700 rounded-md font-medium transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>

          {/* Speed Control */}
          <div className="flex items-center gap-2 ml-auto">
            <label htmlFor="speed" className="text-sm font-medium text-gray-700">
              Speed:
            </label>
            <select
              id="speed"
              value={simulationState.speedMs}
              onChange={(e) =>
                setSimulationState((prev) => ({
                  ...prev,
                  speedMs: Number(e.target.value),
                }))
              }
              className="px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-natpower-600"
            >
              <option value={2000}>0.5x</option>
              <option value={1000}>1x</option>
              <option value={500}>2x</option>
              <option value={250}>4x</option>
              <option value={100}>10x</option>
            </select>
          </div>

          {/* Strategy Selector */}
          <div className="flex items-center gap-2">
            <label htmlFor="strategy" className="text-sm font-medium text-gray-700">
              Strategy:
            </label>
            <select
              id="strategy"
              value={optimizerConfig.objective}
              onChange={(e) =>
                setOptimizerConfig((prev) => ({
                  ...prev,
                  objective: e.target.value as any,
                }))
              }
              disabled={simulationState.hasStarted}
              className="px-3 py-2 border border-gray-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-natpower-600 disabled:bg-gray-100 disabled:cursor-not-allowed"
            >
              <option value="balanced">Balanced</option>
              <option value="cost">Min Cost</option>
              <option value="green">Max Green</option>
            </select>
          </div>
        </div>
      </div>

      {/* Content Area */}
      <div className="flex-1 overflow-auto">
        <Outlet />
      </div>
    </div>
  );
};
