/**
 * BESS Sizing API
 * 
 * Endpoints for BESS size optimization and year simulations.
 */

import { apiPost } from './client';
import { EnergyConfig, KPI, RoiAssumptions, RoiCapexRates, RoiOpexRates, RoiResult, BessEconomicsConfig } from '../../types';

// =====================================================================
// Request Types
// =====================================================================

export interface BessScanRequest {
    vessels: any[];
    energy_config: any;
    optimizer_config: any;
    sizes_to_try: number[];
    dataset_timeseries?: any[];
    capex_rates?: any;
    opex_rates?: any;
    assumptions?: any;
}

export interface YearSimulationRequest {
    vessels: any[];
    energy_config: any;
    optimizer_config: any;
    bess_sizes: number[];
    timeseries?: any[];
    sampleSlots?: number;
}

// =====================================================================
// API Functions
// =====================================================================

/**
 * Run BESS sizing scan - evaluates multiple battery sizes.
 */
export async function runBessScan(request: BessScanRequest): Promise<BessScanResponse> {
    return apiPost<BessScanResponse>('/api/bess_scan', request);
}

// Response Types
export interface BessScanResult {
    sizeKWh: number;
    kpis: any;
    roi: any;
    recordsSample?: any[];
}

export interface BessScanResponse {
    recommendedSizeKWh: number;
    recommendedReason?: string;
    results: BessScanResult[];
}



// =====================================================================
// ROI Computation (Client-side for UI display)
// =====================================================================



function computeLocalCapex(energyConfig: EnergyConfig, rates: RoiCapexRates) {
    const solarCapex = energyConfig.solar.capacity * rates.solarPerMw;
    const windCapex = energyConfig.wind.capacity * rates.windPerMw;
    const bessCapex = energyConfig.bess.capacity * rates.bessPerKwh;
    const gridUpgradeCapex = Math.max(
        0,
        energyConfig.grid.capacity * 1000 - (energyConfig.grid.capacityProfile ? Math.min(...energyConfig.grid.capacityProfile) * energyConfig.grid.capacity * 1000 : energyConfig.grid.capacity * 1000)
    ) * rates.gridUpgradePerKw;
    return {
        solarCapex,
        windCapex,
        bessCapex,
        gridUpgradeCapex,
        totalCapex: solarCapex + windCapex + bessCapex + gridUpgradeCapex + rates.installationOverhead
    };
}

function computeAnnualOpex(
    capexBreakdown: ReturnType<typeof computeLocalCapex>,
    energyConfig: EnergyConfig,
    opex: RoiOpexRates
) {
    const solarOpex = capexBreakdown.solarCapex * opex.solarOpexPercent;
    const windOpex = capexBreakdown.windCapex * opex.windOpexPercent;
    const bessOpex = capexBreakdown.bessCapex * opex.bessOpexPercent;
    return solarOpex + windOpex + bessOpex + opex.gridConnectionAnnual;
}

/**
 * Compute ROI metrics for a BESS scenario.
 */
export function computeRoiForBessScenario(
    kpis: KPI,
    energyConfig: EnergyConfig,
    capexRates: RoiCapexRates,
    opexRates: RoiOpexRates,
    assumptions: RoiAssumptions
): RoiResult {
    const capex = computeLocalCapex(energyConfig, capexRates);
    const annualOpex = computeAnnualOpex(capex, energyConfig, opexRates);

    const baselineGridEnergyKWh =
        kpis.baselineGridEnergyKWh ?? Math.max(0, kpis.totalDemandKWh - kpis.totalRenewableEnergyKWh);
    const baselineEnergyCost = baselineGridEnergyKWh * assumptions.gridTariff;
    const scenarioEnergyCost = kpis.totalCost;

    const energySavings = Math.max(0, baselineEnergyCost - scenarioEnergyCost);

    const baselinePeakKw =
        kpis.baselinePeakGridDemandKw ??
        assumptions.baselinePeakKw ??
        (energyConfig.grid.capacity * 1000);
    const peakReductionKw = Math.max(0, baselinePeakKw - kpis.peakGridDemandKw);
    const demandChargeSavings = peakReductionKw * assumptions.demandChargePerKw;

    const grossSavingsYear1 = energySavings + demandChargeSavings;
    const annualSavingsYear1 = grossSavingsYear1 - annualOpex;

    const discountRate = assumptions.discountRate || 0.08;
    const projectYears = Math.max(1, assumptions.projectYears || 10);

    let npv = -capex.totalCapex;
    let cumulativeCash = -capex.totalCapex;
    let paybackYears: number | null = null;

    for (let year = 1; year <= projectYears; year++) {
        const growthFactor = Math.pow(
            1 + (assumptions.gridTariffEscalation ?? 0) + (assumptions.demandGrowthRate ?? 0),
            year - 1
        );
        const netCashFlow = (grossSavingsYear1 * growthFactor) - annualOpex;
        cumulativeCash += netCashFlow;
        npv += netCashFlow / Math.pow(1 + discountRate, year);

        if (paybackYears === null && cumulativeCash >= 0) {
            const prevCumulative = cumulativeCash - netCashFlow;
            const fraction = netCashFlow === 0 ? 0 : (0 - prevCumulative) / netCashFlow;
            paybackYears = Math.max(0, (year - 1) + fraction);
        }
    }

    const unmetDemandRisk = kpis.totalDemandKWh
        ? Math.min(1, kpis.unmetDemandKWh / kpis.totalDemandKWh)
        : 0;

    const bessUtilisation = kpis.bessUtilisationPercent ?? (
        energyConfig.bess.capacity
            ? Math.min(100, (kpis.bessThroughputKWh / (energyConfig.bess.capacity * projectYears)) * 100)
            : 0
    );

    return {
        totalCapex: capex.totalCapex,
        annualSavingsYear1,
        paybackYears,
        npv,
        peakGridReductionKw: peakReductionKw,
        unmetDemandRisk,
        bessUtilisation
    };
}

/**
 * Compute CAPEX for a BESS size.
 * CAPEX(P,E) = capexPerKw * P + capexPerKwh * E + installationOverhead
 */
export function computeCapex(
    powerKw: number,
    energyKWh: number,
    economics: BessEconomicsConfig
): number {
    return (
        economics.capexPerKw * powerKw +
        economics.capexPerKwh * energyKWh +
        economics.installationOverhead
    );
}

/**
 * Compute NPV over project lifetime.
 * 
 * NPV = -CAPEX + Σ (Savings_annual / (1+r)^y)
 */
export function computeNPV(
    capex: number,
    annualSavings: number,
    discountRate: number,
    projectYears: number
): number {
    let npv = -capex;
    for (let y = 1; y <= projectYears; y++) {
        npv += annualSavings / Math.pow(1 + discountRate, y);
    }
    return npv;
}
