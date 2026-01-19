/**
 * SizingDashboard.tsx
 * 
 * Decision-led BESS sizing dashboard with:
 * - Decision Summary Card (base/best/plateau sizes)
 * - Interactive size selector linking all charts
 * - 10 visualization charts across 3 levels
 * - Unmet penalty sensitivity slider
 * - Feasibility indicators (✅⚠️❌)
 */

import React, { useState, useMemo, useCallback } from 'react';
import {
    ResponsiveContainer,
    ComposedChart,
    AreaChart,
    LineChart,
    BarChart,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend,
    Area,
    Line,
    Bar,
    ReferenceLine,
    ReferenceDot,
    Scatter,
    ScatterChart,
    ZAxis
} from 'recharts';
import {
    Target,
    CheckCircle2,
    AlertTriangle,
    XCircle,
    TrendingUp,
    Battery,
    Zap,

    Info,
    ChevronDown,
    Settings2,
    DollarSign,
    Calculator,

    Battery as BatteryIcon
} from 'lucide-react';
import {
    SizingCandidateResult,
    SizingRecommendation,
    SimulationStepRecord,
    BessEconomicsConfig,
    getDefaultBessEconomics,
    KPI,
    EnergyConfig,
    RoiCapexRates,
    RoiOpexRates,
    RoiAssumptions
} from '../types';
import { computeNPV } from '../services/api';

// =========================================================================
// Types
// =========================================================================

interface SizingDashboardProps {
    recommendation: SizingRecommendation;
    baselineCost: number;
    discountRate?: number;
    projectYears?: number;
    economics?: BessEconomicsConfig;
    gridLimitMw?: number;
    kpis?: KPI;
    energyConfig?: EnergyConfig;
    capexRates?: RoiCapexRates;
    onCapexRatesChange?: (rates: RoiCapexRates) => void;
    opexRates?: RoiOpexRates;
    onOpexRatesChange?: (rates: RoiOpexRates) => void;
    assumptions?: RoiAssumptions;
    onAssumptionsChange?: (assumptions: RoiAssumptions) => void;
    onCandidateSelect?: (candidate: SizingCandidateResult) => void;
    getTimelineForCandidate?: (candidate: SizingCandidateResult) => SimulationStepRecord[];
}

interface ParetoPoint {
    energyMWh: number;
    unmetMWh: number;
    totalAnnualCost: number;
    isFeasible: boolean;
    powerMW: number;
    label: string;
}

// =========================================================================
// Utility Functions
// =========================================================================

const formatCurrency = (value: number, decimals = 0): string =>
    `£${value.toLocaleString('en-GB', { maximumFractionDigits: decimals })}`;

const formatNumber = (value: number, decimals = 1): string =>
    value.toLocaleString('en-GB', { maximumFractionDigits: decimals });

const kwhToMwh = (kwh: number): number => kwh / 1000;
const kwToMw = (kw: number): number => kw / 1000;

function getFeasibilityIcon(candidate: SizingCandidateResult): '✅' | '⚠️' | '❌' {
    if (candidate.isFeasible && candidate.engineeringKPIs.unmetDemandKWh < 1) {
        return '✅';
    }
    if (candidate.isFeasible) {
        return '⚠️';
    }
    return '❌';
}

function getFeasibilityColor(candidate: SizingCandidateResult): string {
    const icon = getFeasibilityIcon(candidate);
    if (icon === '✅') return '#22c55e';
    if (icon === '⚠️') return '#f59e0b';
    return '#ef4444';
}

// =========================================================================
// Decision Summary Card
// =========================================================================

interface DecisionSummaryProps {
    recommendation: SizingRecommendation;
    selectedCandidate: SizingCandidateResult | null;
}

const DecisionSummaryCard: React.FC<DecisionSummaryProps> = ({
    recommendation,
    selectedCandidate
}) => {
    const sizes = [
        {
            label: 'Base Size',
            sublabel: 'Reliability Minimum',
            powerMW: kwToMw(recommendation.baseSizePowerKw),
            energyMWh: kwhToMwh(recommendation.baseSizeKWh),
            reason: recommendation.baseSizeReason,
            color: 'border-amber-500/30 bg-amber-500/10',
            textColor: 'text-amber-400'
        },
        {
            label: 'Best NPV',
            sublabel: 'Profit Optimal',
            powerMW: kwToMw(recommendation.optimizedSizePowerKw),
            energyMWh: kwhToMwh(recommendation.optimizedSizeKWh),
            reason: recommendation.optimizedSizeReason,
            color: 'border-green-500/30 bg-green-500/10',
            textColor: 'text-green-400'
        },
        {
            label: 'Recommended',
            sublabel: '95% Plateau',
            powerMW: kwToMw(recommendation.plateauSizePowerKw),
            energyMWh: kwhToMwh(recommendation.plateauSizeKWh),
            reason: recommendation.plateauSizeReason,
            color: 'border-indigo-500/30 bg-indigo-500/10',
            textColor: 'text-indigo-400',
            highlight: true
        }
    ];

    const selectedKPIs = selectedCandidate?.engineeringKPIs;

    return (
        <div className="bg-gradient-to-br from-slate-900/80 to-slate-800/60 backdrop-blur border border-slate-700/50 rounded-xl p-6 shadow-xl">
            <div className="flex items-center gap-3 mb-6">
                <div className="p-2 bg-indigo-500/20 rounded-lg">
                    <Target className="w-6 h-6 text-indigo-400" />
                </div>
                <div>
                    <h2 className="text-xl font-bold text-white">BESS Sizing Recommendation</h2>
                    <p className="text-sm text-slate-400">Based on economic optimization with reliability constraints</p>
                </div>
            </div>

            {/* Three Size Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                {sizes.map((size, idx) => (
                    <div
                        key={idx}
                        className={`p-4 rounded-lg border ${size.color} ${size.highlight ? 'ring-2 ring-indigo-500/50' : ''}`}
                    >
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-xs uppercase text-slate-400 font-semibold">{size.label}</span>
                            {size.highlight && <CheckCircle2 className="w-4 h-4 text-indigo-400" />}
                        </div>
                        <div className={`text-2xl font-bold ${size.textColor}`}>
                            {formatNumber(size.powerMW, 2)} MW / {formatNumber(size.energyMWh, 1)} MWh
                        </div>
                        <div className="text-xs text-slate-500 mt-1">{size.sublabel}</div>
                    </div>
                ))}
            </div>

            {/* Key KPIs for Selected/Recommended */}
            {selectedKPIs && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                    <div className="bg-slate-800/50 p-3 rounded-lg">
                        <div className="text-xs text-slate-400">Unmet Demand</div>
                        <div className={`text-lg font-bold ${selectedKPIs.unmetDemandKWh < 1 ? 'text-green-400' : 'text-red-400'}`}>
                            {formatNumber(kwhToMwh(selectedKPIs.unmetDemandKWh), 2)} MWh
                        </div>
                    </div>
                    <div className="bg-slate-800/50 p-3 rounded-lg">
                        <div className="text-xs text-slate-400">Peak Grid</div>
                        <div className="text-lg font-bold text-white">
                            {formatNumber(kwToMw(selectedKPIs.peakGridImportKw), 2)} MW
                        </div>
                    </div>
                    <div className="bg-slate-800/50 p-3 rounded-lg">
                        <div className="text-xs text-slate-400">RE Spill</div>
                        <div className="text-lg font-bold text-cyan-400">
                            {formatNumber(kwhToMwh(selectedKPIs.renewableSpilledKWh), 1)} MWh
                        </div>
                    </div>
                    <div className="bg-slate-800/50 p-3 rounded-lg">
                        <div className="text-xs text-slate-400">Throughput</div>
                        <div className="text-lg font-bold text-purple-400">
                            {formatNumber(kwhToMwh(selectedKPIs.bessThroughputKWh), 1)} MWh
                        </div>
                    </div>
                </div>
            )}

            {/* Explanation Text */}
            <div className="flex items-start gap-2 p-3 bg-indigo-500/10 border border-indigo-500/20 rounded-lg">
                <Info className="w-4 h-4 text-indigo-400 mt-0.5 flex-shrink-0" />
                <p className="text-sm text-slate-300">
                    <strong className="text-indigo-400">Recommended:</strong> {recommendation.plateauSizeReason}
                </p>
            </div>
        </div>
    );
};

// =========================================================================
// Size Selector
// =========================================================================

interface SizeSelectorProps {
    candidates: SizingCandidateResult[];
    selectedIndex: number;
    onSelect: (index: number) => void;
    unmetPenalty: number;
    onPenaltyChange: (penalty: number) => void;
}

const SizeSelector: React.FC<SizeSelectorProps> = ({
    candidates,
    selectedIndex,
    onSelect,
    unmetPenalty,
    onPenaltyChange
}) => {
    const selected = candidates[selectedIndex];

    return (
        <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-4 shadow-lg">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
                {/* Dropdown */}
                <div className="flex-1">
                    <label className="text-xs uppercase text-slate-400 font-semibold mb-1 block">
                        Select Candidate Size
                    </label>
                    <div className="relative">
                        <select
                            value={selectedIndex}
                            onChange={(e) => onSelect(parseInt(e.target.value))}
                            className="w-full bg-slate-800 border border-slate-600 rounded-lg px-4 py-2 text-white appearance-none cursor-pointer focus:ring-2 focus:ring-indigo-500"
                        >
                            {candidates.map((c, idx) => (
                                <option key={idx} value={idx}>
                                    {getFeasibilityIcon(c)} {formatNumber(kwToMw(c.powerKw), 2)} MW / {formatNumber(kwhToMwh(c.energyKWh), 1)} MWh
                                    {c.energyKWh > 0 ? ` (${c.durationHours}h)` : ' (Baseline)'}
                                </option>
                            ))}
                        </select>
                        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                    </div>
                </div>

                {/* Selected Info */}
                {selected && (
                    <div className="flex items-center gap-4">
                        <div className="text-center">
                            <div className="text-xs text-slate-400">NPV</div>
                            <div className={`text-lg font-bold ${selected.npv > 0 ? 'text-green-400' : 'text-red-400'}`}>
                                {formatCurrency(selected.npv)}
                            </div>
                        </div>
                        <div className="text-center">
                            <div className="text-xs text-slate-400">Payback</div>
                            <div className="text-lg font-bold text-white">
                                {selected.paybackYears ? `${selected.paybackYears.toFixed(1)}y` : 'N/A'}
                            </div>
                        </div>
                        <div className="text-center">
                            <div className="text-xs text-slate-400">Status</div>
                            <div className="text-2xl">{getFeasibilityIcon(selected)}</div>
                        </div>
                    </div>
                )}

                {/* Penalty Slider */}
                <div className="md:w-64">
                    <label className="text-xs uppercase text-slate-400 font-semibold mb-1 block">
                        Unmet Penalty (£/kWh)
                    </label>
                    <div className="flex items-center gap-2">
                        <input
                            type="range"
                            min={0}
                            max={2000}
                            step={50}
                            value={unmetPenalty}
                            onChange={(e) => onPenaltyChange(parseFloat(e.target.value))}
                            className="flex-1 accent-indigo-500"
                        />
                        <span className="text-white font-mono w-16 text-right">{formatNumber(unmetPenalty, 0)}</span>
                    </div>
                </div>
            </div>
        </div>
    );
};

// =========================================================================
// Chart Components
// =========================================================================

// NPV vs Size Chart (with clickable points and markers)
interface NpvChartProps {
    candidates: SizingCandidateResult[];
    selectedIndex: number;
    onSelect: (index: number) => void;
    recommendation: SizingRecommendation;
}

const NpvVsSizeChart: React.FC<NpvChartProps> = ({
    candidates,
    selectedIndex,
    onSelect,
    recommendation
}) => {
    const data = candidates.map((c, idx) => ({
        index: idx,
        energyMWh: kwhToMwh(c.energyKWh),
        npv: c.npv,
        feasibility: getFeasibilityIcon(c),
        color: getFeasibilityColor(c),
        isSelected: idx === selectedIndex,
        isBase: c.energyKWh === recommendation.baseSizeKWh,
        isOptimized: c.energyKWh === recommendation.optimizedSizeKWh,
        isPlateau: c.energyKWh === recommendation.plateauSizeKWh
    }));

    const maxNpv = Math.max(...candidates.map(c => c.npv));
    const plateauLine = maxNpv * 0.95;

    return (
        <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-5 shadow-lg">
            <h4 className="text-white font-semibold flex items-center gap-2 mb-4">
                <TrendingUp className="w-4 h-4 text-green-400" />
                NPV vs BESS Size
                <span className="text-xs text-slate-400 font-normal ml-2">(click points to select)</span>
            </h4>
            <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                        data={data}
                        onClick={(e) => {
                            if (e?.activeTooltipIndex !== undefined && e.activeTooltipIndex !== null && typeof e.activeTooltipIndex === 'number') {
                                onSelect(e.activeTooltipIndex);
                            }
                        }}
                    >
                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                        <XAxis
                            dataKey="energyMWh"
                            stroke="#94a3b8"
                            label={{ value: 'Energy (MWh)', position: 'bottom', fill: '#94a3b8', fontSize: 12 }}
                        />
                        <YAxis
                            stroke="#94a3b8"
                            tickFormatter={(v) => `£${(v / 1000).toFixed(0)}k`}
                            label={{ value: 'NPV (£)', angle: -90, position: 'insideLeft', fill: '#94a3b8', fontSize: 12 }}
                        />
                        <Tooltip
                            contentStyle={{
                                backgroundColor: '#0f172a',
                                border: '1px solid #334155',
                                borderRadius: '8px'
                            }}
                            formatter={(value: number, name: string) => [formatCurrency(value), 'NPV']}
                            labelFormatter={(label) => `${label} MWh`}
                        />
                        <ReferenceLine y={plateauLine} stroke="#6366f1" strokeDasharray="5 5" label={{ value: '95% NPV', fill: '#6366f1', fontSize: 10 }} />
                        <ReferenceLine y={0} stroke="#64748b" />
                        <Bar
                            dataKey="npv"
                            fill="#22c55e"
                            radius={[4, 4, 0, 0]}
                            cursor="pointer"
                        />
                        {/* Markers for special points */}
                        {data.filter(d => d.isBase).map(d => (
                            <ReferenceDot key="base" x={d.energyMWh} y={d.npv} r={8} fill="#f59e0b" stroke="#fff" />
                        ))}
                        {data.filter(d => d.isPlateau).map(d => (
                            <ReferenceDot key="plateau" x={d.energyMWh} y={d.npv} r={8} fill="#6366f1" stroke="#fff" />
                        ))}
                    </ComposedChart>
                </ResponsiveContainer>
            </div>
            {/* Legend */}
            <div className="flex items-center gap-4 mt-2 text-xs text-slate-400">
                <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-amber-500" /> Base</span>
                <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-green-500" /> Best NPV</span>
                <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-indigo-500" /> Plateau</span>
                <span className="flex items-center gap-1 ml-auto">✅ Feasible</span>
                <span className="flex items-center gap-1">⚠️ Borderline</span>
                <span className="flex items-center gap-1">❌ Infeasible</span>
            </div>
        </div>
    );
};

// Pareto Frontier Chart
interface ParetoChartProps {
    candidates: SizingCandidateResult[];
    selectedIndex: number;
}

const ParetoFrontierChart: React.FC<ParetoChartProps> = ({ candidates, selectedIndex }) => {
    const data: ParetoPoint[] = candidates.map(c => ({
        energyMWh: kwhToMwh(c.energyKWh),
        unmetMWh: kwhToMwh(c.engineeringKPIs.unmetDemandKWh),
        totalAnnualCost: c.annualCost.totalAnnualCost,
        isFeasible: c.isFeasible,
        powerMW: kwToMw(c.powerKw),
        label: `${formatNumber(kwToMw(c.powerKw), 1)} MW`
    }));

    return (
        <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-5 shadow-lg">
            <h4 className="text-white font-semibold flex items-center gap-2 mb-4">
                <Zap className="w-4 h-4 text-purple-400" />
                Pareto Frontier: Cost vs Reliability Trade-off
            </h4>
            <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ bottom: 20, left: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                        <XAxis
                            dataKey="unmetMWh"
                            type="number"
                            stroke="#94a3b8"
                            name="Unmet Demand"
                            label={{ value: 'Unmet Demand (MWh/year)', position: 'bottom', fill: '#94a3b8', fontSize: 12 }}
                        />
                        <YAxis
                            dataKey="totalAnnualCost"
                            type="number"
                            stroke="#94a3b8"
                            tickFormatter={(v) => `£${(v / 1000).toFixed(0)}k`}
                            label={{ value: 'Annual Cost (£)', angle: -90, position: 'insideLeft', fill: '#94a3b8', fontSize: 12 }}
                        />
                        <ZAxis dataKey="energyMWh" range={[50, 200]} />
                        <Tooltip
                            contentStyle={{
                                backgroundColor: '#0f172a',
                                border: '1px solid #334155',
                                borderRadius: '8px'
                            }}
                            formatter={(value: number, name: string) => {
                                if (name === 'totalAnnualCost') return [formatCurrency(value), 'Annual Cost'];
                                if (name === 'unmetMWh') return [`${formatNumber(value, 2)} MWh`, 'Unmet Demand'];
                                return [value, name];
                            }}
                        />
                        <Scatter
                            data={data}
                            fill="#6366f1"
                            shape={(props: any) => {
                                const { cx, cy, payload } = props;
                                const idx = candidates.findIndex(c => kwhToMwh(c.energyKWh) === payload.energyMWh);
                                const isSelected = idx === selectedIndex;
                                return (
                                    <circle
                                        cx={cx}
                                        cy={cy}
                                        r={isSelected ? 10 : 6}
                                        fill={payload.isFeasible ? '#22c55e' : '#ef4444'}
                                        stroke={isSelected ? '#fff' : 'none'}
                                        strokeWidth={2}
                                        opacity={payload.isFeasible ? 1 : 0.5}
                                    />
                                );
                            }}
                        />
                    </ScatterChart>
                </ResponsiveContainer>
            </div>
            <p className="text-xs text-slate-400 mt-2">
                Each point is a candidate size. Green = feasible, Red = infeasible. Trade-off: more reliability costs more.
            </p>
        </div>
    );
};

// Unmet Demand vs Size Chart
interface UnmetVsSizeChartProps {
    candidates: SizingCandidateResult[];
}

const UnmetVsSizeChart: React.FC<UnmetVsSizeChartProps> = ({ candidates }) => {
    // Group by power level for multi-line chart
    // Group by power level for multi-line chart (unused variable removed)

    const data = candidates.map(c => ({
        energyMWh: kwhToMwh(c.energyKWh),
        unmetMWh: kwhToMwh(c.engineeringKPIs.unmetDemandKWh),
        powerMW: kwToMw(c.powerKw)
    }));

    return (
        <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-5 shadow-lg">
            <h4 className="text-white font-semibold flex items-center gap-2 mb-4">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                Unmet Demand vs BESS Size
            </h4>
            <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                        <XAxis
                            dataKey="energyMWh"
                            stroke="#94a3b8"
                            label={{ value: 'Energy (MWh)', position: 'bottom', fill: '#94a3b8', fontSize: 12 }}
                        />
                        <YAxis
                            stroke="#94a3b8"
                            label={{ value: 'Unmet (MWh)', angle: -90, position: 'insideLeft', fill: '#94a3b8', fontSize: 12 }}
                        />
                        <Tooltip
                            contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: '8px' }}
                        />
                        <ReferenceLine y={0} stroke="#22c55e" strokeWidth={2} label={{ value: 'Target: 0', fill: '#22c55e', fontSize: 10 }} />
                        <Line
                            type="monotone"
                            dataKey="unmetMWh"
                            stroke="#f59e0b"
                            strokeWidth={2}
                            dot={{ fill: '#f59e0b', r: 4 }}
                            name="Unmet Demand"
                        />
                    </LineChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};

// Annual Cost Breakdown Chart (Stacked Bar)
interface CostBreakdownChartProps {
    candidates: SizingCandidateResult[];
    selectedIndex: number;
}

const CostBreakdownChart: React.FC<CostBreakdownChartProps> = ({ candidates, selectedIndex }) => {
    const data = candidates.map((c, idx) => ({
        label: c.energyKWh > 0 ? `${formatNumber(kwhToMwh(c.energyKWh), 0)}` : 'Base',
        gridCost: c.annualCost.gridCost / 1000,
        wearCost: c.annualCost.wearCost / 1000,
        unmetPenalty: c.annualCost.unmetPenalty / 1000,
        opex: c.annualCost.opex / 1000,
        isSelected: idx === selectedIndex
    }));

    return (
        <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-5 shadow-lg">
            <h4 className="text-white font-semibold flex items-center gap-2 mb-4">
                <Battery className="w-4 h-4 text-cyan-400" />
                Annual Cost Breakdown (£k/year)
            </h4>
            <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                        <XAxis dataKey="label" stroke="#94a3b8" />
                        <YAxis stroke="#94a3b8" tickFormatter={(v) => `£${v}k`} />
                        <Tooltip
                            contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: '8px' }}
                            formatter={(val: number) => [`£${val.toFixed(1)}k`, '']}
                        />
                        <Legend />
                        <Bar dataKey="gridCost" stackId="a" fill="#f43f5e" name="Grid" />
                        <Bar dataKey="wearCost" stackId="a" fill="#8b5cf6" name="Wear" />
                        <Bar dataKey="unmetPenalty" stackId="a" fill="#ef4444" name="Unmet" />
                        <Bar dataKey="opex" stackId="a" fill="#64748b" name="OPEX" radius={[4, 4, 0, 0]} />
                    </BarChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};

// Timeline Chart (Power Balance)
interface TimelineChartProps {
    records: SimulationStepRecord[];
    title: string;
}

const PowerBalanceChart: React.FC<TimelineChartProps> = ({ records, title }) => {
    const data = records.map(r => ({
        time: r.time,
        demandMW: kwToMw(r.totalAllocated ?? r.totalDemand),
        gridMW: kwToMw(r.gridUsed),
        bessMW: kwToMw(r.bessDischarge),
        renewableMW: kwToMw(r.solarUsed + r.windUsed),
        unmetMW: kwToMw(r.unmetDemand)
    }));

    return (
        <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-5 shadow-lg">
            <h4 className="text-white font-semibold mb-4">{title}</h4>
            <p className="text-xs text-slate-400 mb-2">Resolution: 15-min intervals</p>
            <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data}>
                        <defs>
                            <linearGradient id="renewable" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.8} />
                                <stop offset="95%" stopColor="#22d3ee" stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="grid" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.8} />
                                <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                            </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                        <XAxis dataKey="time" stroke="#94a3b8" tick={{ fontSize: 10 }} />
                        <YAxis stroke="#94a3b8" label={{ value: 'MW', angle: -90, position: 'insideLeft', fill: '#94a3b8' }} />
                        <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: '8px' }} />
                        <Legend />
                        <Area type="monotone" dataKey="renewableMW" stackId="1" stroke="#22d3ee" fill="url(#renewable)" name="Renewable" />
                        <Area type="monotone" dataKey="bessMW" stackId="1" stroke="#a855f7" fill="#a855f7" fillOpacity={0.6} name="BESS" />
                        <Area type="monotone" dataKey="gridMW" stackId="1" stroke="#f43f5e" fill="url(#grid)" name="Grid" />
                        {data.some(d => d.unmetMW > 0) && (
                            <Area type="monotone" dataKey="unmetMW" stroke="#ef4444" fill="#ef4444" fillOpacity={0.8} name="Unmet" />
                        )}
                        <Line type="monotone" dataKey="demandMW" stroke="#fff" strokeWidth={2} dot={false} name="Demand" />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};

// SOC + Price Chart (Dual Axis)
const SocPriceChart: React.FC<TimelineChartProps> = ({ records, title }) => {
    const data = records.map(r => ({
        time: r.time,
        socMWh: kwhToMwh(r.bessSOC),
        price: r.gridPrice ?? 0
    }));

    return (
        <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-5 shadow-lg">
            <h4 className="text-white font-semibold mb-4">{title}</h4>
            <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                        <XAxis dataKey="time" stroke="#94a3b8" tick={{ fontSize: 10 }} />
                        <YAxis yAxisId="left" stroke="#22d3ee" label={{ value: 'SOC (MWh)', angle: -90, position: 'insideLeft', fill: '#22d3ee' }} />
                        <YAxis yAxisId="right" orientation="right" stroke="#f59e0b" label={{ value: '£/MWh', angle: 90, position: 'insideRight', fill: '#f59e0b' }} />
                        <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: '8px' }} />
                        <Legend />
                        <Area yAxisId="left" type="monotone" dataKey="socMWh" stroke="#22d3ee" fill="#22d3ee" fillOpacity={0.3} name="SOC" />
                        <Line yAxisId="right" type="monotone" dataKey="price" stroke="#f59e0b" strokeWidth={2} dot={false} name="Price" />
                    </ComposedChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};

// Unmet Demand Timeline Chart (Binary clarity - when failures occurred)
const UnmetTimelineChart: React.FC<TimelineChartProps> = ({ records, title }) => {
    const data = records.map(r => ({
        time: r.time,
        unmetKW: r.unmetDemand || 0
    }));

    const hasUnmet = data.some(d => d.unmetKW > 0);

    return (
        <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-5 shadow-lg">
            <h4 className="text-white font-semibold mb-4 flex items-center gap-2">
                {title}
                {!hasUnmet && (
                    <span className="text-xs bg-green-500/20 text-green-400 px-2 py-0.5 rounded">✓ Zero unmet</span>
                )}
            </h4>
            <p className="text-xs text-slate-400 mb-2">Shows exactly when and how badly failures occurred</p>
            <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                        <XAxis dataKey="time" stroke="#94a3b8" tick={{ fontSize: 10 }} />
                        <YAxis stroke="#94a3b8" label={{ value: 'kW', angle: -90, position: 'insideLeft', fill: '#94a3b8' }} />
                        <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: '8px' }} />
                        <Bar dataKey="unmetKW" fill="#ef4444" name="Unmet Demand" />
                    </BarChart>
                </ResponsiveContainer>
            </div>
            {hasUnmet && (
                <p className="text-xs text-red-400 mt-2">
                    ⚠️ {data.filter(d => d.unmetKW > 0).length} intervals with unmet demand detected
                </p>
            )}
        </div>
    );
};

// Peak Grid Import vs BESS Power Chart (Proves peak shaving)
interface PeakGridChartProps {
    candidates: SizingCandidateResult[];
    gridLimitMw?: number;
}

const PeakGridVsPowerChart: React.FC<PeakGridChartProps> = ({ candidates, gridLimitMw }) => {
    // Group by power level to show relationship
    // Group by power level to show relationship (unused variable removed)

    const data = candidates.map(c => ({
        powerMW: kwToMw(c.powerKw),
        energyMWh: kwhToMwh(c.energyKWh),
        peakGridMW: kwToMw(c.engineeringKPIs.peakGridImportKw),
        label: `${formatNumber(kwToMw(c.powerKw))} MW / ${formatNumber(kwhToMwh(c.energyKWh))} MWh`
    }));

    return (
        <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-5 shadow-lg">
            <h4 className="text-white font-semibold mb-4">Peak Grid Import vs BESS Power</h4>
            <p className="text-xs text-slate-400 mb-2">Shows how much MW is required to stay under grid cap</p>
            <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                        <XAxis
                            dataKey="powerMW"
                            stroke="#94a3b8"
                            label={{ value: 'BESS Power (MW)', position: 'bottom', fill: '#94a3b8', offset: -5 }}
                        />
                        <YAxis
                            stroke="#94a3b8"
                            label={{ value: 'Peak Grid (MW)', angle: -90, position: 'insideLeft', fill: '#94a3b8' }}
                        />
                        <Tooltip
                            contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: '8px' }}
                            formatter={(value: number) => [formatNumber(value, 2), 'MW']}
                        />
                        <Legend />
                        <Scatter dataKey="peakGridMW" fill="#f43f5e" name="Peak Grid Import" />
                        <Line type="monotone" dataKey="peakGridMW" stroke="#f43f5e" strokeWidth={2} dot={false} />
                        {gridLimitMw && (
                            <ReferenceLine
                                y={gridLimitMw}
                                stroke="#f59e0b"
                                strokeDasharray="5 5"
                                label={{ value: `Grid Limit: ${gridLimitMw} MW`, fill: '#f59e0b', position: 'right' }}
                            />
                        )}
                    </ComposedChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};

// Renewable Utilisation vs BESS Size Chart (Justifies BESS beyond peak shaving)
interface RenewableChartProps {
    candidates: SizingCandidateResult[];
}

const RenewableUtilisationChart: React.FC<RenewableChartProps> = ({ candidates }) => {
    // Calculate utilisation percentage based on spill
    const baselineSpill = candidates[0]?.engineeringKPIs.renewableSpilledKWh || 0;

    const data = candidates.map(c => {
        const spill = c.engineeringKPIs.renewableSpilledKWh;
        const absorbed = baselineSpill - spill;
        const utilisationPct = baselineSpill > 0 ? ((baselineSpill - spill) / baselineSpill) * 100 : 100;

        return {
            energyMWh: kwhToMwh(c.energyKWh),
            spilledMWh: kwhToMwh(spill),
            absorbedMWh: kwhToMwh(absorbed > 0 ? absorbed : 0),
            utilisationPct: Math.min(100, Math.max(0, utilisationPct))
        };
    });

    return (
        <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-5 shadow-lg">
            <h4 className="text-white font-semibold mb-4">Renewable Utilisation vs BESS Size</h4>
            <p className="text-xs text-slate-400 mb-2">Shows at what size RE utilisation plateaus</p>
            <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                        <XAxis
                            dataKey="energyMWh"
                            stroke="#94a3b8"
                            label={{ value: 'BESS Energy (MWh)', position: 'bottom', fill: '#94a3b8', offset: -5 }}
                        />
                        <YAxis
                            yAxisId="left"
                            stroke="#22d3ee"
                            label={{ value: 'MWh', angle: -90, position: 'insideLeft', fill: '#22d3ee' }}
                        />
                        <YAxis
                            yAxisId="right"
                            orientation="right"
                            stroke="#10b981"
                            domain={[0, 100]}
                            label={{ value: 'Utilisation %', angle: 90, position: 'insideRight', fill: '#10b981' }}
                        />
                        <Tooltip
                            contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: '8px' }}
                        />
                        <Legend />
                        <Bar yAxisId="left" dataKey="spilledMWh" fill="#f43f5e" fillOpacity={0.6} name="RE Spilled" />
                        <Bar yAxisId="left" dataKey="absorbedMWh" fill="#22d3ee" fillOpacity={0.6} name="RE Absorbed by BESS" />
                        <Line yAxisId="right" type="monotone" dataKey="utilisationPct" stroke="#10b981" strokeWidth={2} dot name="Utilisation %" />
                    </ComposedChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
};

// =========================================================================
// Input/Assumption Panels
// =========================================================================

const AssumptionsPanel: React.FC<{
    capexRates: RoiCapexRates;
    opexRates: RoiOpexRates;
    assumptions: RoiAssumptions;
    onCapexChange: (v: RoiCapexRates) => void;
    onOpexChange: (v: RoiOpexRates) => void;
    onAssumptionsChange: (v: RoiAssumptions) => void;
}> = ({ capexRates, opexRates, assumptions, onCapexChange, onOpexChange, onAssumptionsChange }) => {
    const [isOpen, setIsOpen] = useState(false);

    if (!isOpen) {
        return (
            <button
                onClick={() => setIsOpen(true)}
                className="w-full flex items-center justify-center gap-2 py-3 bg-slate-900/40 border border-slate-700/50 rounded-xl hover:bg-slate-800/60 transition-colors text-slate-400 font-semibold"
            >
                <Settings2 className="w-4 h-4" /> Configure Economic Assumptions
            </button>
        );
    }

    return (
        <div className="bg-slate-900/60 border border-slate-700 rounded-xl p-5 shadow-lg space-y-6 animate-in fade-in slide-in-from-top-2">
            <div className="flex items-center justify-between">
                <h4 className="text-white font-semibold flex items-center gap-2">
                    <Settings2 className="w-5 h-5 text-indigo-400" />
                    Economic Assumptions
                </h4>
                <button
                    onClick={() => setIsOpen(false)}
                    className="text-slate-400 hover:text-white text-sm"
                >
                    Close
                </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {/* CAPEX */}
                <div className="space-y-4">
                    <h5 className="text-sm font-semibold text-white flex items-center gap-2 border-b border-slate-700 pb-2">
                        <DollarSign className="w-4 h-4 text-amber-400" /> CAPEX Inputs
                    </h5>
                    <div className="space-y-3">
                        <label className="block">
                            <span className="text-xs uppercase text-slate-500">BESS Cost (£/kWh)</span>
                            <input
                                type="number"
                                value={capexRates.bessPerKwh}
                                onChange={e => onCapexChange({ ...capexRates, bessPerKwh: parseFloat(e.target.value) || 0 })}
                                className="mt-1 w-full bg-slate-950/80 border border-slate-600 rounded px-3 py-1.5 text-right text-sm text-white"
                            />
                        </label>
                        <label className="block">
                            <span className="text-xs uppercase text-slate-500">Grid Upgrade (£/kW)</span>
                            <input
                                type="number"
                                value={capexRates.gridUpgradePerKw}
                                onChange={e => onCapexChange({ ...capexRates, gridUpgradePerKw: parseFloat(e.target.value) || 0 })}
                                className="mt-1 w-full bg-slate-950/80 border border-slate-600 rounded px-3 py-1.5 text-right text-sm text-white"
                            />
                        </label>
                        <label className="block">
                            <span className="text-xs uppercase text-slate-500">Install Overhead (£)</span>
                            <input
                                type="number"
                                value={capexRates.installationOverhead}
                                onChange={e => onCapexChange({ ...capexRates, installationOverhead: parseFloat(e.target.value) || 0 })}
                                className="mt-1 w-full bg-slate-950/80 border border-slate-600 rounded px-3 py-1.5 text-right text-sm text-white"
                            />
                        </label>
                    </div>
                </div>

                {/* OPEX */}
                <div className="space-y-4">
                    <h5 className="text-sm font-semibold text-white flex items-center gap-2 border-b border-slate-700 pb-2">
                        <BatteryIcon className="w-4 h-4 text-green-400" /> OPEX Inputs
                    </h5>
                    <div className="space-y-3">
                        <label className="block">
                            <span className="text-xs uppercase text-slate-500">BESS Opex (% of Capex)</span>
                            <input
                                type="number"
                                step="0.1"
                                value={opexRates.bessOpexPercent * 100}
                                onChange={e => onOpexChange({ ...opexRates, bessOpexPercent: (parseFloat(e.target.value) || 0) / 100 })}
                                className="mt-1 w-full bg-slate-950/80 border border-slate-600 rounded px-3 py-1.5 text-right text-sm text-white"
                            />
                        </label>
                        <label className="block">
                            <span className="text-xs uppercase text-slate-500">Grid Connection (£/yr)</span>
                            <input
                                type="number"
                                value={opexRates.gridConnectionAnnual}
                                onChange={e => onOpexChange({ ...opexRates, gridConnectionAnnual: parseFloat(e.target.value) || 0 })}
                                className="mt-1 w-full bg-slate-950/80 border border-slate-600 rounded px-3 py-1.5 text-right text-sm text-white"
                            />
                        </label>
                    </div>
                </div>

                {/* Finance */}
                <div className="space-y-4">
                    <h5 className="text-sm font-semibold text-white flex items-center gap-2 border-b border-slate-700 pb-2">
                        <Calculator className="w-4 h-4 text-cyan-400" /> Finance
                    </h5>
                    <div className="space-y-3">
                        <label className="block">
                            <span className="text-xs uppercase text-slate-500">Grid Tariff (£/kWh)</span>
                            <input
                                type="number"
                                step="0.01"
                                value={assumptions.gridTariff}
                                onChange={e => onAssumptionsChange({ ...assumptions, gridTariff: parseFloat(e.target.value) || 0 })}
                                className="mt-1 w-full bg-slate-950/80 border border-slate-600 rounded px-3 py-1.5 text-right text-sm text-white"
                            />
                        </label>
                        <label className="block">
                            <span className="text-xs uppercase text-slate-500">Discount Rate (%)</span>
                            <input
                                type="number"
                                step="0.1"
                                value={assumptions.discountRate * 100}
                                onChange={e => onAssumptionsChange({ ...assumptions, discountRate: (parseFloat(e.target.value) || 0) / 100 })}
                                className="mt-1 w-full bg-slate-950/80 border border-slate-600 rounded px-3 py-1.5 text-right text-sm text-white"
                            />
                        </label>
                        <label className="block">
                            <span className="text-xs uppercase text-slate-500">Project Years</span>
                            <input
                                type="number"
                                value={assumptions.projectYears}
                                onChange={e => onAssumptionsChange({ ...assumptions, projectYears: parseFloat(e.target.value) || 0 })}
                                className="mt-1 w-full bg-slate-950/80 border border-slate-600 rounded px-3 py-1.5 text-right text-sm text-white"
                            />
                        </label>
                    </div>
                </div>
            </div>
        </div>
    );
};

// =========================================================================
// Main Dashboard Component
// =========================================================================

const SizingDashboard: React.FC<SizingDashboardProps> = ({
    recommendation,
    baselineCost,
    discountRate = 0.08,
    projectYears = 10,
    economics = getDefaultBessEconomics(),
    gridLimitMw,
    kpis,
    energyConfig,
    capexRates,
    opexRates,
    assumptions,
    onCapexRatesChange,
    onOpexRatesChange,
    onAssumptionsChange,
    onCandidateSelect,
    getTimelineForCandidate
}) => {
    const [selectedIndex, setSelectedIndex] = useState<number>(() => {
        // Default to plateau recommendation
        const idx = recommendation.allCandidates.findIndex(
            c => c.energyKWh === recommendation.plateauSizeKWh
        );
        return idx >= 0 ? idx : 0;
    });

    const [unmetPenalty, setUnmetPenalty] = useState(economics.unmetDemandPenaltyPerKwh);

    const candidates = recommendation.allCandidates;
    const selectedCandidate = candidates[selectedIndex] || null;

    // Recompute NPV with new penalty (without re-simulation)
    const adjustedCandidates = useMemo(() => {
        const originalPenalty = economics.unmetDemandPenaltyPerKwh;
        if (unmetPenalty === originalPenalty) return candidates;

        return candidates.map(c => {
            const penaltyDelta = c.engineeringKPIs.unmetDemandKWh * (unmetPenalty - originalPenalty);
            const newAnnualCost = {
                ...c.annualCost,
                unmetPenalty: c.engineeringKPIs.unmetDemandKWh * unmetPenalty,
                totalAnnualCost: c.annualCost.totalAnnualCost + penaltyDelta
            };
            const newSavings = baselineCost - newAnnualCost.totalAnnualCost;
            const newNpv = computeNPV(c.capex, newSavings, discountRate, projectYears);
            return {
                ...c,
                annualCost: newAnnualCost,
                annualSavingsVsBaseline: newSavings,
                npv: newNpv
            };
        });
    }, [candidates, unmetPenalty, economics.unmetDemandPenaltyPerKwh, baselineCost, discountRate, projectYears]);

    const handleSelect = useCallback((idx: number) => {
        setSelectedIndex(idx);
        if (onCandidateSelect && adjustedCandidates[idx]) {
            onCandidateSelect(adjustedCandidates[idx]);
        }
    }, [onCandidateSelect, adjustedCandidates]);

    // Get timeline for selected candidate
    const timeline = useMemo(() => {
        if (!getTimelineForCandidate || !selectedCandidate) return [];
        return getTimelineForCandidate(selectedCandidate);
    }, [getTimelineForCandidate, selectedCandidate]);

    return (
        <div className="space-y-6 animate-in fade-in duration-500">
            {/* Assumptions Panel (if interactive) */}
            {
                capexRates && opexRates && assumptions && onCapexRatesChange && onOpexRatesChange && onAssumptionsChange && (
                    <AssumptionsPanel
                        capexRates={capexRates}
                        opexRates={opexRates}
                        assumptions={assumptions}
                        onCapexChange={onCapexRatesChange}
                        onOpexChange={onOpexRatesChange}
                        onAssumptionsChange={onAssumptionsChange}
                    />
                )
            }

            {/* Current Simulation Status Header (if KPIs provided) */}
            {
                kpis && (
                    <div className="space-y-2">
                        <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wide">
                            Current Simulation Status (Baseline)
                        </h3>
                        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-4">
                            <div className="bg-slate-800/40 border border-slate-700 rounded-lg p-3">
                                <div className="text-xs text-slate-400">Total Cost</div>
                                <div className="text-xl font-bold text-white">{formatCurrency(kpis.totalCost)}</div>
                            </div>
                            <div className="bg-slate-800/40 border border-slate-700 rounded-lg p-3">
                                <div className="text-xs text-slate-400">Peak Demand</div>
                                <div className="text-xl font-bold text-yellow-500">{formatNumber(kpis.peakGridDemandKw, 0)} kW</div>
                            </div>
                            <div className="bg-slate-800/40 border border-slate-700 rounded-lg p-3">
                                <div className="text-xs text-slate-400">Renewable Mix</div>
                                <div className="text-xl font-bold text-green-500">{(kpis.avgRenewablePercentage || 0).toFixed(1)}%</div>
                            </div>
                            <div className="bg-slate-800/40 border border-slate-700 rounded-lg p-3">
                                <div className="text-xs text-slate-400">Unmet Demand</div>
                                <div className={`text-xl font-bold ${kpis.unmetDemandKWh > 1 ? 'text-red-500' : 'text-slate-300'}`}>
                                    {formatNumber(kpis.unmetDemandKWh, 0)} kWh
                                </div>
                            </div>
                            <div className="bg-slate-800/40 border border-slate-700 rounded-lg p-3">
                                <div className="text-xs text-slate-400">Current BESS</div>
                                <div className="text-xl font-bold text-cyan-500">
                                    {energyConfig ? formatNumber(energyConfig.bess.capacity, 0) : 0} kWh
                                </div>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* Decision Summary */}
            <DecisionSummaryCard
                recommendation={recommendation}
                selectedCandidate={selectedCandidate}
            />

            {/* Size Selector */}
            <SizeSelector
                candidates={adjustedCandidates}
                selectedIndex={selectedIndex}
                onSelect={handleSelect}
                unmetPenalty={unmetPenalty}
                onPenaltyChange={setUnmetPenalty}
            />

            {/* Level 3: Decision Charts - "Why this size?" */}
            <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wide flex items-center gap-2">
                    <TrendingUp className="w-4 h-4" />
                    Level 3: Decision Clarity — NPV & Economics
                </h3>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <NpvVsSizeChart
                        candidates={adjustedCandidates}
                        selectedIndex={selectedIndex}
                        onSelect={handleSelect}
                        recommendation={recommendation}
                    />
                    <ParetoFrontierChart
                        candidates={adjustedCandidates}
                        selectedIndex={selectedIndex}
                    />
                </div>
            </div>

            {/* Level 2: Sizing Behavior Charts - "What changes when size changes?" */}
            <div className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wide flex items-center gap-2">
                    <BatteryIcon className="w-4 h-4" />
                    Level 2: Sizing Logic — Engineering Constraints
                </h3>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <UnmetVsSizeChart candidates={adjustedCandidates} />
                    <PeakGridVsPowerChart
                        candidates={adjustedCandidates}
                        gridLimitMw={gridLimitMw}
                    />
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <RenewableUtilisationChart candidates={adjustedCandidates} />
                    <CostBreakdownChart
                        candidates={adjustedCandidates}
                        selectedIndex={selectedIndex}
                    />
                </div>
            </div>

            {/* Level 1: Timeline Charts - "What happened in time?" */}
            {
                timeline.length > 0 && (
                    <div className="space-y-3">
                        <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wide flex items-center gap-2">
                            <Zap className="w-4 h-4" />
                            Level 1: Operational Truth — Simulation Timeline
                        </h3>
                        <div className="grid grid-cols-1 gap-4">
                            <PowerBalanceChart
                                records={timeline}
                                title={`Power Balance - ${formatNumber(kwhToMwh(selectedCandidate?.energyKWh || 0), 1)} MWh BESS`}
                            />
                        </div>
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                            <SocPriceChart
                                records={timeline}
                                title="SOC + Price Timeline (Arbitrage Check)"
                            />
                            <UnmetTimelineChart
                                records={timeline}
                                title="Unmet Demand Timeline (Failure Analysis)"
                            />
                        </div>
                    </div>
                )
            }
        </div >
    );
};

export default SizingDashboard;
