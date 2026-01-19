/**
 * Data Loader
 * 
 * CSV parsing utilities for vessel schedules and timeseries data.
 */

import { EnergyConfig, FullYearDataset, Vessel, YearTimeseriesPoint } from '../../types';

// =====================================================================
// Constants
// =====================================================================

const SLOT_DURATION_MINUTES = 15;
const SLOTS_PER_DAY = 96;
const SLOT_MS = SLOT_DURATION_MINUTES * 60 * 1000;

const PRIORITY_MAP: Record<string, number> = {
    container: 3,
    roro: 3,
    tanker: 2,
    ferry: 3,
    cruise: 2,
    bulk: 1,
    'general cargo': 2,
    reefer: 2,
    tug: 1
};

const COLOR_PALETTE = [
    '#0ea5e9', '#22d3ee', '#34d399', '#fbbf24', '#f472b6', '#c084fc', '#fb7185', '#38bdf8',
    '#4ade80', '#a3e635', '#f97316', '#f43f5e', '#6366f1', '#14b8a6', '#f59e0b', '#84cc16'
];

// =====================================================================
// Types
// =====================================================================

export interface LoadFullYearDatasetOptions {
    year?: number;
    basePath?: string;
    vesselFilename?: string;
    timeseriesFilename?: string;
    vesselCsvText?: string;
    timeseriesCsvText?: string;
}

// =====================================================================
// Internal Helpers
// =====================================================================

async function fetchTextFile(path: string): Promise<string> {
    if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
        const response = await fetch(path);
        if (!response.ok) {
            throw new Error(`Failed to load dataset file at ${path}`);
        }
        return response.text();
    }
    // @ts-ignore - webpackIgnore for server-side
    const fsModule = await import(/* webpackIgnore: true */ 'fs/promises');
    return fsModule.readFile(path, 'utf-8');
}

function parseDateTime(value: string, fallbackYear: number): number {
    if (!value) return NaN;
    const [datePart, timePart] = value.split(/\s+/);
    const [day, month, year] = datePart.includes('/')
        ? datePart.split('/').map(Number)
        : datePart.split('-').map(Number);
    const [hour, minute] = timePart ? timePart.split(':').map(Number) : [0, 0];
    const actualYear = Number.isFinite(year) ? year : fallbackYear;
    return Date.UTC(actualYear, (month || 1) - 1, day || 1, hour || 0, minute || 0);
}

function parseVesselsCsv(csv: string, targetYear: number): Vessel[] {
    const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return [];
    const header = lines[0].split(',').map(h => h.trim());
    const idx = (name: string) => header.findIndex(h => h.toLowerCase() === name.toLowerCase());

    const arrivalIdx = idx('port_arrival');
    const departureIdx = idx('port_departure');
    const idIdx = idx('vessel_id');
    const nameIdx = idx('vessel_name');
    const typeIdx = idx('vessel_type');
    const maxPowerIdx = idx('max_charging_power_kW');
    const energyIdx = idx('energy_required_kWh');

    if ([arrivalIdx, departureIdx, nameIdx, maxPowerIdx, energyIdx].some(i => i === -1)) {
        throw new Error('Vessel schedule missing required columns.');
    }

    const startOfYear = Date.UTC(targetYear, 0, 1, 0, 0, 0);

    return lines.slice(1).map((line, rowIdx) => {
        const cols = line.split(',').map(col => col.trim());
        const arrivalMs = parseDateTime(cols[arrivalIdx], targetYear);
        const departureMs = parseDateTime(cols[departureIdx], targetYear);

        const arrivalSlot = Math.max(0, Math.floor((arrivalMs - startOfYear) / SLOT_MS));
        const departureSlot = Math.max(arrivalSlot + 1, Math.floor((departureMs - startOfYear) / SLOT_MS));

        const vesselType = (cols[typeIdx] || 'Container') as Vessel['type'];
        const priority = PRIORITY_MAP[vesselType.toLowerCase()] ?? 2;

        const energyRequired = parseFloat(cols[energyIdx]) || 0;
        const maxRate = parseFloat(cols[maxPowerIdx]) || 1000;

        const colorIdx = idx('color');
        const color = (colorIdx !== -1 && cols[colorIdx]) ? cols[colorIdx] : COLOR_PALETTE[rowIdx % COLOR_PALETTE.length];

        return {
            id: cols[idIdx] ? Number(cols[idIdx]) : rowIdx + 1,
            name: cols[nameIdx] || `Vessel ${rowIdx + 1}`,
            type: vesselType,
            arrivalSlot,
            departureSlot,
            energyRequired: Math.max(1, energyRequired),
            maxChargeRate: Math.max(100, maxRate),
            priority,
            status: 'scheduled',
            energyDelivered: 0,
            chargingRate: 0,
            color,
            rowPosition: rowIdx % 20
        } as Vessel;
    });
}

function parseTimeseriesCsv(csv: string): YearTimeseriesPoint[] {
    const lines = csv.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return [];
    const header = lines[0].split(',').map(h => h.trim());
    const indexOf = (name: string) =>
        header.findIndex(h => h.toLowerCase() === name.toLowerCase());

    const stepIdx = indexOf('step');
    const solarIdx = indexOf('solar_generation_kW');
    const windIdx = indexOf('wind_generation_kW');
    const totalIdx = indexOf('total_renewable_kW');
    const priceIdx = indexOf('grid_price_£_per_MWh');
    const capacityIdx = indexOf('grid_capacity_kW');
    const datetimeIdx = indexOf('datetime');
    const dateIdx = indexOf('date');
    const timeIdx = indexOf('time');

    if ([stepIdx, solarIdx, windIdx, totalIdx, priceIdx, capacityIdx].some(i => i === -1)) {
        throw new Error('Timeseries CSV missing required columns.');
    }

    return lines.slice(1).map(line => {
        const cols = line.split(',').map(col => col.trim());
        return {
            step: parseInt(cols[stepIdx], 10),
            solarGenerationKw: parseFloat(cols[solarIdx]) || 0,
            windGenerationKw: parseFloat(cols[windIdx]) || 0,
            totalRenewableKw: parseFloat(cols[totalIdx]) || 0,
            gridPricePerMWh: parseFloat(cols[priceIdx]) || 0,
            gridCapacityKw: parseFloat(cols[capacityIdx]) || 0,
            datetime: cols[datetimeIdx],
            date: cols[dateIdx],
            time: cols[timeIdx]
        };
    });
}

function buildEnergyConfigFromTimeseries(timeseries: YearTimeseriesPoint[]): EnergyConfig {
    const peakSolar = Math.max(...timeseries.map(t => t.solarGenerationKw), 1);
    const peakWind = Math.max(...timeseries.map(t => t.windGenerationKw), 1);
    const maxGridCapacity = Math.max(...timeseries.map(t => t.gridCapacityKw), 1);
    const avgGridCapacity = timeseries.reduce((sum, t) => sum + t.gridCapacityKw, 0) / timeseries.length;
    const avgGridPrice = timeseries.reduce((sum, t) => sum + t.gridPricePerMWh, 0) / timeseries.length;

    const solarProfile = Array(SLOTS_PER_DAY).fill(0);
    const solarCounts = Array(SLOTS_PER_DAY).fill(0);
    const windProfile = Array(SLOTS_PER_DAY).fill(0);
    const windCounts = Array(SLOTS_PER_DAY).fill(0);
    const priceProfile = Array(SLOTS_PER_DAY).fill(0);
    const priceCounts = Array(SLOTS_PER_DAY).fill(0);
    const capacityProfile = Array(SLOTS_PER_DAY).fill(0);
    const capacityCounts = Array(SLOTS_PER_DAY).fill(0);

    timeseries.forEach(point => {
        const slot = point.step % SLOTS_PER_DAY;
        solarProfile[slot] += point.solarGenerationKw / peakSolar;
        solarCounts[slot] += 1;
        windProfile[slot] += point.windGenerationKw / peakWind;
        windCounts[slot] += 1;
        priceProfile[slot] += point.gridPricePerMWh;
        priceCounts[slot] += 1;
        capacityProfile[slot] += point.gridCapacityKw / maxGridCapacity;
        capacityCounts[slot] += 1;
    });

    const normalize = (values: number[], counts: number[]) =>
        values.map((sum, idx) => (counts[idx] ? sum / counts[idx] : 0));

    return {
        timeStepDurationMinutes: SLOT_DURATION_MINUTES,
        grid: {
            capacity: avgGridCapacity / 1000,
            costPerMWh: avgGridPrice,
            priceProfile: normalize(priceProfile, priceCounts),
            capacityProfile: normalize(capacityProfile, capacityCounts)
        },
        solar: {
            capacity: peakSolar / 1000,
            efficiency: 1,
            customProfile: normalize(solarProfile, solarCounts)
        },
        wind: {
            capacity: peakWind / 1000,
            efficiency: 1,
            profileSeed: 1,
            customProfile: normalize(windProfile, windCounts)
        },
        bess: {
            capacity: 2000,
            maxPower: 1000,
            initialSoc: 1000,
            minSoc: 10,
            efficiency: 0.92,
            cycleLife: 4500,
            replacementCost: 280,
            calendarFade: 0.02
        }
    };
}

// =====================================================================
// Public API
// =====================================================================

/**
 * Load a full year dataset from CSV files.
 */
export async function loadFullYearDataset(
    options: LoadFullYearDatasetOptions = {}
): Promise<FullYearDataset> {
    const year = options.year ?? 2024;
    const basePath = options.basePath ?? (typeof process !== 'undefined' && process?.env?.PUBLIC_URL ? process.env.PUBLIC_URL : '');

    const ensureTrailingSlash = (path: string) => {
        if (!path) return '';
        return path.endsWith('/') ? path : `${path}/`;
    };

    const vesselFile = options.vesselFilename ?? `vessel_schedule_full_year_${year}.csv`;
    const timeseriesFile = options.timeseriesFilename ?? `timeseries_full_year_${year}.csv`;

    const vesselPath = `${ensureTrailingSlash(basePath)}${vesselFile}`.replace(/\/{2,}/g, '/');
    const timeseriesPath = `${ensureTrailingSlash(basePath)}${timeseriesFile}`.replace(/\/{2,}/g, '/');

    const [vesselCsv, timeseriesCsv] = await Promise.all([
        options.vesselCsvText ?? fetchTextFile(vesselPath),
        options.timeseriesCsvText ?? fetchTextFile(timeseriesPath)
    ]);

    const vessels = parseVesselsCsv(vesselCsv, year);
    const timeseries = parseTimeseriesCsv(timeseriesCsv);
    const energyConfig = buildEnergyConfigFromTimeseries(timeseries);

    return { vessels, timeseries, energyConfig };
}

/**
 * Parse vessel schedule CSV text.
 */
export function parseFullYearVesselScheduleCsv(csv: string, year = 2024): Vessel[] {
    return parseVesselsCsv(csv, year);
}

/**
 * Parse timeseries CSV text.
 */
export function parseFullYearTimeseriesCsv(csv: string): YearTimeseriesPoint[] {
    return parseTimeseriesCsv(csv);
}

/**
 * Derive energy config from timeseries data.
 */
export function deriveEnergyConfigFromTimeseries(timeseries: YearTimeseriesPoint[]): EnergyConfig {
    return buildEnergyConfigFromTimeseries(timeseries);
}
