
import React, { useMemo } from 'react';
import { warn as logWarn } from '../utils/logger';
import { KPI, SimulationStepRecord, EnergyConfig, Vessel } from '../types';
import { BASE_URL } from '../services/api/client';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, ComposedChart, Brush } from 'recharts';
import { Battery, Sun, Zap, DollarSign, AlertTriangle, Ship, Info, ArrowDown, ArrowUp, Download } from 'lucide-react';
import { useSimulation } from '../context/SimulationContext';

// CSV Export utility function for Flows using file-saver library
const exportToCSV = (data: any[], filename: string) => {
  console.log('[CSV Export] Called with', data?.length, 'rows, filename:', filename);
  if (!data || data.length === 0) {
    console.warn('[CSV Export] No data to export!');
    alert('No data to export. Please run the simulation first.');
    return;
  }

  // De-duplicate by slot/time to avoid duplicate rows
  const seen = new Set<string>();
  const uniqueData = data.filter(row => {
    const key = row.slot !== undefined ? String(row.slot) : row.time;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // Define columns to export with friendly names
  const columnMapping: { [key: string]: string } = {
    'time': 'DATES',
    'solarUsed': 'PV for CI (kW)',
    'bessDischarge': 'BESS Hourly Discharge Profile - SelfCons (kW)',
    'gridUsed': 'CI WITHDRAWAL from grid only (kW)',
    'totalAllocated': 'TOTAL (kW)',
    'windUsed': 'Wind Used (kW)',
    'bessCharge': 'BESS Charge (kW)',
    'bessSOC': 'BESS SOC (kWh)',
    'solarAvailable': 'Solar Available (kW)',
    'windAvailable': 'Wind Available (kW)',
    'totalRequested': 'Total Requested (kW)',
    'gridPrice': 'Grid Price (GBP/MWh)',
  };

  const headers = Object.values(columnMapping);
  const keys = Object.keys(columnMapping);

  const csvRows = [headers.join(',')];

  uniqueData.forEach(row => {
    const values = keys.map(key => {
      const value = row[key];
      if (value === undefined || value === null) return '';
      if (typeof value === 'number') return value.toFixed(2);
      // Escape commas and quotes in strings
      const strValue = String(value);
      if (strValue.includes(',') || strValue.includes('"')) {
        return `"${strValue.replace(/"/g, '""')}"`;
      }
      return strValue;
    });
    csvRows.push(values.join(','));
  });

  // Create CSV content with Windows line endings and BOM for Excel
  const BOM = '\uFEFF';
  const csvContent = BOM + csvRows.join('\r\n');

  // Create blob with explicit type
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });

  // Use msSaveBlob for Edge/IE (if available) - this respects the filename
  if ((navigator as any).msSaveBlob) {
    (navigator as any).msSaveBlob(blob, filename);
  } else {
    // For other browsers, use the anchor download approach with a delay
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);

    // Dispatch a mouse event to trigger download (more reliable than click())
    const event = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      view: window
    });
    a.dispatchEvent(event);

    // Cleanup after delay
    setTimeout(() => {
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    }, 200);
  }

  console.log('[CSV Export] Download triggered for:', filename, 'with', csvRows.length - 1, 'data rows');
  alert(`CSV exported! Check your Downloads folder for: ${filename}\n\n(If the file has a random name, rename it to: ${filename})`);
};

// Separate CSV Export for Network Withdrawals (Peak/Off-Peak)
const exportNetworkWithdrawalsCSV = (data: any[], filename: string) => {
  console.log('[CSV Export] Network Withdrawals called with', data?.length, 'rows, filename:', filename);
  if (!data || data.length === 0) {
    console.warn('[CSV Export] No data to export for Network Withdrawals!');
    alert('No data to export. Please run the simulation first.');
    return;
  }

  // De-duplicate by slot/time to avoid duplicate rows
  const seen = new Set<string>();
  const uniqueData = data.filter(row => {
    const key = row.slot !== undefined ? String(row.slot) : row.time;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const processedData = uniqueData.map(row => {
    const timeStr = row.time || '';
    let isPeak = false;
    let day = 1;

    // Time format is "D{day} HH:MM" (e.g., "D1 12:30") or "DD/MM/YYYY HH:MM" or "YYYY-MM-DD HH:MM"
    // Parse hour for peak detection (peak: 16:00-19:00)
    const hourMatch = timeStr.match(/(\d{1,2}):(\d{2})/);
    if (hourMatch) {
      const hour = parseInt(hourMatch[1], 10);
      isPeak = hour >= 16 && hour < 19;
    }

    // Extract day number from various formats
    // Format 1: "D{day} HH:MM" (e.g., "D1 12:30", "D15 08:00")
    const dDayMatch = timeStr.match(/^D(\d+)/);
    if (dDayMatch) {
      day = parseInt(dDayMatch[1], 10);
    } else {
      // Format 2: "DD/MM/YYYY" - extract day of month
      const dateMatch = timeStr.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (dateMatch) {
        day = parseInt(dateMatch[1], 10);
      } else {
        // Format 3: "YYYY-MM-DD" - extract day of month
        const isoMatch = timeStr.match(/(\d{4})-(\d{2})-(\d{2})/);
        if (isoMatch) {
          day = parseInt(isoMatch[3], 10);
        }
      }
    }

    const gridUsed = row.gridUsed || 0;

    return {
      day,
      time: timeStr,
      withdrawalFromMWNet: Math.max(0, gridUsed - (row.bessCharge || 0)),
      cmPeak: isPeak ? 'Peak' : 'Off-Peak',
      peakCMCC: isPeak ? gridUsed : 0,
      cmPeakWithdrawal: isPeak ? gridUsed : 0,
      offPeakWithdrawal: !isPeak ? gridUsed : 0,
      withdrawalFromGrid: gridUsed,
      withdrawalFromBESS: row.bessDischarge || 0,
    };
  });

  const columnMapping: { [key: string]: string } = {
    // 'day': 'Day', // Removed as requested
    'time': 'DATES',
    'withdrawalFromMWNet': 'Withdrawal from MW Net',
    'cmPeak': 'CM Peak',
    'peakCMCC': 'Peak CM CC',
    'cmPeakWithdrawal': 'CM Peak Withdrawal',
    'offPeakWithdrawal': 'Off-Peak Withdrawal',
    'withdrawalFromGrid': 'Withdrawal from Grid',
    'withdrawalFromBESS': 'Withdrawal from BESS',
  };

  const headers = Object.values(columnMapping);
  const keys = Object.keys(columnMapping);

  const csvRows = [headers.join(',')];

  processedData.forEach(row => {
    const values = keys.map(key => {
      const value = (row as any)[key];
      if (value === undefined || value === null) return '';
      if (typeof value === 'number') return value.toFixed(2);
      return String(value);
    });
    csvRows.push(values.join(','));
  });
  // Create CSV content with Windows line endings and BOM for Excel
  const BOM = '\uFEFF';
  const csvContent = BOM + csvRows.join('\r\n');

  // Create blob with explicit type
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });

  // Use msSaveBlob for Edge/IE (if available) - this respects the filename
  if ((navigator as any).msSaveBlob) {
    (navigator as any).msSaveBlob(blob, filename);
  } else {
    // For other browsers, use the anchor download approach
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);

    const event = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      view: window
    });
    a.dispatchEvent(event);

    setTimeout(() => {
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    }, 200);
  }

  console.log('[CSV Export] Network Withdrawals download triggered for:', filename);
  alert(`CSV exported! Check your Downloads folder for: ${filename}\n\n(If the file has a random name, rename it to: ${filename})`);
};

// CSV Export for Vessel Unmet Demand
const exportVesselUnmetDemandCSV = (data: any[], vessels: Vessel[], slotDurationMinutes: number, filename: string) => {
  console.log('[CSV Export] Vessel Unmet Demand called with', data?.length, 'rows, filename:', filename);
  if (!data || data.length === 0) {
    console.warn('[CSV Export] No data to export for Vessel Unmet Demand!');
    alert('No data to export. Please run the simulation first.');
    return;
  }

  // Simple headers: just totals per time slot
  const headers = ['Time', 'Total Requested (kW)', 'Total Allocated (kW)', 'Total Unmet (kW)'];
  const csvRows = [headers.join(',')];

  // De-duplicate by slot/time
  const seen = new Set<string>();
  const uniqueData = data.filter(row => {
    const key = row.slot !== undefined ? String(row.slot) : row.time;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  uniqueData.forEach(row => {
    const totalRequested = row.totalRequested || 0;
    const totalAllocated = row.totalAllocated || 0;
    const totalUnmet = Math.max(0, totalRequested - totalAllocated);

    const rowValues = [
      row.time || '',
      totalRequested.toFixed(2),
      totalAllocated.toFixed(2),
      totalUnmet.toFixed(2)
    ];

    csvRows.push(rowValues.join(','));
  });

  // Create CSV content with BOM for Excel
  const BOM = '\uFEFF';
  const csvContent = BOM + csvRows.join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });

  if ((navigator as any).msSaveBlob) {
    (navigator as any).msSaveBlob(blob, filename);
  } else {
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);

    const event = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      view: window
    });
    a.dispatchEvent(event);

    setTimeout(() => {
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    }, 200);
  }

  console.log('[CSV Export] Vessel Unmet Demand download triggered for:', filename);
  alert(`CSV exported! Check your Downloads folder for: ${filename}\n\n(If the file has a random name, rename it to: ${filename})`);
};

// Consolidated Export
const exportAllDataCSV = (data: any[], vessels: Vessel[], filename: string) => {
  console.log('[CSV Export] Export All called with', data?.length, 'rows');
  if (!data || data.length === 0) {
    alert('No data to export.');
    return;
  }

  const seen = new Set<string>();
  const uniqueData = data.filter(row => {
    const key = row.slot !== undefined ? String(row.slot) : row.time;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // 1. Base Flows
  const baseMapping: { [key: string]: string } = {
    'time': 'DATES',
    'solarUsed': 'PV for CI (kW)',
    'bessDischarge': 'BESS Discharge (kW)',
    'gridUsed': 'Grid Import (kW)',
    'totalAllocated': 'Allocated Demand (kW)',
    'windUsed': 'Wind Used (kW)',
    'bessCharge': 'BESS Charge (kW)',
    'bessSOC': 'BESS SOC (kWh)',
    'solarAvailable': 'Solar Available (kW)',
    'windAvailable': 'Wind Available (kW)',
    'totalRequested': 'Requested Demand (kW)',
    'gridPrice': 'Grid Price (GBP/MWh)',
  };

  const headers = [...Object.values(baseMapping)];
  const keys = [...Object.keys(baseMapping)];

  // 2. Network Withdrawals Headers
  headers.push('Withdrawal from MW Net', 'CM Peak', 'Peak CM CC', 'CM Peak Withdrawal', 'Off-Peak Withdrawal', 'Withdrawal from Grid', 'Withdrawal from BESS');

  // 3. Unmet Demand Headers
  headers.push('Total Unmet (kW)');

  const csvRows = [headers.join(',')];

  uniqueData.forEach(row => {
    // 1. Base Values
    const rowValues = keys.map(key => {
      const val = row[key];
      if (val === undefined || val === null) return '';
      if (typeof val === 'number') return val.toFixed(2);
      const str = String(val);
      if (str.includes(',') || str.includes('"')) return `"${str.replace(/"/g, '""')}"`;
      return str;
    });

    // 2. Network Withdrawals Calculation
    const timeStr = row.time || '';
    let isPeak = false;
    const hourMatch = timeStr.match(/(\d{1,2}):(\d{2})/);
    if (hourMatch) {
      const hour = parseInt(hourMatch[1], 10);
      isPeak = hour >= 16 && hour < 19;
    }
    const gridUsed = row.gridUsed || 0;
    const withdrawalMWNet = Math.max(0, gridUsed - (row.bessCharge || 0));

    rowValues.push(
      withdrawalMWNet.toFixed(2),
      isPeak ? 'Peak' : 'Off-Peak',
      (isPeak ? gridUsed : 0).toFixed(2),
      (isPeak ? gridUsed : 0).toFixed(2),
      (!isPeak ? gridUsed : 0).toFixed(2),
      gridUsed.toFixed(2),
      (row.bessDischarge || 0).toFixed(2)
    );

    // 3. Unmet Demand Calculation
    const totalRequested = row.totalRequested || 0;
    const totalAllocated = row.totalAllocated || 0;
    const totalUnmet = Math.max(0, totalRequested - totalAllocated);

    rowValues.push(totalUnmet.toFixed(2));

    csvRows.push(rowValues.join(','));
  });

  const BOM = '\uFEFF';
  const csvContent = BOM + csvRows.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });

  if ((navigator as any).msSaveBlob) {
    (navigator as any).msSaveBlob(blob, filename);
  } else {
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
    }, 200);
  }
  alert(`Export All Complete: ${filename}`);
};

const Dashboard: React.FC = () => {
  // Get state from context
  const {
    kpis,
    history,
    simulationState,
    energyConfig,
    vessels,
    optimizerConfig,
    serverResultId,
    serverHistory,
    lastScheduledSlot
  } = useSimulation();

  const currentSlot = simulationState.currentSlot;
  const totalSlots = lastScheduledSlot + 8;
  const optimizerEnabled = optimizerConfig.enabled;
  const simulationResultId = serverResultId;
  const fullHistory = serverHistory;


  // Use full history for sliding/scrolling
  // Enrich data with Price info for visualization
  // Rolling 24h Window (96 slots)
  // Enrich data with Price info for visualization
  // Optimize data processing for large datasets (Full Year)
  const chartData = useMemo(() => {
    // 1. Source Selection: Prefer fullHistory if available (for smooth playback), else active history
    const sourceData = (fullHistory && fullHistory.length > 0) ? fullHistory : history;
    const isPlaybackMode = !!(fullHistory && fullHistory.length > 0);

    // 2. Processing (Enrichment) - Memoized based on sourceData reference
    // In playback mode, sourceData is static (the full year), so this runs ONCE.
    // In incremental mode, it runs every update (legacy behavior).
    const processed = sourceData.map((rec: SimulationStepRecord) => {
      const daySlot = rec.slot % 96;
      let price = energyConfig.grid.costPerMWh;
      if (energyConfig.grid.priceProfile && energyConfig.grid.priceProfile.length > 0) {
        const profileLen = energyConfig.grid.priceProfile.length;
        const idx = Math.floor(daySlot * (profileLen / 96)) % profileLen;
        price = energyConfig.grid.priceProfile[idx];
      }

      const vesselDemands: { [key: string]: number } = {};
      const vesselsForThisSlot = rec.vessels || vessels;

      vesselsForThisSlot.forEach((vessel: Vessel) => {
        const vesselKey = `vessel_${vessel.id}`;
        if (rec.vessels) {
          const matched = (rec.vessels || []).find((rv: Vessel) => rv.id === vessel.id);
          vesselDemands[vesselKey] = matched ? (matched.chargingRate || 0) : 0;
        } else {
          // Fallback inference
          if (rec.slot >= vessel.arrivalSlot && rec.slot < vessel.departureSlot) {
            const slotDurationHours = (energyConfig.timeStepDurationMinutes || 15) / 60;
            const remainingEnergy = Math.max(0, vessel.energyRequired - vessel.energyDelivered);
            const maxEnergyInSlot = vessel.maxChargeRate * slotDurationHours;
            const energyWanted = Math.min(remainingEnergy, maxEnergyInSlot);
            if (vessel.coldIroningMode === 'coldIroningOnly' && vessel.powerSupplyConnection) {
              vesselDemands[vesselKey] = Math.min(vessel.powerSupplyConnection, energyWanted / slotDurationHours);
            } else {
              vesselDemands[vesselKey] = energyWanted / slotDurationHours;
            }
          } else {
            vesselDemands[vesselKey] = 0;
          }
        }
      });

      const perVesselsSum = Object.values(vesselDemands).reduce((a, b) => a + b, 0);
      const alloc = rec.totalAllocated ?? rec.totalDemand ?? perVesselsSum;
      const req = rec.totalRequested ?? perVesselsSum;

      return {
        ...rec,
        gridPrice: price,
        ...vesselDemands,
        totalRequested: req,
        totalAllocated: alloc,
      };
    });

    // 3. Downsampling (Static)
    // If we have a huge dataset, downsample it ONCE to a manageable size (e.g., 2000 points)
    // This creates a "low-res" version of the full timeline.
    let displayData = processed;
    if (processed.length > 2000) {
      const factor = Math.ceil(processed.length / 2000);
      const downsampled = [];
      for (let i = 0; i < processed.length; i += factor) {
        const chunk = processed.slice(i, i + factor);
        const avg = { ...chunk[0] }; // Use first slot's metadata (time etc)

        // Average key metrics
        ['solarUsed', 'windUsed', 'bessDischarge', 'gridUsed', 'totalAllocated', 'totalRequested', 'bessCharge', 'bessSOC', 'gridPrice'].forEach(key => {
          const sum = chunk.reduce((acc: number, r: any) => acc + (r[key] || 0), 0);
          (avg as any)[key] = sum / chunk.length;
        });

        // Keep the raw slot for filtering
        // We use the END slot of the chunk to determine if it should be shown
        (avg as any)._maxSlot = chunk[chunk.length - 1].slot;

        downsampled.push(avg);
      }
      displayData = downsampled;
    } else {
      displayData = displayData.map((d: any) => ({ ...d, _maxSlot: d.slot }));
    }

    return { allData: displayData, isPlaybackMode, rawFull: processed };
  }, [fullHistory, history, energyConfig, vessels]); // Re-runs only when fullHistory reference changes (load) or history changes (legacy)

  // 4. View Slicing (Dynamic)
  // This is the ONLY part that runs every frame during playback!
  // It filters the pre-computed 'chartData.allData' based on 'currentSlot'.
  const visibleChartData = useMemo(() => {
    if (chartData.isPlaybackMode) {
      // Show points that have happened so far
      return chartData.allData.filter((d: any) => d._maxSlot <= currentSlot);
    }
    return chartData.allData; // Legacy/Incremental mode
  }, [chartData, currentSlot]);

  const lastRec = chartData.isPlaybackMode
    ? (chartData.rawFull && chartData.rawFull[currentSlot] ? chartData.rawFull[currentSlot] : chartData.rawFull?.[chartData.rawFull.length - 1])
    : history[history.length - 1];

  const lastRecColdThrottledCount = lastRec ? (
    lastRec.coldThrottledCount ?? ((lastRec.vessels || []).filter((v: Vessel) => v.coldIroningMode === 'coldIroningOnly' && (
      (v.throttlingReason && v.throttlingReason.includes('Cold Ironing')) ||
      ((v.allocatedColdKw ?? 0) < (v.requestedColdKw ?? 0) - 1e-3)
    )).length)
  ) : 0;

  // BESS Flow Logic for Status Card
  let bessStatus = "Idle";
  let bessFlowKw = 0;
  let bessSource = "";

  if (lastRec) {
    if (lastRec.bessDischarge > 0) {
      bessStatus = "Discharging";
      bessFlowKw = lastRec.bessDischarge;
    } else if (lastRec.bessCharge > 0) {
      bessStatus = "Charging";
      bessFlowKw = lastRec.bessCharge;

      // Determine Source
      // More robust heuristic for deciding whether BESS is charging from renewables or grid
      const solarAvail = (lastRec.solarAvailable || 0);
      const windAvail = (lastRec.windAvailable || 0);
      const solarUsed = (lastRec.solarUsed || 0);
      const windUsed = (lastRec.windUsed || 0);
      const gridUsed = (lastRec.gridUsed || 0);
      const bessChargeKw = lastRec.bessCharge || 0;

      // Renewable surplus that is not used to meet demand may be available for charging
      const renewableSurplusKw = Math.max(0, (solarAvail + windAvail) - (solarUsed + windUsed));

      if (bessChargeKw > 0 && renewableSurplusKw >= bessChargeKw) {
        bessSource = "Green"; // Renewables cover battery charging
      } else if (bessChargeKw > 0 && gridUsed > 0) {
        bessSource = "Grid"; // If grid is used and battery is charging, grid is likely involved
      } else if (bessChargeKw > 0 && renewableSurplusKw > 0) {
        bessSource = "Mixed"; // Partially green
      } else {
        bessSource = "Unknown"; // fallback / conservative label
      }
    }
  }

  const getThrottlingColor = (reason?: string) => {
    switch (reason) {
      case "Peak Shaving": return "text-yellow-400";
      case "High Energy Price": return "text-rose-400";
      case "Green Energy Only": return "text-green-400";
      case "Grid Constraints": return "text-orange-400";
      case "Grid Limit": return "text-red-400";
      case "Time Constraint": return "text-blue-400";
      case "Limited Renewables": return "text-natpower-600";
      case "BESS Unavailable": return "text-purple-400";
      case "BESS Depleted": return "text-pink-400";
      default: return "text-gray-600";
    }
  };

  // Custom tooltip for vessel charts to show allocated/requested totals alongside per-vessel values
  const DemandTooltip: React.FC<any> = ({ active, payload, label }) => {
    if (!active || !payload || payload.length === 0) return null;
    // Values are in payload array; extract requested/allocated

    const totalAllocated = payload.find((p: any) => p.dataKey === 'totalAllocated')?.value;
    const totalRequested = payload.find((p: any) => p.dataKey === 'totalRequested')?.value;

    const mismatch = totalRequested !== undefined && totalAllocated !== undefined && Math.abs(totalRequested - totalAllocated) > 1e-3;
    return (
      <div className="bg-white rounded p-2 border border-gray-300 text-xs text-gray-900">
        <div className="font-bold text-sm mb-1">{label}</div>
        {payload.filter((p: any) => p.value > 0 && p.dataKey !== 'totalAllocated' && p.dataKey !== 'totalRequested').map((p: any, i: number) => (
          <div key={i} className="flex justify-between gap-4">
            <div className="text-gray-700">{p.name}</div>
            <div style={{ color: p.stroke || '#111827' }}>{Number.isFinite(p.value) ? `${p.value.toFixed(0)} kW` : '-'}</div>
          </div>
        ))}
        <hr className="my-1 border-gray-300" />
        <div className="flex justify-between text-xs text-gray-700 items-center">
          <div>Requested</div>
          <div>{totalRequested !== undefined ? `${Number(totalRequested).toFixed(0)} kW` : '-'}</div>
        </div>
        <div className="flex justify-between text-xs text-gray-700 items-center">
          <div>Allocated</div>
          <div>{totalAllocated !== undefined ? `${Number(totalAllocated).toFixed(0)} kW` : '-'}</div>
        </div>
        {mismatch && (
          <div className="text-xs text-red-400 mt-2 flex items-center gap-2">
            <div className="w-2 h-2 bg-red-400 rounded-full" /> Allocation mismatch
          </div>
        )}
      </div>
    );
  };

  // Calculate dynamic KPIs from visible history (for playback) or use final KPIs (legacy)
  const displayedKpis = useMemo(() => {
    if (!chartData.isPlaybackMode) return kpis;

    // Calculate cumulative KPIs from the start up to the current slot
    // We use the raw full data up to current slot for accuracy, 
    // or visibleChartData if we want to reflect exactly what's on chart (which matches current slot).
    // Using `visibleChartData` is safer as it respects the filter.

    let totalGridCost = 0;
    let maxGridPeak = 0;
    let totalUnmetKWh = 0;
    let totalRenewableKWh = 0;
    let totalAllocatedKWh = 0;

    const timeStepHours = (energyConfig.timeStepDurationMinutes || 15) / 60;

    visibleChartData.forEach((rec: any) => {
      const gridKw = rec.gridUsed || 0;
      const solarKw = rec.solarUsed || 0;
      const windKw = rec.windUsed || 0;
      const allocKw = rec.totalAllocated || 0;
      const unmetKw = rec.unmetDemand || 0;
      const pricePerMWh = rec.gridPrice || 0;

      // Cost: kW * h * (£/MWh / 1000) = kWh * £/kWh = £
      const cost = gridKw * timeStepHours * (pricePerMWh / 1000);
      totalGridCost += cost;

      if (gridKw > maxGridPeak) maxGridPeak = gridKw;

      totalUnmetKWh += unmetKw * timeStepHours;
      totalRenewableKWh += (solarKw + windKw) * timeStepHours;
      totalAllocatedKWh += allocKw * timeStepHours;
    });

    const avgRenewable = totalAllocatedKWh > 0 ? (totalRenewableKWh / totalAllocatedKWh) * 100 : 0;

    return {
      ...kpis,
      totalCost: totalGridCost,
      peakGridDemandKw: maxGridPeak,
      unmetDemandKWh: totalUnmetKWh,
      avgRenewablePercentage: avgRenewable
    };
  }, [chartData.isPlaybackMode, kpis, visibleChartData, energyConfig.timeStepDurationMinutes]);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className="bg-white border border-gray-200 p-4 rounded-xl shadow-lg">
          <div className="flex justify-between items-start mb-2">
            <span className="text-gray-600 text-xs uppercase font-bold">Renewable Mix</span>
            <Sun className="w-5 h-5 text-green-400" />
          </div>
          <div className="text-2xl font-bold text-gray-900">{displayedKpis.avgRenewablePercentage.toFixed(1)}%</div>
          <div className="text-xs text-gray-600 mt-1">Avg per slot</div>
        </div>

        <div className="bg-white border border-gray-200 p-4 rounded-xl shadow-lg">
          <div className="flex justify-between items-start mb-2">
            <span className="text-gray-600 text-xs uppercase font-bold">Est. Cost</span>
            <DollarSign className="w-5 h-5 text-rose-400" />
          </div>
          <div className="text-2xl font-bold text-gray-900">£{displayedKpis.totalCost.toFixed(2)}</div>
          <div className="text-xs text-gray-600 mt-1">Total Grid Cost</div>
        </div>

        <div className="bg-white border border-gray-200 p-4 rounded-xl shadow-lg">
          <div className="flex justify-between items-start mb-2">
            <span className="text-gray-600 text-xs uppercase font-bold">Grid Peak</span>
            <Zap className="w-5 h-5 text-yellow-400" />
          </div>
          <div className="text-2xl font-bold text-gray-900">{displayedKpis.peakGridDemandKw.toFixed(0)} kW</div>
          <div className="text-xs text-gray-600 mt-1">Max power drawn</div>
        </div>

        <div className="bg-white border border-gray-200 p-4 rounded-xl shadow-lg">
          <div className="flex justify-between items-start mb-2">
            <span className="text-gray-600 text-xs uppercase font-bold">Unmet Demand</span>
            <AlertTriangle className={`w-5 h-5 ${displayedKpis.unmetDemandKWh > 0 ? 'text-red-500 animate-pulse' : 'text-slate-500'}`} />
          </div>
          <div className="text-2xl font-bold text-gray-900">{displayedKpis.unmetDemandKWh.toFixed(1)} kWh</div>
          <div className="text-xs text-gray-600 mt-1">Total Deficit</div>
        </div>

        <div className="bg-slate-800/50 backdrop-blur border border-slate-700 p-4 rounded-xl shadow-lg relative overflow-hidden">
          <div className="flex justify-between items-start mb-2 relative z-10">
            <span className="text-gray-600 text-xs uppercase font-bold">BESS Status</span>
            <Battery className={`w-5 h-5 ${bessStatus === 'Charging' ? 'text-green-400 animate-pulse' : bessStatus === 'Discharging' ? 'text-natpower-600' : 'text-slate-500'}`} />
          </div>
          <div className="text-2xl font-bold text-gray-900 relative z-10">
            {lastRec ? lastRec.bessSOC.toFixed(0) : energyConfig.bess.initialSoc.toFixed(0)} <span className="text-sm font-normal text-gray-600">kWh</span>
          </div>

          {/* Status Detail */}
          <div className="mt-2 flex items-center gap-2 text-xs font-mono relative z-10">
            {bessStatus === 'Charging' && (
              <span className={`flex items-center gap-1 ${bessSource === 'Green' ? 'text-green-400' : 'text-yellow-400'}`}>
                <ArrowDown className="w-3 h-3" /> {bessFlowKw.toFixed(0)} kW ({bessSource})
              </span>
            )}
            {bessStatus === 'Discharging' && (
              <span className="flex items-center gap-1 text-natpower-600">
                <ArrowUp className="w-3 h-3" /> {bessFlowKw.toFixed(0)} kW
              </span>
            )}
            {bessStatus === 'Idle' && <span className="text-slate-500">Standby</span>}
          </div>
        </div>
      </div>

      {/* Main Aggregated Chart */}
      <div className="bg-white border border-gray-200 p-6 rounded-xl shadow-lg">
        <div className="flex justify-between items-center mb-4">
          <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
            <Zap className="w-4 h-4 text-yellow-400" /> System Overview (Stacked)
            <span className="ml-4 flex items-center gap-3 text-xs font-normal text-gray-700">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500"></span>Solar</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-600"></span>Wind</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-600"></span>BESS</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-600"></span>Grid</span>
              <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-gray-900"></span>Allocated</span>
              <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-gray-600 border-dashed"></span>Requested</span>
            </span>
          </h3>
          {optimizerEnabled && (
            <span className="text-xs bg-indigo-500/20 text-indigo-300 px-2 py-1 rounded border border-indigo-500/30 flex items-center gap-1">
              <Info className="w-3 h-3" /> Optimizer Active
            </span>
          )}
          <button
            onClick={() => exportToCSV(visibleChartData, `flows_${new Date().toISOString().split('T')[0]}.csv`)}
            className="text-xs bg-emerald-500/20 text-emerald-300 px-2 py-1 rounded border border-emerald-500/30 flex items-center gap-1 hover:bg-emerald-500/30 transition-colors"
            title="Export energy flows as CSV"
          >
            <Download className="w-3 h-3" /> Flows
          </button>
          <button
            onClick={() => exportNetworkWithdrawalsCSV(visibleChartData, `network_withdrawals_${new Date().toISOString().split('T')[0]}.csv`)}
            className="text-xs bg-blue-500/20 text-blue-300 px-2 py-1 rounded border border-blue-500/30 flex items-center gap-1 hover:bg-blue-500/30 transition-colors"
            title="Export network withdrawals (Peak/Off-Peak) as CSV"
          >
            <Download className="w-3 h-3" /> Network Withdrawals
          </button>
          <button
            onClick={() => exportAllDataCSV(chartData.rawFull || visibleChartData, vessels, `consolidated_data_${new Date().toISOString().split('T')[0]}.csv`)}
            className="text-xs bg-purple-500/20 text-purple-300 px-2 py-1 rounded border border-purple-500/30 flex items-center gap-1 hover:bg-purple-500/30 transition-colors"
            title="Export ALL data in one sheet"
          >
            <Download className="w-3 h-3" /> Export All
          </button>
          {simulationResultId && (
            <button
              // Use backend URL directly - derived from BASE_URL
              onClick={() => window.open(`${BASE_URL}/api/results/${simulationResultId}/report`, '_blank')}
              className="text-xs bg-indigo-500/20 text-indigo-300 px-2 py-1 rounded border border-indigo-500/30 flex items-center gap-1 hover:bg-indigo-500/30 transition-colors"
              title="Download PDF Report"
            >
              <Download className="w-3 h-3" /> PDF Report
            </button>
          )}
          <div className="flex items-center gap-2">
            <div className="text-xs text-gray-700">Req/Alloc</div>
            <div className={`text-xs font-mono px-2 py-1 rounded ${lastRec && lastRec.totalRequested !== undefined && lastRec.totalAllocated !== undefined && Math.abs((lastRec.totalRequested || 0) - (lastRec.totalAllocated || 0)) > 1e-3 ? 'bg-red-600 text-white' : 'bg-green-100 text-gray-800'}`}>
              {lastRec ? `${lastRec.totalRequested?.toFixed(0) ?? 0}/${lastRec.totalAllocated?.toFixed(0) ?? 0} kW` : '—'}
            </div>
            {lastRec && lastRecColdThrottledCount > 0 ? (
              <div className="text-xs px-1 py-0.5 rounded bg-yellow-300 text-gray-800">⚠️ {lastRecColdThrottledCount} cold throttled</div>
            ) : null}
            {lastRec && lastRec.enforceColdMinFailed ? (
              <div className="text-xs px-2 py-1 bg-red-700 text-white rounded-full ml-2">Cold Min Enforce Failed</div>
            ) : null}
          </div>
        </div>
        <div className="h-[320px]">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={visibleChartData}>
              <defs>
                <linearGradient id="colorSolar" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorWind" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563eb" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorGrid" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#ef4444" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="colorBess" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.8} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#d1d5db" vertical={false} />
              <XAxis
                dataKey="time"
                stroke="#4b5563"
                tick={{ fontSize: 12 }}
                // Only show ~10 ticks to avoid clutter, let Recharts handle interval
                interval="preserveStartEnd"
                minTickGap={50}
                tickFormatter={(val) => {
                  // If val is already a formatted date string, return it (maybe simplified)
                  // e.g. "01/01/2024 12:00" -> "01/01 12:00"
                  if (typeof val === 'string' && val.includes('/')) {
                    const parts = val.split(' ');
                    if (parts.length >= 2) return `${parts[0].slice(0, 5)} ${parts[1]}`;
                  }
                  return val;
                }}
              />
              <YAxis stroke="#4b5563" label={{ value: 'Power (kW)', angle: -90, position: 'insideLeft', fill: '#4b5563' }} />
              <Tooltip content={<DemandTooltip />} />
              <Area type="monotone" dataKey="solarUsed" stackId="1" stroke="#f59e0b" fill="url(#colorSolar)" name="Solar PV" />
              <Area type="monotone" dataKey="windUsed" stackId="1" stroke="#2563eb" fill="url(#colorWind)" name="Wind" />
              <Area type="monotone" dataKey="bessDischarge" stackId="1" stroke="#10b981" fill="url(#colorBess)" name="BESS Discharge" />
              <Area type="monotone" dataKey="gridUsed" stackId="1" stroke="#ef4444" fill="url(#colorGrid)" name="Grid Import" />
              <Line type="step" dataKey="totalAllocated" stroke="#1f2937" strokeWidth={3} dot={false} name="Allocated Demand" />
              <Line type="step" dataKey="totalRequested" stroke="#6b7280" strokeWidth={1} dot={false} strokeDasharray="4 4" name="Requested Demand" />
              {/* Enable horizontal sliding/zooming, defaulting to active range if possible */}
              <Brush
                dataKey="time"
                height={30}
                stroke="#9ca3af"
                fill="#f9fafb"
                travellerWidth={10}
                tickFormatter={(val) => {
                  if (typeof val === 'string' && val.includes('/')) return val.split(' ')[0];
                  return val;
                }}
                startIndex={Math.max(0, history.findIndex((h: any) => (h.totalRequested || 0) > 0) - 10)}
                endIndex={Math.min(history.length - 1, (history.length - 1 - [...history].reverse().findIndex((h: any) => (h.totalRequested || 0) > 0)) + 10)}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Breakdown Charts Row (Separate) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* Renewables Detail */}
        <div className="bg-white border border-gray-200 p-6 rounded-xl shadow-lg">
          <h3 className="text-sm font-bold text-gray-900 mb-4 flex items-center gap-2">
            <Sun className="w-4 h-4 text-yellow-400" /> Renewable Generation
            <span className="ml-auto flex items-center gap-3 text-xs font-normal">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500"></span>Solar</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-blue-600"></span>Wind</span>
            </span>
          </h3>
          <div className="h-[320px]">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={visibleChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#d1d5db" vertical={false} />
                <XAxis dataKey="time" stroke="#4b5563" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                <YAxis stroke="#4b5563" fontSize={10} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #d1d5db', borderRadius: '8px', color: '#111827' }}
                  itemStyle={{ padding: 0 }}
                />
                <Area type="monotone" dataKey="solarUsed" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.3} name="Solar" />
                <Area type="monotone" dataKey="windUsed" stroke="#2563eb" fill="#2563eb" fillOpacity={0.3} name="Wind" />
                <Brush dataKey="time" height={12} stroke="#9ca3af" fill="#f9fafb" travellerWidth={10} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Grid Detail with Price Axis */}
        <div className="bg-white border border-gray-200 p-6 rounded-xl shadow-lg">
          <h3 className="text-sm font-bold text-gray-900 mb-4 flex items-center gap-2">
            <Zap className="w-4 h-4 text-rose-400" /> Grid Import & Price
            <span className="ml-auto flex items-center gap-3 text-xs font-normal">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-600"></span>Grid</span>
              <span className="flex items-center gap-1"><span className="w-3 h-0.5 bg-red-600"></span>Price</span>
            </span>
          </h3>
          <div className="h-[320px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={visibleChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#d1d5db" vertical={false} />
                <XAxis dataKey="time" stroke="#4b5563" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                {/* Left Y Axis: Power */}
                <YAxis yAxisId="left" stroke="#4b5563" fontSize={10} label={{ value: 'kW', angle: -90, position: 'insideLeft', fill: '#4b5563', fontSize: 10 }} />
                {/* Right Y Axis: Price */}
                <YAxis yAxisId="right" orientation="right" stroke="#ef4444" fontSize={10} label={{ value: '£/MWh', angle: 90, position: 'insideRight', fill: '#ef4444', fontSize: 10 }} />

                <Tooltip
                  contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #d1d5db', borderRadius: '8px', color: '#111827' }}
                  itemStyle={{ padding: 0 }}
                />
                <Area yAxisId="left" type="monotone" dataKey="gridUsed" stroke="#ef4444" fill="#ef4444" fillOpacity={0.4} name="Grid" />
                <Line yAxisId="right" type="step" dataKey="gridPrice" stroke="#ef4444" strokeWidth={2} dot={false} name="Price" />
                <Brush dataKey="time" height={12} stroke="#9ca3af" fill="#f9fafb" travellerWidth={10} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* BESS SOC Detail */}
        <div className="bg-white border border-gray-200 p-6 rounded-xl shadow-lg">
          <h3 className="text-sm font-bold text-gray-900 mb-4 flex items-center gap-2">
            <Battery className="w-4 h-4 text-natpower-600" /> Battery SOC
          </h3>
          <div className="h-[320px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={visibleChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#d1d5db" vertical={false} />
                <XAxis dataKey="time" stroke="#4b5563" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                <YAxis domain={[0, energyConfig.bess.capacity]} stroke="#4b5563" fontSize={10} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #d1d5db', borderRadius: '8px', color: '#111827' }}
                  labelStyle={{ color: '#4b5563' }}
                />
                <Line type="monotone" dataKey="bessSOC" stroke="#2563eb" strokeWidth={2} dot={false} name="SOC (kWh)" />
                <Brush dataKey="time" height={12} stroke="#9ca3af" fill="#f9fafb" travellerWidth={10} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Vessel Demand Breakdown Chart */}
      <div className="bg-white border border-gray-200 p-6 rounded-xl shadow-lg">
        <div className="flex justify-between items-center mb-6">
          <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
            <Ship className="w-4 h-4 text-natpower-600" /> Individual Vessel Demands
          </h3>
          <span className="text-xs bg-gray-100 text-gray-700 px-2 py-1 rounded flex items-center gap-1">
            <Info className="w-3 h-3" /> Overlapping Lines
          </span>
          <button
            onClick={() => exportVesselUnmetDemandCSV(history, vessels, energyConfig.timeStepDurationMinutes || 15, `vessel_unmet_demand_${new Date().toISOString().split('T')[0]}.csv`)}
            className="text-xs bg-orange-500/20 text-orange-300 px-2 py-1 rounded border border-orange-500/30 flex items-center gap-1 hover:bg-orange-500/30 transition-colors"
            title="Export vessel demand analysis as CSV"
          >
            <Download className="w-3 h-3" /> Demand Analysis
          </button>
          {lastRec && (
            (() => {
              const lastPerVesselSum = (lastRec.vessels || []).reduce((acc: number, v: any) => acc + (v.chargingRate || 0), 0);
              const allocated = (lastRec.totalAllocated ?? lastRec.totalDemand ?? 0);
              const mismatch = Math.abs(lastPerVesselSum - allocated) > 1e-3;
              // Use outer computed `lastRecColdThrottledCount` for display
              return (
                <div className={`text-xs ${mismatch ? 'text-red-400 bg-red-900/20 border-red-700/40' : 'text-gray-700 bg-white border-gray-300'} px-2 py-1 rounded border`}>
                  Req: {((lastRec.totalRequested ?? lastRec.totalDemand ?? 0)).toFixed(0)} kW / Alloc: {allocated.toFixed(0)} kW
                </div>
              );
            })()
          )}
          {lastRec && lastRecColdThrottledCount > 0 && (
            <div className="text-xs text-red-400 bg-red-900/10 px-2 py-1 rounded border border-red-700/20 ml-2">{lastRecColdThrottledCount} Cold Ironing Throttled</div>
          )}
        </div>
        <div className="h-[300px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={visibleChartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#d1d5db" vertical={false} />
              <XAxis dataKey="time" stroke="#4b5563" tick={{ fontSize: 12 }} interval="preserveStartEnd" minTickGap={30} />
              <YAxis stroke="#4b5563" label={{ value: 'Power (kW)', angle: -90, position: 'insideLeft', fill: '#4b5563' }} />
              <Tooltip
                contentStyle={{ backgroundColor: '#ffffff', border: '1px solid #d1d5db', borderRadius: '8px', color: '#111827' }}
                itemStyle={{ padding: 0 }}
              />
              {/* Individual vessel demands */}
              {vessels.slice(0, 8).map((vessel, index) => {
                const vesselKey = `vessel_${vessel.id}`;
                // Use vessel's own color if available, else fallback to cyclic palette
                const color = vessel.color || ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#84cc16', '#f97316'][index % 8];

                return (
                  <Line
                    key={vessel.id}
                    type="step"
                    dataKey={vesselKey}
                    stroke={color}
                    strokeWidth={1.5}
                    dot={false}
                    name={`${vessel.name} (${vessel.type})`}
                    connectNulls={false}
                  />
                );
              })}
              {/* Allocated vs Requested demand */}
              <Line type="step" dataKey="totalAllocated" stroke="#1f2937" strokeWidth={3} dot={false} name="Allocated Demand" />
              <Line type="step" dataKey="totalRequested" stroke="#6b7280" strokeWidth={1} dot={false} strokeDasharray="4 4" name="Requested Demand" />
              <Brush dataKey="time" height={12} stroke="#9ca3af" fill="#f9fafb" travellerWidth={10} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-4 flex flex-wrap gap-4 text-xs">
          {vessels.slice(0, 8).map((vessel, index) => {
            const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#06b6d4', '#84cc16', '#f97316'];
            const color = colors[index % colors.length];
            return (
              <div key={vessel.id} className="flex items-center gap-2">
                <div className="w-3 h-3 rounded" style={{ backgroundColor: color }}></div>
                <span className="text-gray-700">{vessel.name}</span>
                <span className="text-gray-600">({vessel.maxChargeRate}kW max)</span>
              </div>
            );
          })}
          <div className="flex items-center gap-2 ml-4">
            <div className="w-3 h-0.5 bg-gray-900 rounded"></div>
            <span className="text-gray-900 font-medium">Total Demand</span>
          </div>
        </div>
      </div>

      {/* Live Fleet Operations */}
      <div className="bg-white border border-gray-200 p-6 rounded-xl shadow-lg">
        <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
          <Ship className="w-5 h-5 text-natpower-600" /> Live Fleet Operations
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {vessels.map(staticVessel => {
            // Merge dynamic state from lastRec if available
            const dynamicVessel = lastRec?.vessels?.find(v => v.id === staticVessel.id);
            const vessel = dynamicVessel ? { ...staticVessel, ...dynamicVessel } : staticVessel;

            // Simple runtime checks to help track odd values
            if (vessel.energyDelivered < 0 || vessel.chargingRate < 0) {
              // logWarn(`Vessel ${vessel.id} has negative ...`); // silenced to reduce noise
            }

            // Calculate actual energy target based on vessel mode
            const slotDurationMins = energyConfig.timeStepDurationMinutes || 15;
            const dockingHours = (vessel.departureSlot - vessel.arrivalSlot) * slotDurationMins / 60;
            const actualEnergyTarget = vessel.coldIroningMode === 'coldIroningOnly'
              ? (vessel.powerSupplyConnection || 0) * dockingHours
              : vessel.energyRequired;

            if (vessel.energyDelivered > actualEnergyTarget) {
              logWarn(`Vessel ${vessel.id} has energyDelivered greater than target: delivered=${vessel.energyDelivered}, target=${actualEnergyTarget}`);
            }
            const energyRequiredSafe = actualEnergyTarget && actualEnergyTarget > 0 ? actualEnergyTarget : 1; // guard - should be >0
            const percent = Math.min(100, (vessel.energyDelivered / energyRequiredSafe) * 100);
            const isCharging = vessel.status === 'charging';
            const isDocked = vessel.status === 'docked';
            const isDeparted = vessel.status === 'departed';

            // Impossible: can the vessel demand be physically met at max charge rate within docking time?
            const maxPossibleEnergy = vessel.maxChargeRate * dockingHours;
            const impossible = actualEnergyTarget > maxPossibleEnergy;

            // For alert: if departed and not full
            const unmet = isDeparted && percent < 99;
            // coldThrottled: if vessel is coldIroningOnly and was throttled or allocated less kW than its connection
            const coldThrottled = vessel.coldIroningMode === 'coldIroningOnly' && (
              (vessel.throttlingReason && vessel.throttlingReason.includes('Cold Ironing')) || ((vessel.allocatedColdKw ?? 0) < (vessel.requestedColdKw ?? 0) - 1e-3)
            );

            return (
              <div key={vessel.id} className={`bg-gray-50 p-4 pr-10 rounded-lg border ${unmet || impossible ? 'border-red-500/50' : 'border-gray-300'} relative overflow-hidden group`}>

                {/* Vertical Battery Indicator */}
                <div className="absolute right-1 top-2 bottom-2 w-5 flex flex-col items-center">
                  {/* Battery Cap */}
                  <div className="w-2 h-1 bg-gray-400 rounded-t-sm mb-0.5"></div>
                  {/* Battery Body */}
                  <div className="w-4 flex-1 bg-white rounded border border-gray-300 relative overflow-hidden">
                    <div
                      className={`absolute bottom-0 left-0 right-0 transition-all duration-500 ${isDeparted ? (unmet ? 'bg-red-500' : 'bg-green-500') : isCharging ? 'bg-green-400' : 'bg-blue-500'}`}
                      style={{ height: `${percent}%` }}
                    />
                  </div>
                  {/* Percentage */}
                  <div className="text-[8px] text-gray-600 mt-0.5">{percent.toFixed(0)}%</div>
                </div>

                <div className="flex justify-between items-start mb-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <div className={`w-2 h-2 rounded-full ${isCharging ? 'bg-green-400 animate-pulse' : isDocked ? 'bg-yellow-400' : isDeparted ? 'bg-slate-500' : 'bg-slate-700'}`} />
                      <h4 className="font-bold text-gray-900 text-sm">{vessel.name}</h4>
                    </div>
                    <span className="text-[10px] text-gray-600 uppercase tracking-wide">{vessel.type}</span>
                  </div>
                  <div className="text-right">
                    {isCharging && (
                      <div className={`text-xs font-mono font-bold ${vessel.throttlingReason ? 'text-yellow-400' : 'text-green-400'}`}>
                        {vessel.chargingRate.toFixed(1)} kW
                      </div>
                    )}
                    {coldThrottled && (
                      <div className="text-xs text-red-400 font-bold mt-1">Cold Ironing Throttled</div>
                    )}
                    {vessel.coldIroningMode === 'coldIroningOnly' && (isDocked || isCharging) && (
                      <div className="text-xs text-gray-600 mt-1">Cold: {Number(vessel.requestedColdKw ?? 0).toFixed(1)} kW requested, {Number(vessel.allocatedColdKw ?? 0).toFixed(1)} kW allocated</div>
                    )}
                    {vessel.coldIroningMode === 'coldIroningOnly' && isDeparted && (
                      <div className="text-xs text-gray-600 mt-1">Cold Ironing: Completed</div>
                    )}
                    {vessel.coldIroningMode === 'coldIroningOnly' && vessel.status === 'scheduled' && (
                      <div className="text-xs text-gray-600 mt-1">Cold Ironing: Awaiting arrival</div>
                    )}
                    <div className="text-[10px] text-gray-600">
                      {(() => {
                        if (vessel.coldIroningMode === 'coldIroningOnly') {
                          // Calculate cold ironing energy from powerSupplyConnection × docking hours
                          const slotDuration = (energyConfig.timeStepDurationMinutes || 15);
                          const dockingHours = (vessel.departureSlot - vessel.arrivalSlot) * slotDuration / 60;
                          const coldIroningEnergy = (vessel.powerSupplyConnection || 0) * dockingHours;
                          return `${vessel.energyDelivered.toFixed(0)} / ${coldIroningEnergy.toFixed(0)} kWh`;
                        } else {
                          return `${vessel.energyDelivered.toFixed(0)} / ${vessel.energyRequired} kWh`;
                        }
                      })()}
                    </div>
                  </div>
                </div>

                {/* Optimizer / Throttling Feedback */}
                {vessel.throttlingReason && isCharging && (
                  <div className="mt-2 flex items-center gap-1.5 bg-white px-2 py-1 rounded border border-gray-300">
                    <Info className={`w-3 h-3 ${getThrottlingColor(vessel.throttlingReason)}`} />
                    <span className={`text-[10px] ${getThrottlingColor(vessel.throttlingReason)}`}>
                      {vessel.throttlingReason}
                    </span>
                  </div>
                )}

                {/* Urgency Indicator (If docked/charging) */}
                {(isDocked || isCharging) && vessel.urgencyIndex !== undefined && (
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-[10px] text-gray-600">Urgency:</span>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${vessel.isCritical ? 'bg-red-500/20 text-red-400' :
                      vessel.urgencyIndex > 0.7 ? 'bg-orange-500/20 text-orange-400' :
                        vessel.urgencyIndex > 0.4 ? 'bg-yellow-500/20 text-yellow-400' :
                          'bg-green-500/20 text-green-400'
                      }`}>
                      {vessel.isCritical ? '⚠ Critical' :
                        vessel.urgencyIndex > 0.7 ? 'High' :
                          vessel.urgencyIndex > 0.4 ? 'Medium' : 'Low'}
                    </span>
                  </div>
                )}

                {unmet && (
                  <div className="mt-2 text-[10px] text-red-400 font-bold bg-red-900/20 px-2 py-1 rounded">
                    <div className="text-center mb-1">Target Not Met</div>
                    {(() => {
                      // Use actualEnergyTarget which was already calculated correctly based on mode
                      const totalNeeded = actualEnergyTarget || 1; // guard
                      const totalDelivered = vessel.energyDelivered;
                      const totalPercent = Math.min(100, (totalDelivered / totalNeeded) * 100);
                      if (totalDelivered > totalNeeded) {
                        logWarn(`Vessel ${vessel.id} totalDelivered > totalNeeded: delivered=${totalDelivered}, needed=${totalNeeded}`);
                      }

                      if (vessel.coldIroningMode === 'both' && vessel.powerSupplyConnection && vessel.propulsionEnergy) {
                        // Calculate cold ironing portion
                        const slotDuration = energyConfig.timeStepDurationMinutes || 15;
                        const dockingHours = (vessel.departureSlot - vessel.arrivalSlot) * slotDuration / 60;
                        const coldIroningNeeded = vessel.powerSupplyConnection * dockingHours;
                        const propulsionNeeded = vessel.propulsionEnergy;

                        // Estimate delivered portions (assuming cold ironing is prioritized)
                        const coldIroningDelivered = Math.min(coldIroningNeeded, totalDelivered);
                        const propulsionDelivered = Math.max(0, totalDelivered - coldIroningNeeded);

                        const coldIroningPercent = coldIroningNeeded > 0 ? (coldIroningDelivered / coldIroningNeeded) * 100 : 100;
                        const propulsionPercent = propulsionNeeded > 0 ? (propulsionDelivered / propulsionNeeded) * 100 : 100;

                        return (
                          <div className="space-y-1">
                            <div className="flex justify-between text-[9px]">
                              <span className="text-blue-400">Cold Ironing:</span>
                              <span className={`${coldIroningPercent >= 99 ? 'text-green-400' : 'text-red-400'}`}>
                                {coldIroningPercent.toFixed(0)}%
                              </span>
                            </div>
                            <div className="flex justify-between text-[9px]">
                              <span className="text-green-400">Propulsion:</span>
                              <span className={`${propulsionPercent >= 99 ? 'text-green-400' : 'text-red-400'}`}>
                                {propulsionPercent.toFixed(0)}%
                              </span>
                            </div>
                            <div className="flex justify-between text-[9px] border-t border-slate-600/50 pt-1">
                              <span className="text-cyan-400">Total:</span>
                              <span className="text-cyan-400">{totalPercent.toFixed(0)}%</span>
                            </div>
                          </div>
                        );
                      } else {
                        // Cold ironing only mode
                        return (
                          <div className="text-center">
                            <div className="text-[9px] text-blue-400">
                              Cold Ironing: {totalPercent.toFixed(0)}% met
                            </div>
                          </div>
                        );
                      }
                    })()}
                    {vessel.throttlingReason && (
                      <div className={`text-[9px] mt-1 text-center ${getThrottlingColor(vessel.throttlingReason)}`}>
                        Due to: {vessel.throttlingReason}
                      </div>
                    )}
                  </div>
                )}
                {impossible && !isDeparted && (
                  <div className="mt-2 text-[10px] text-red-400 font-bold bg-red-900/20 px-2 py-1 rounded text-center animate-pulse">
                    Impossible Schedule
                  </div>
                )}

                <div className="mt-3 text-[10px] text-gray-600 flex justify-between">
                  <span>Arrive: D{Math.floor(vessel.arrivalSlot / 96) + 1} {Math.floor((vessel.arrivalSlot % 96) / 4).toString().padStart(2, '0')}:{(((vessel.arrivalSlot % 96) % 4) * 15).toString().padStart(2, '0')}</span>
                  <span>Depart: D{Math.floor(vessel.departureSlot / 96) + 1} {Math.floor((vessel.departureSlot % 96) / 4).toString().padStart(2, '0')}:{(((vessel.departureSlot % 96) % 4) * 15).toString().padStart(2, '0')}</span>
                </div>
              </div>
            );
          })}
          {vessels.length === 0 && (
            <div className="col-span-full p-8 text-center text-gray-600 border border-dashed border-gray-300 rounded-lg">
              No vessels currently scheduled. Add vessels in Scenario Editor.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
