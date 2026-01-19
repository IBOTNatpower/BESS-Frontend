

export interface Vessel {
  id: number;
  name: string;
  type: 'Container' | 'Tanker' | 'Ferry' | 'Cruise' | 'Tug' | 'RoRo' | 'Bulk' | 'General Cargo' | 'Reefer';
  arrivalSlot: number;
  departureSlot: number;
  energyRequired: number;
  maxChargeRate: number;
  priority: number;
  status: 'scheduled' | 'docked' | 'charging' | 'departed';
  energyDelivered: number;
  chargingRate: number;
  requestedColdKw?: number; // expected cold ironing demand in kW for this slot
  allocatedColdKw?: number; // how much cold ironing was allocated in kW
  color: string;
  urgencyIndex?: number;
  isCritical?: boolean;
  throttlingReason?: string;
  rowPosition?: number;
  coldIroningMode?: 'both' | 'coldIroningOnly';
  powerSupplyConnection?: number; // kW, for cold ironing
  propulsionEnergy?: number; // kWh, for propulsion when in 'both' mode
}

export interface EnergyConfig {
  timeStepDurationMinutes?: number;
  grid: {
    capacity: number;
    costPerMWh: number;
    priceProfile?: number[];
    capacityProfile?: number[];
  };
  solar: {
    capacity: number;
    efficiency: number;
    customProfile?: number[];
    lcoe?: number; // Levelized Cost of Energy (£/MWh) - derived from CAPEX/OPEX
  };
  wind: {
    capacity: number;
    efficiency: number;
    profileSeed: number;
    customProfile?: number[];
    lcoe?: number; // Levelized Cost of Energy (£/MWh) - derived from CAPEX/OPEX
  };
  bess: {
    capacity: number;
    maxPower: number;
    initialSoc: number;
    minSoc: number;
    efficiency: number;
    cycleLife: number;
    replacementCost: number;
    calendarFade?: number;
    rampRatePercent?: number;    // % of max power per minute (default: 10 = reach full power in 10 min)
  };
}

export interface OptimizerConfig {
  enabled: boolean;
  objective: 'cost' | 'green' | 'balanced';
  algorithm?: 'heuristic' | 'milp' | 'mpc';
  gridPeakLimit: number;
  enforceColdMin?: boolean; // whether optimizer should treat cold ironing as a hard per-slot min
  // SOC Reserve Rule Configuration
  socReserveLookaheadHours?: number;  // Lookahead window for reserve calculation (2, 6, or 12 hours)
  socReserveBuffer?: number;          // Buffer multiplier (e.g., 1.1 = 10% extra)
  socReserveEnabled?: boolean;        // Whether to enforce SOC reserve rule
  // Advanced Heuristic Features
  lookaheadHours?: number;            // Vessel schedule lookahead (default: 4)
  preChargeEnabled?: boolean;         // Pre-charge for upcoming vessel arrivals
  arbitrageAggression?: number;       // 0-1, how aggressive on price timing (default: 0.5)
}

export interface SimulationStepRecord {
  slot: number;
  time: string;
  totalDemand: number;
  totalRequested?: number; // kW requested by vessels (actual per-vessel request for this slot)
  totalAllocated?: number; // kW actually allocated and supplied for vessels
  solarUsed: number;
  windUsed: number;
  gridUsed: number;
  bessDischarge: number;
  bessCharge: number;
  bessSOC: number;
  bessSOH?: number;
  cost: number;
  renewablePercentage: number;
  unmetDemand: number;
  vessels?: Vessel[];
  solarAvailable?: number;
  windAvailable?: number;
  renewableCurtailed?: number;
  coldThrottledCount?: number; // number of vessels in this slot that had cold ironing throttled
  enforceColdMinFailed?: boolean; // Whether attempt to enforce cold min failed this slot (not enough supply)
  // Value breakdown fields (for understanding BESS contribution)
  gridPrice?: number; // £/MWh price at this slot
  bessDischargeForPeakShaving?: number; // kW discharged to stay under grid limit
  bessDischargeForArbitrage?: number; // kW discharged during high-price periods (above peak shaving)
  bessChargeForArbitrage?: number; // kW charged during low-price periods
  // Shortage diagnosis fields
  gapAboveGridLimit?: number; // kW: max(0, Requested - GridLimit) - how much demand exceeds grid capacity
  shortageReason?: 'none' | 'grid_capped_mw_insufficient' | 'soc_empty_mwh_insufficient' | 'strategy_no_charge' | 'combined';
}

export interface KPI {
  totalCost: number;
  avgRenewablePercentage: number;
  peakGridDemandKw: number;
  totalGridEnergyKWh: number;
  totalRenewableEnergyKWh: number;
  totalDemandKWh: number;
  unmetDemandKWh: number;
  bessThroughputKWh: number;
  bessCyclesEstimated: number;
  totalRenewableCurtailedKWh?: number;
  baselineTotalCost?: number;
  baselineGridEnergyKWh?: number;
  baselinePeakGridDemandKw?: number;
  bessUtilisationPercent?: number;
  // Sizing KPIs
  avgPowerDemandKw?: number; // P_avg = totalDemandKWh / T
  bessRequiredPowerKw?: number; // P_bess = P_peak - P_avg
  bessRequiredEnergyKWh?: number; // E_bess = P_bess * T (T = total hours considered)
  bessPeakReductionPercent?: number; // (P_bess / P_peak) * 100
  // BESS utilisation & right-size KPIs (for runs where BESS exists)
  bessUsedMaxKw?: number; // Maximum BESS discharge observed (kW)
  bessTotalDischargedKWh?: number; // total discharged energy (kWh)
  bessTotalChargedKWh?: number; // total charged energy (kWh)
  bessSoCSwingKWh?: number; // observed SoC swing (kWh)
  bessEffectiveHours?: number; // H_eff = total discharged energy / P_rated
  suggestedBessPowerKw?: number; // suggested power rating (kW) based on utilisation
  suggestedBessEnergyKWh?: number; // suggested energy capacity (kWh) based on SoC swing & usage
  rightSizingRecommendation?: string;
  // Value breakdown KPIs
  peakShavingSavingsGBP?: number; // £ saved by avoiding peak demand charges
  arbitrageSavingsGBP?: number; // £ saved by price timing (charge low, discharge high)
  peakGapMaxKw?: number; // Maximum gap between demand and grid limit (defines required battery power)
  peakGapDurationHours?: number; // Total hours where demand exceeded grid limit
  bessDischargeForPeakShavingKWh?: number; // kWh discharged specifically for peak shaving
  bessDischargeForArbitrageKWh?: number; // kWh discharged specifically for arbitrage
  // Proper sizing KPIs (from simulation data)
  maxGapAboveGridLimitKw?: number; // P_suggested = max(Requested - GridLimit) - required BESS power
  worstPeakWindowKWh?: number; // E_suggested = largest continuous peak window energy - required BESS energy
  // Shortage diagnosis counts
  slotsWithShortage?: number; // Number of slots where Deficit > 0
  shortageByGridCappedMw?: number; // Slots where grid capped + MW insufficient
  shortageBySOCEmpty?: number; // Slots where SOC empty + MWh insufficient
  shortageByStrategyNoCharge?: number; // Slots where could have charged but didn't (strategy)
}

export interface SlotResourceOverrides {
  solarKw?: number;
  windKw?: number;
  gridCapacityKw?: number;
  gridPricePerMWh?: number;
}

export interface YearTimeseriesPoint {
  step: number;
  solarGenerationKw: number;
  windGenerationKw: number;
  totalRenewableKw: number;
  gridPricePerMWh: number;
  gridCapacityKw: number;
  datetime?: string;
  date?: string;
  time?: string;
}

export interface FullYearDataset {
  vessels: Vessel[];
  timeseries: YearTimeseriesPoint[];
  energyConfig: EnergyConfig;
}

export interface BessScenarioResult {
  sizeKWh: number;
  kpis: KPI;
  recordsSample: SimulationStepRecord[];
}

export interface RoiCapexRates {
  solarPerMw: number;
  windPerMw: number;
  bessPerKwh: number;
  gridUpgradePerKw: number;
  installationOverhead: number;
}

export interface RoiOpexRates {
  solarOpexPercent: number;
  windOpexPercent: number;
  bessOpexPercent: number;
  gridConnectionAnnual: number;
}

export interface RoiAssumptions {
  gridTariff: number;
  demandChargePerKw: number;
  demandGrowthRate: number;
  gridTariffEscalation: number;
  discountRate: number;
  projectYears: number;
  baselinePeakKw?: number;
}

export interface RoiResult {
  totalCapex: number;
  annualSavingsYear1: number;
  paybackYears: number | null;
  npv: number;
  peakGridReductionKw: number;
  unmetDemandRisk: number;
  bessUtilisation: number;
}

// =========================================================================
// BESS Optimization Framework Types (Economic Model)
// =========================================================================

/**
 * Economic configuration for BESS sizing optimization.
 * All monetary values in £.
 */
export interface BessEconomicsConfig {
  // CAPEX model: CAPEX(P,E) = capexPerKw * P + capexPerKwh * E + installationOverhead
  capexPerKwh: number;          // £/kWh (battery cells, racks)
  capexPerKw: number;           // £/kW (inverter, transformer, switchgear)
  installationOverhead: number; // £ fixed cost (BOS)

  // OPEX model
  opexPercentOfCapex: number;   // % per year (e.g., 0.015 = 1.5%)
  fixedOpexAnnual: number;      // £/year fixed

  // Wear/degradation cost
  wearCostPerMwh: number;       // £/MWh throughput

  // Reliability penalties (revenue loss per unmet demand)
  unmetDemandPenaltyPerKwh: number;  // £/kWh unmet
  unmetPeakPenaltyPerKw?: number;    // £/kW max unmet (optional)
  shortagePenaltyPerHour?: number;   // £/hour of shortage (optional)

  // Curtailment cost (optional)
  curtailmentCostPerMwh?: number;    // £/MWh spilled renewable
}

/**
 * Get default economic configuration with sensible industry values.
 */
export const getDefaultBessEconomics = (): BessEconomicsConfig => ({
  capexPerKwh: 280,            // £280/kWh energy component
  capexPerKw: 100,             // £100/kW power component
  installationOverhead: 50000, // £50k fixed (BOS, commissioning)
  opexPercentOfCapex: 0.015,   // 1.5% of CAPEX per year
  fixedOpexAnnual: 10000,      // £10k/year fixed O&M
  wearCostPerMwh: 8,           // £8/MWh throughput
  unmetDemandPenaltyPerKwh: 500, // £500/kWh (high to enforce reliability)
  unmetPeakPenaltyPerKw: 50,   // £50/kW max unmet
  shortagePenaltyPerHour: 100, // £100/hour of shortage
  curtailmentCostPerMwh: 0,    // £0 by default (spilling is free)
});

/**
 * Scenario weight for multi-scenario optimization.
 */
export interface ScenarioWeight {
  scenarioId: string;
  weight: number;       // 0-1, sum should = 1
  description?: string;
}

/**
 * Engineering KPIs computed from a simulation run.
 * These are the raw metrics before economic conversion.
 */
export interface EngineeringKPIs {
  // Unmet demand
  unmetDemandKWh: number;       // U = Σ max(0, req - alloc) * dt
  peakUnmetKw: number;          // U_max = max(req - alloc)
  hoursWithShortage: number;    // H_short = Σ 1[req > alloc] * dt

  // Grid
  peakGridImportKw: number;     // G_peak = max(grid_kW)
  gridEnergyKWh: number;        // G_kWh = Σ grid_kW * dt

  // Battery
  bessThroughputKWh: number;    // T = Σ (charge + discharge) * dt
  bessCycles: number;           // N ≈ T / (2 * E)

  // Renewables
  renewableUsedKWh: number;     // R_used
  renewableSpilledKWh: number;  // R_spill

  // Derived
  peakGapKw: number;            // max(0, req - grid_limit) for sizing
}

/**
 * Annual cost breakdown from one simulation scenario.
 */
export interface AnnualCostBreakdown {
  gridCost: number;             // C_grid = Σ grid * price
  wearCost: number;             // C_wear = (T/1000) * wear_£/MWh
  unmetPenalty: number;         // C_unmet = U * penalty
  opex: number;                 // OPEX(P,E)
  curtailmentCost: number;      // C_spill = spill * curtailment_cost
  totalAnnualCost: number;      // Sum of above
}

/**
 * Result for a single BESS size candidate.
 */
export interface SizingCandidateResult {
  powerKw: number;              // P (inverter size)
  energyKWh: number;            // E (battery capacity)
  durationHours: number;        // E / P

  // Engineering KPIs
  engineeringKPIs: EngineeringKPIs;

  // Economics
  capex: number;
  annualCost: AnnualCostBreakdown;
  annualSavingsVsBaseline: number;
  paybackYears: number | null;
  npv: number;

  // Feasibility
  isFeasible: boolean;          // Meets constraints?
  feasibilityReason?: string;
}

/**
 * Final sizing recommendation with base and optimized sizes.
 */
export interface SizingRecommendation {
  // Base size = engineering minimum (smallest that meets reliability)
  baseSizeKWh: number;
  baseSizePowerKw: number;
  baseSizeReason: string;

  // Optimized size = economic optimum (best NPV)
  optimizedSizeKWh: number;
  optimizedSizePowerKw: number;
  optimizedSizeReason: string;

  // Plateau recommended = smallest within 95% of best NPV
  plateauSizeKWh: number;
  plateauSizePowerKw: number;
  plateauSizeReason: string;

  // Expected values (for optimized size)
  expectedAnnualCost: number;
  expectedNpv: number;
  expectedPaybackYears: number | null;

  // All candidates for graphs
  allCandidates: SizingCandidateResult[];
}

export interface Scenario {
  id: number;
  name: string;
  description?: string;
  created_at: string;
  updated_at?: string;
  energy_config: EnergyConfig;
  optimizer_config?: OptimizerConfig;
  vessels: Vessel[];
}