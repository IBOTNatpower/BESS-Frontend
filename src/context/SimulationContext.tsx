import React, { createContext, useContext, useState, useRef, useEffect, useMemo, ReactNode } from 'react';
import { Vessel, EnergyConfig, KPI, SimulationStepRecord, OptimizerConfig } from '../types';
import { simulation } from '../services/api';

const INITIAL_VESSELS: Vessel[] = [
  { id: 1, name: "FERRY DAWN", type: "Ferry", arrivalSlot: 0, departureSlot: 8, energyRequired: 800, maxChargeRate: 400, priority: 4, status: "docked", energyDelivered: 0, chargingRate: 0, color: "#3b82f6", rowPosition: 0, coldIroningMode: 'coldIroningOnly', powerSupplyConnection: 400 },
  { id: 2, name: "CARGO EXPRESS", type: "Container", arrivalSlot: 4, departureSlot: 16, energyRequired: 2000, maxChargeRate: 800, priority: 3, status: "scheduled", energyDelivered: 0, chargingRate: 0, color: "#10b981", rowPosition: 1, coldIroningMode: 'both', powerSupplyConnection: 400, propulsionEnergy: 1000 },
  { id: 3, name: "TANKER BRAVO", type: "Tanker", arrivalSlot: 8, departureSlot: 24, energyRequired: 3000, maxChargeRate: 1000, priority: 2, status: "scheduled", energyDelivered: 0, chargingRate: 0, color: "#f59e0b", rowPosition: 2, coldIroningMode: 'coldIroningOnly', powerSupplyConnection: 600 },
  { id: 4, name: "CRUISE LINER", type: "Cruise", arrivalSlot: 10, departureSlot: 20, energyRequired: 4000, maxChargeRate: 1500, priority: 5, status: "scheduled", energyDelivered: 0, chargingRate: 0, color: "#ef4444", rowPosition: 3, coldIroningMode: 'coldIroningOnly', powerSupplyConnection: 800 },
  { id: 5, name: "MEGA CARRIER", type: "Container", arrivalSlot: 28, departureSlot: 44, energyRequired: 6000, maxChargeRate: 2000, priority: 3, status: "scheduled", energyDelivered: 0, chargingRate: 0, color: "#8b5cf6", rowPosition: 4, coldIroningMode: 'both', powerSupplyConnection: 1000, propulsionEnergy: 3000 },
  { id: 6, name: "RORO QUICK", type: "RoRo", arrivalSlot: 40, departureSlot: 56, energyRequired: 2500, maxChargeRate: 800, priority: 4, status: "scheduled", energyDelivered: 0, chargingRate: 0, color: "#06b6d4", rowPosition: 5, coldIroningMode: 'coldIroningOnly', powerSupplyConnection: 500 }
];

const INITIAL_PRICE_PROFILE = Array.from({ length: 96 }, (_, i) => {
  const hour = i / 4;
  if (hour < 6) return 80;
  if (hour >= 17 && hour < 21) return 350;
  return 150;
});

const INITIAL_CONFIG: EnergyConfig = {
  grid: { capacity: 5, costPerMWh: 150, priceProfile: INITIAL_PRICE_PROFILE },
  solar: { capacity: 0.5, efficiency: 1.0, lcoe: 40 },
  wind: { capacity: 0.3, efficiency: 1.0, profileSeed: 1, lcoe: 50 },
  bess: {
    capacity: 3000,
    maxPower: 1500,
    initialSoc: 1500,
    minSoc: 10,
    efficiency: 0.90,
    cycleLife: 5000,
    replacementCost: 400,
    rampRatePercent: 10
  }
};

const createEmptyKpi = (): KPI => ({
  totalCost: 0,
  avgRenewablePercentage: 0,
  peakGridDemandKw: 0,
  totalGridEnergyKWh: 0,
  totalRenewableEnergyKWh: 0,
  totalDemandKWh: 0,
  unmetDemandKWh: 0,
  bessThroughputKWh: 0,
  bessCyclesEstimated: 0,
  totalRenewableCurtailedKWh: 0,
  bessUtilisationPercent: 0,
  bessDischargeForPeakShavingKWh: 0,
  bessDischargeForArbitrageKWh: 0,
  peakGapMaxKw: 0,
  peakGapDurationHours: 0,
  maxGapAboveGridLimitKw: 0,
  worstPeakWindowKWh: 0,
  slotsWithShortage: 0,
  shortageByGridCappedMw: 0,
  shortageBySOCEmpty: 0,
  shortageByStrategyNoCharge: 0
});

interface SimulationContextType {
  // State
  vessels: Vessel[];
  setVessels: React.Dispatch<React.SetStateAction<Vessel[]>>;
  energyConfig: EnergyConfig;
  setEnergyConfig: React.Dispatch<React.SetStateAction<EnergyConfig>>;
  optimizerConfig: OptimizerConfig;
  setOptimizerConfig: React.Dispatch<React.SetStateAction<OptimizerConfig>>;
  simulationState: { currentSlot: number; isRunning: boolean; speedMs: number; hasStarted: boolean };
  setSimulationState: React.Dispatch<React.SetStateAction<{ currentSlot: number; isRunning: boolean; speedMs: number; hasStarted: boolean }>>;
  history: SimulationStepRecord[];
  setHistory: React.Dispatch<React.SetStateAction<SimulationStepRecord[]>>;
  kpis: KPI;
  setKpis: React.Dispatch<React.SetStateAction<KPI>>;
  serverResultId: number | null;
  setServerResultId: React.Dispatch<React.SetStateAction<number | null>>;
  serverHistory: SimulationStepRecord[];
  setServerHistory: React.Dispatch<React.SetStateAction<SimulationStepRecord[]>>;
  serverKpis: KPI | null;
  setServerKpis: React.Dispatch<React.SetStateAction<KPI | null>>;
  isRecording: boolean;
  setIsRecording: React.Dispatch<React.SetStateAction<boolean>>;
  mediaRecorderRef: React.MutableRefObject<MediaRecorder | null>;
  recordedChunksRef: React.MutableRefObject<Blob[]>;

  // Computed
  lastScheduledSlot: number;
  latestRecord: SimulationStepRecord | null;
  latestMismatch: boolean;
  latestColdThrottled: number;
  latestColdEnforceFailed: boolean;

  // Functions
  handleStartServerSimulation: () => Promise<void>;
  toggleSimulation: () => void;
  resetSimulation: () => void;
  handleExportScenario: () => void;
  startRecording: () => Promise<void>;
  stopRecording: () => void;
}

const SimulationContext = createContext<SimulationContextType | undefined>(undefined);

export const SimulationProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [vessels, setVessels] = useState<Vessel[]>(INITIAL_VESSELS);
  const [energyConfig, setEnergyConfig] = useState<EnergyConfig>(INITIAL_CONFIG);
  const [optimizerConfig, setOptimizerConfig] = useState<OptimizerConfig>({
    enabled: true,
    objective: 'balanced',
    algorithm: 'heuristic',
    gridPeakLimit: 0,
    enforceColdMin: false,
    lookaheadHours: 4,
    preChargeEnabled: true,
    arbitrageAggression: 0.5
  });
  const [simulationState, setSimulationState] = useState({ currentSlot: 0, isRunning: false, speedMs: 500, hasStarted: false });
  const [history, setHistory] = useState<SimulationStepRecord[]>([]);
  const [kpis, setKpis] = useState<KPI>(createEmptyKpi());
  const [serverResultId, setServerResultId] = useState<number | null>(null);
  const [serverHistory, setServerHistory] = useState<SimulationStepRecord[]>([]);
  const [serverKpis, setServerKpis] = useState<KPI | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const lastScheduledSlot = useMemo(() => Math.max(0, ...vessels.map(v => v.departureSlot)), [vessels]);
  const latestRecord = history.length > 0 ? history[history.length - 1] : null;
  const latestMismatch = !!(latestRecord && latestRecord.totalRequested !== undefined && latestRecord.totalAllocated !== undefined && Math.abs((latestRecord.totalRequested || 0) - (latestRecord.totalAllocated || 0)) > 1e-3);
  const latestColdThrottled = latestRecord?.coldThrottledCount ?? 0;
  const latestColdEnforceFailed = latestRecord?.enforceColdMinFailed ?? false;

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  // Simulation loop
  useEffect(() => {
    let interval: any;
    if (simulationState.isRunning) {
      interval = setInterval(() => {
        setSimulationState(prev => {
          if (lastScheduledSlot > 0 && prev.currentSlot > lastScheduledSlot + 8) {
            if (isRecording) stopRecording();
            return { ...prev, isRunning: false };
          }

          if (serverHistory.length > 0) {
            const nextSlot = prev.currentSlot + 1;
            if (nextSlot < serverHistory.length) {
              return { ...prev, currentSlot: nextSlot };
            } else {
              return { ...prev, isRunning: false };
            }
          }

          return prev;
        });
      }, simulationState.speedMs);
    }
    return () => clearInterval(interval);
  }, [simulationState.isRunning, simulationState.currentSlot, simulationState.speedMs, serverHistory, lastScheduledSlot, isRecording]);

  const handleStartServerSimulation = async () => {
    try {
      const jobId = await simulation.startJob({
        vessels,
        energy_config: energyConfig,
        optimizer_config: optimizerConfig,
        total_slots: 96,
        timeseries: []
      });

      let jobStatus = 'pending';
      let attempts = 0;
      while (jobStatus !== 'completed' && jobStatus !== 'failed' && attempts < 20) {
        await new Promise(resolve => setTimeout(resolve, 1000));
        const status = await simulation.getJobStatus(jobId);
        jobStatus = status.status;

        if (jobStatus === 'completed' && status.result) {
          setServerHistory(status.result.records);
          setServerKpis(status.result.kpis);
          setServerResultId(status.result.db_id ?? null);
          setSimulationState({ currentSlot: 0, isRunning: true, speedMs: 500, hasStarted: true });
          setHistory([]);
          setKpis(createEmptyKpi());
          return;
        }
        attempts++;
      }

      if (jobStatus !== 'completed') {
        alert("Simulation timed out or failed.");
      }
    } catch (err) {
      console.error("Simulation failed:", err);
      alert("Failed to start simulation. Check backend connection.");
    }
  };

  const toggleSimulation = () => {
    if (!simulationState.hasStarted) {
      handleStartServerSimulation();
    } else {
      setSimulationState(prev => ({ ...prev, isRunning: !prev.isRunning, hasStarted: prev.hasStarted || !prev.isRunning }));
    }
  };

  const resetSimulation = () => {
    setSimulationState({ currentSlot: 0, isRunning: false, speedMs: 500, hasStarted: false });
    setHistory([]);
    setServerHistory([]);
    setKpis(createEmptyKpi());
    setVessels(v => v.map(ves => ({ ...ves, status: 'scheduled', energyDelivered: 0, chargingRate: 0, urgencyIndex: 0, isCritical: false, throttlingReason: undefined })));
  };

  const handleExportScenario = () => {
    const scenario = { vessels, energyConfig };
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(scenario, null, 2));
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href", dataStr);
    downloadAnchorNode.setAttribute("download", `port_scenario_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(downloadAnchorNode);
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
  };

  const startRecording = async () => {
    if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost') {
      alert("⚠️ Screen recording requires HTTPS or Localhost.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: "browser" } as any,
        audio: false,
      });
      recordedChunksRef.current = [];
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9' });
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.style.display = 'none';
        a.href = url;
        a.download = `port-optima-${new Date().toISOString().slice(0, 10)}.webm`;
        document.body.appendChild(a);
        a.click();
        URL.revokeObjectURL(url);
        stream.getTracks().forEach(t => t.stop());
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
    } catch (err) {
      console.error("Recording failed:", err);
      alert("⚠️ Could not start recording. Try allowing permissions.");
    }
  };

  const value: SimulationContextType = {
    vessels,
    setVessels,
    energyConfig,
    setEnergyConfig,
    optimizerConfig,
    setOptimizerConfig,
    simulationState,
    setSimulationState,
    history,
    setHistory,
    kpis,
    setKpis,
    serverResultId,
    setServerResultId,
    serverHistory,
    setServerHistory,
    serverKpis,
    setServerKpis,
    isRecording,
    setIsRecording,
    mediaRecorderRef,
    recordedChunksRef,
    lastScheduledSlot,
    latestRecord,
    latestMismatch,
    latestColdThrottled,
    latestColdEnforceFailed,
    handleStartServerSimulation,
    toggleSimulation,
    resetSimulation,
    handleExportScenario,
    startRecording,
    stopRecording
  };

  return <SimulationContext.Provider value={value}>{children}</SimulationContext.Provider>;
};

export const useSimulation = (): SimulationContextType => {
  const context = useContext(SimulationContext);
  if (context === undefined) {
    throw new Error('useSimulation must be used within a SimulationProvider');
  }
  return context;
};
