
import React, { useEffect, useMemo, useState } from 'react';
import {
  BessScenarioResult,
  EnergyConfig,
  FullYearDataset,
  KPI,
  OptimizerConfig,
  RoiAssumptions,
  RoiCapexRates,
  RoiOpexRates,
  SimulationStepRecord,
  SizingRecommendation,
  SizingCandidateResult,
  getDefaultBessEconomics
} from '../types';
import {
  Target
} from 'lucide-react';
import {
  computeCapex
} from '../services/api';
import SizingDashboard from './SizingDashboard';
import { Vessel } from '../types';
import { useSimulation } from '../context/SimulationContext';

const DATA_BASE_PATH = `${process.env.PUBLIC_URL || ''}/data`;

const formatCurrency = (value: number, digits = 0) =>
  `£${value.toLocaleString('en-GB', { maximumFractionDigits: digits })}`;

const formatNumber = (value: number | undefined | null, digits = 1) =>
  (value ?? 0).toLocaleString('en-GB', { maximumFractionDigits: digits });

const RoiCalculator: React.FC = () => {
  // Get state from context
  const {
    kpis,
    energyConfig,
    serverHistory,
    vessels
  } = useSimulation();

  const simulationRecords = serverHistory;
  const [capexRates, setCapexRates] = useState<RoiCapexRates>({
    solarPerMw: 850000,
    windPerMw: 1300000,
    bessPerKwh: 280,
    gridUpgradePerKw: 150,
    installationOverhead: 250000
  });

  const [opexRates, setOpexRates] = useState<RoiOpexRates>({
    solarOpexPercent: 0.02,
    windOpexPercent: 0.03,
    bessOpexPercent: 0.015,
    gridConnectionAnnual: 50000
  });

  const [assumptions, setAssumptions] = useState<RoiAssumptions>({
    gridTariff: 0.22,
    demandChargePerKw: 120,
    demandGrowthRate: 0.01,
    gridTariffEscalation: 0.02,
    discountRate: 0.08,
    projectYears: 10
  });

  const [sizingRecommendation, setSizingRecommendation] = useState<SizingRecommendation | null>(null);

  // Generate sizing recommendation from Monitor simulation KPIs (not from year analysis)
  useEffect(() => {
    // Only generate if simulation has run (we have records) and there's actual demand
    if (!simulationRecords.length || kpis.totalDemandKWh < 1) {
      setSizingRecommendation(null);
      return;
    }

    try {
      const economics = getDefaultBessEconomics();
      const powerKw = energyConfig.bess.maxPower || 1500; // Default 1.5 MW if not set
      const currentCapacityKWh = energyConfig.bess.capacity;

      // Calculate Base Size: minimum energy needed to cover unmet demand
      // If there's unmet demand, we need at least: current + unmet (with headroom)
      const unmetKWh = kpis.unmetDemandKWh || 0;
      const baseEnergyKWh = unmetKWh > 0
        ? currentCapacityKWh + (unmetKWh * 1.2) // Need current + unmet + 20% headroom
        : currentCapacityKWh; // If no unmet, current is sufficient as base

      // Generate candidate sizes to evaluate: from 0 to 2x the estimated requirement
      const maxSize = Math.max(baseEnergyKWh * 2, currentCapacityKWh * 2, 100000);
      const candidateSizes = [
        0,
        currentCapacityKWh * 0.5,
        currentCapacityKWh,
        baseEnergyKWh,
        baseEnergyKWh * 1.2,
        baseEnergyKWh * 1.5,
        Math.min(maxSize, 150000)
      ].filter(s => s >= 0).sort((a, b) => a - b);

      // Remove duplicates
      const uniqueSizes = Array.from(new Set(candidateSizes.map(s => Math.round(s))));

      // Create candidates with estimated KPIs for each size
      // Note: This is an approximation - ideally we'd run simulation for each size
      const candidates: SizingCandidateResult[] = uniqueSizes.map(energyKWh => {
        // Estimate unmet demand reduction based on size increase
        const sizeRatio = currentCapacityKWh > 0 ? energyKWh / currentCapacityKWh : 1;
        const estimatedUnmet = energyKWh >= baseEnergyKWh
          ? 0 // Assume no unmet if size >= base
          : unmetKWh * Math.max(0, 1 - (sizeRatio - 0.5)); // Linear reduction approximation

        const capex = computeCapex(powerKw, energyKWh, economics);
        const throughputEstimate = kpis.bessThroughputKWh * sizeRatio;

        const annualCost = {
          gridCost: kpis.totalCost * (1 - 0.1 * Math.min(sizeRatio - 1, 1)), // Slight grid cost reduction with larger BESS
          wearCost: (throughputEstimate / 1000) * economics.wearCostPerMwh,
          unmetPenalty: estimatedUnmet * economics.unmetDemandPenaltyPerKwh,
          opex: capex * economics.opexPercentOfCapex + economics.fixedOpexAnnual,
          curtailmentCost: 0,
          totalAnnualCost: 0
        };
        annualCost.totalAnnualCost = annualCost.gridCost + annualCost.wearCost +
          annualCost.unmetPenalty + annualCost.opex;

        // Calculate NPV: savings vs baseline (no BESS) over project lifetime
        const baselineAnnualCost = kpis.totalCost + unmetKWh * economics.unmetDemandPenaltyPerKwh;
        const annualSavings = baselineAnnualCost - annualCost.totalAnnualCost;

        // Simple NPV calculation
        const discountRate = assumptions.discountRate;
        const years = assumptions.projectYears;
        let npv = -capex; // Initial investment
        for (let y = 1; y <= years; y++) {
          npv += annualSavings / Math.pow(1 + discountRate, y);
        }

        return {
          powerKw,
          energyKWh,
          durationHours: powerKw > 0 ? energyKWh / powerKw : 0,
          engineeringKPIs: {
            unmetDemandKWh: estimatedUnmet,
            peakUnmetKw: estimatedUnmet > 0 ? (kpis.maxGapAboveGridLimitKw || 0) : 0,
            hoursWithShortage: estimatedUnmet > 0 ? (kpis.slotsWithShortage || 0) * 0.25 : 0,
            renewableSpilledKWh: (kpis.totalRenewableCurtailedKWh || 0) * Math.max(0, 1 - sizeRatio * 0.3),
            renewableUsedKWh: (kpis.totalRenewableEnergyKWh || 0) * Math.min(1, sizeRatio),
            peakGridImportKw: kpis.peakGridDemandKw * Math.max(0.5, 1 - sizeRatio * 0.2),
            gridEnergyKWh: kpis.totalGridEnergyKWh || 0,
            bessThroughputKWh: throughputEstimate,
            bessCycles: kpis.bessCyclesEstimated * sizeRatio,
            peakGapKw: estimatedUnmet > 0 ? (kpis.maxGapAboveGridLimitKw || 0) : 0
          },
          capex,
          annualCost,
          annualSavingsVsBaseline: annualSavings,
          paybackYears: annualSavings > 0 ? capex / annualSavings : null,
          npv,
          isFeasible: estimatedUnmet < 1,
          feasibilityReason: estimatedUnmet >= 1
            ? `Estimated unmet demand: ${estimatedUnmet.toFixed(0)} kWh`
            : undefined
        };
      });

      // Find best NPV candidate
      const sortedByNpv = [...candidates].sort((a, b) => b.npv - a.npv);
      const bestNpvCandidate = sortedByNpv[0] || candidates[0];
      const maxNpv = bestNpvCandidate?.npv || 0;

      // Find 95% plateau - smallest size that achieves 95% of max NPV
      const npv95threshold = maxNpv * 0.95;
      const plateauCandidate = candidates
        .filter(c => c.npv >= npv95threshold && c.isFeasible)
        .sort((a, b) => a.energyKWh - b.energyKWh)[0]
        || bestNpvCandidate;

      // Find base size candidate (first feasible one)
      const baseCandidate = candidates
        .filter(c => c.isFeasible)
        .sort((a, b) => a.energyKWh - b.energyKWh)[0]
        || candidates.find(c => c.energyKWh >= baseEnergyKWh)
        || candidates[candidates.length - 1];

      // Create recommendation
      const recommendation: SizingRecommendation = {
        baseSizePowerKw: powerKw,
        baseSizeKWh: baseCandidate?.energyKWh || baseEnergyKWh,
        baseSizeReason: unmetKWh > 0
          ? `Minimum size to eliminate ${unmetKWh.toFixed(0)} kWh unmet demand`
          : `Current size meets reliability requirements`,
        optimizedSizePowerKw: powerKw,
        optimizedSizeKWh: bestNpvCandidate?.energyKWh || baseEnergyKWh,
        optimizedSizeReason: `Maximizes NPV at £${(bestNpvCandidate?.npv || 0).toLocaleString()}`,
        plateauSizePowerKw: powerKw,
        plateauSizeKWh: plateauCandidate?.energyKWh || baseEnergyKWh,
        plateauSizeReason: `Achieves 95% of max NPV with smaller investment`,
        expectedAnnualCost: plateauCandidate?.annualCost.totalAnnualCost || 0,
        expectedNpv: plateauCandidate?.npv || 0,
        expectedPaybackYears: plateauCandidate?.paybackYears || null,
        allCandidates: candidates.sort((a, b) => a.energyKWh - b.energyKWh)
      };

      setSizingRecommendation(recommendation);
    } catch (err) {
      console.error('Failed to generate sizing recommendation:', err);
      setSizingRecommendation(null);
    }
  }, [simulationRecords, kpis, energyConfig, assumptions.discountRate, assumptions.projectYears]);

  /* Removed serverRecommendation memo - unused */

  const activeRecommendation = sizingRecommendation;

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* Primary: Sizing Dashboard (when available) */}
      {activeRecommendation ? (
        <SizingDashboard
          recommendation={activeRecommendation}
          baselineCost={kpis.totalCost}
          discountRate={assumptions.discountRate}
          projectYears={assumptions.projectYears}
          economics={getDefaultBessEconomics()}
          onCandidateSelect={(candidate) => {
            // No-op or handle selection if needed, but local state was unused.
          }}
          getTimelineForCandidate={(candidate) => {
            // We no longer have yearResults (local simulation), so just return recent history
            return simulationRecords.slice(-96 * 7);
          }}
          // Configuration State
          kpis={kpis}
          energyConfig={energyConfig}
          capexRates={capexRates}
          onCapexRatesChange={setCapexRates}
          opexRates={opexRates}
          onOpexRatesChange={setOpexRates}
          assumptions={assumptions}
          onAssumptionsChange={setAssumptions}
        />
      ) : (
        /* No sizing data - show prompt to run simulation */
        <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-8 text-center">
          <Target className="w-12 h-12 text-slate-500 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-white mb-2">No Sizing Analysis Available</h3>
          <p className="text-slate-400 mb-4">
            Run a simulation in the <strong>Monitor</strong> tab first to generate sizing recommendations based on your vessel schedule and energy configuration.
          </p>
        </div>
      )}
    </div>
  );
};

export default RoiCalculator;
