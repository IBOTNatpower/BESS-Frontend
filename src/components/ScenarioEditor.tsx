
import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Vessel, EnergyConfig, Scenario } from '../types';
import { Plus, Trash2, Save, Ship, Sun, Wind, Battery, GripVertical, Upload, Zap, Download, HardDrive, PenTool, CheckCircle2, DollarSign, Calendar, Clock, MapPin, X, Database, Cloud } from 'lucide-react';
import { scenarios } from '../services/api';
import { AreaChart, Area, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { parseFullYearVesselScheduleCsv, parseFullYearTimeseriesCsv, deriveEnergyConfigFromTimeseries } from '../services/api';
import { MapContainer, TileLayer, GeoJSON, useMap, Marker, Popup, CircleMarker } from 'react-leaflet';
import L from 'leaflet';
import { useSimulation } from '../context/SimulationContext';

// Solar/Wind output helpers for UI preview (actual simulation runs on backend)
const calculateSolarOutput = (
    slot: number,
    capacityKw: number,
    efficiency: number,
    customProfile?: number[],
    slotsPerDay: number = 96,
    hourFraction: number = 0.25
): number => {
    if (customProfile && customProfile.length > 0) {
        const idx = slot % customProfile.length;
        return customProfile[idx] * capacityKw * efficiency;
    }
    // Simple bell curve for solar (peak at noon)
    const hourOfDay = (slot * hourFraction) % 24;
    const solarFactor = Math.max(0, Math.sin((hourOfDay - 6) * Math.PI / 12));
    return capacityKw * efficiency * solarFactor;
};

const calculateWindOutput = (
    slot: number,
    capacityKw: number,
    efficiency: number,
    profileSeed?: number,
    customProfile?: number[],
    slotsPerDay: number = 96
): number => {
    if (customProfile && customProfile.length > 0) {
        const idx = slot % customProfile.length;
        return customProfile[idx] * capacityKw * efficiency;
    }
    // Simple pseudo-random pattern for wind
    const seed = profileSeed || 42;
    const factor = 0.3 + 0.4 * Math.abs(Math.sin(slot * 0.1 + seed));
    return capacityKw * efficiency * factor;
};

const MAX_PRICE_SCALE = 1000;

// --- CSV Parsing Utility ---
const parseCSV = (csvText: string): Vessel[] => {
    const cleanText = csvText.replace(/^\uFEFF/, '');
    const lines = cleanText.split(/\r?\n/).filter(line => line.trim() !== '');
    if (lines.length < 2) return [];

    const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/['"]+/g, ''));
    const rawHeaders = lines[0].split(',').map(h => h.trim().replace(/['"]+/g, ''));

    let nameIdx = headers.indexOf('vessel_name');
    if (nameIdx === -1) nameIdx = headers.indexOf('vessel name');
    if (nameIdx === -1) nameIdx = headers.indexOf('step/vessel_name');
    if (nameIdx === -1) nameIdx = headers.indexOf('vessel');

    if (nameIdx === -1) nameIdx = headers.findIndex(h => h.includes('vessel') && !h.includes('id'));

    if (nameIdx === -1) {
        nameIdx = headers.findIndex(h => h.includes('name') && !h.includes('port') && !h.includes('file') && !h.includes('id'));
    }

    const arrivalIdx = headers.findIndex(h => ['berth_arrival', 'arrival', 'start_time', 'start', 'port_arrival'].some(n => h.includes(n)));
    const departureIdx = headers.findIndex(h => ['berth_departure', 'departure', 'end_time', 'end', 'port_departure'].some(n => h.includes(n)));
    const powerIdx = headers.findIndex(h => ['max_charging_power', 'max power', 'power', 'value', 'rate'].some(n => h.includes(n)));
    const typeIdx = headers.findIndex(h => ['type', 'category', 'vessel_type'].some(n => h.includes(n)));
    const energyIdx = headers.findIndex(h => ['energy', 'demand', 'required'].some(n => h.includes(n)));

    if (nameIdx !== -1 && arrivalIdx !== -1) {
        let minTimestamp = Infinity;
        const parsedRows: any[] = [];

        for (let i = 1; i < lines.length; i++) {
            const cols = lines[i].split(',').map(c => c.trim().replace(/['"]+/g, ''));

            if (headers[0] === 'data_type' && cols[0].toLowerCase() !== 'vessel') continue;
            if (cols.length <= Math.max(nameIdx, arrivalIdx)) continue;

            const name = cols[nameIdx];
            if (!name) continue;

            const arrivalStr = cols[arrivalIdx];

            const parseDate = (str: string) => {
                if (!str) return NaN;
                const dmyMatches = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{1,2})/);
                if (dmyMatches) {
                    return new Date(
                        parseInt(dmyMatches[3]),
                        parseInt(dmyMatches[2]) - 1,
                        parseInt(dmyMatches[1]),
                        parseInt(dmyMatches[4]),
                        parseInt(dmyMatches[5])
                    ).getTime();
                }
                return Date.parse(str);
            };

            const arrivalTs = parseDate(arrivalStr);
            if (isNaN(arrivalTs)) continue;
            if (arrivalTs < minTimestamp) minTimestamp = arrivalTs;

            let departureTs = NaN;
            if (departureIdx !== -1) departureTs = parseDate(cols[departureIdx]);

            let maxRate = powerIdx !== -1 ? parseFloat(cols[powerIdx]) : 2000;
            if (isNaN(maxRate)) maxRate = 2000;
            if (maxRate < 100) maxRate = maxRate * 1000;

            let energy = energyIdx !== -1 ? parseFloat(cols[energyIdx]) : 0;

            if (energy === 0 && !isNaN(departureTs)) {
                const durationHours = (departureTs - arrivalTs) / (3600 * 1000);
                energy = Math.round(durationHours * maxRate * 0.8);
            }
            if (energy > 0 && energy < 1000 && maxRate > 1000) energy = energy * 1000;
            if (energy === 0) energy = maxRate * 4;

            // Look for color column
            const colorIdx = headers.indexOf('color');
            const color = (colorIdx !== -1 && cols[colorIdx]) ? cols[colorIdx] : `hsl(${Math.random() * 360}, 70%, 50%)`;

            parsedRows.push({
                name, arrivalTs, departureTs, maxRate, energy,
                type: typeIdx !== -1 ? cols[typeIdx] : 'Container',
                color
            });
        }

        if (parsedRows.length === 0) throw new Error("No valid vessel rows found.");

        const baseDate = new Date(minTimestamp);
        baseDate.setHours(0, 0, 0, 0);
        const baseTime = baseDate.getTime();
        const slotMs = 15 * 60 * 1000; // Default to 15 min for CSV import for now

        return parsedRows.map((row, idx) => {
            const arrivalSlot = Math.max(0, Math.floor((row.arrivalTs - baseTime) / slotMs));
            let departureSlot = Math.floor((row.departureTs - baseTime) / slotMs);
            if (isNaN(departureSlot) || departureSlot <= arrivalSlot) departureSlot = arrivalSlot + 20;

            return {
                id: Date.now() + idx + Math.random(),
                name: row.name,
                type: (['Container', 'Tanker', 'Ferry', 'Cruise', 'Tug'].includes(row.type) ? row.type : 'Container') as any,
                arrivalSlot, departureSlot, energyRequired: Math.round(row.energy),
                maxChargeRate: Math.round(row.maxRate), priority: 3, status: 'scheduled', energyDelivered: 0, chargingRate: 0,
                color: row.color,
                rowPosition: idx % 20, // Distribute vessels across 20 rows
                coldIroningMode: 'coldIroningOnly',
                powerSupplyConnection: 500
            } as Vessel;
        });
    }

    if (headers[0] === 'step' || headers[0].includes('time')) {
        const potentialVessels = rawHeaders.slice(1).filter((h, i) => {
            const lowerH = h.toLowerCase();
            return !['renewable', 'port_authority', 'payg_request', 'notes', 'total', 'data_type'].some(k => lowerH.includes(k));
        });

        const vessels: Vessel[] = [];
        potentialVessels.forEach((vName) => {
            const colIdx = rawHeaders.indexOf(vName);
            let firstSlot = -1; let lastSlot = -1; let maxVal = 0; let sumVal = 0;

            for (let i = 1; i < lines.length; i++) {
                const cols = lines[i].split(',');
                const val = parseFloat(cols[colIdx]);
                if (!isNaN(val) && val > 0.1) {
                    if (firstSlot === -1) firstSlot = i - 1;
                    lastSlot = i - 1;
                    if (val > maxVal) maxVal = val;
                    sumVal += val;
                }
            }

            if (firstSlot !== -1) {
                let finalMaxRate = maxVal;
                let finalEnergy = sumVal * 0.25;
                if (finalMaxRate < 100) { finalMaxRate *= 1000; finalEnergy *= 1000; }

                vessels.push({
                    id: Date.now() + Math.random(), name: vName, type: 'Container',
                    arrivalSlot: firstSlot, departureSlot: lastSlot + 2,
                    energyRequired: Math.round(finalEnergy), maxChargeRate: Math.round(finalMaxRate),
                    priority: 3, status: 'scheduled', energyDelivered: 0, chargingRate: 0,
                    color: `hsl(${Math.random() * 360}, 70%, 50%)`,
                    rowPosition: vessels.length % 20, // Distribute vessels across 20 rows
                    coldIroningMode: 'coldIroningOnly',
                    powerSupplyConnection: 500
                });
            }
        });
        return vessels;
    }
    throw new Error("CSV format not recognized.");
};

// Port interface for API data
interface Port {
    area: string;
    country: string;
    port_id: number;
    port_name: string;
}

// Helper component to fit map to GeoJSON bounds
const FitBounds: React.FC<{ geoJSON: any }> = ({ geoJSON }) => {
    const map = useMap();

    useEffect(() => {
        if (geoJSON && geoJSON.features && geoJSON.features.length > 0) {
            try {
                const geoJsonLayer = L.geoJSON(geoJSON);
                const bounds = geoJsonLayer.getBounds();
                if (bounds.isValid()) {
                    map.fitBounds(bounds, { padding: [30, 30], maxZoom: 14 });
                }
            } catch (err) {
                console.error('Error fitting bounds:', err);
            }
        }
    }, [geoJSON, map]);

    return null;
};

const ScenarioEditor: React.FC = () => {
  // Get state from context
  const { vessels, setVessels, energyConfig, setEnergyConfig } = useSimulation();
    const [selectedVesselId, setSelectedVesselId] = useState<number | null>(null);
    const [editingProfile, setEditingProfile] = useState<'solar' | 'wind' | 'grid' | 'grid-capacity' | null>(null);
    const [timeseriesUploadStatus, setTimeseriesUploadStatus] = useState<string | null>(null);
    const [fleetUploadStatus, setFleetUploadStatus] = useState<string | null>(null);
    const [hoveredBarIndex, setHoveredBarIndex] = useState<number | null>(null);

    // Port selection state
    const [ports, setPorts] = useState<Port[]>([]);
    const [selectedPort, setSelectedPort] = useState<Port | null>(null);
    const [portsLoading, setPortsLoading] = useState(false);
    const [portsError, setPortsError] = useState<string | null>(null);
    const [portSearchQuery, setPortSearchQuery] = useState('');
    const [showPortMap, setShowPortMap] = useState(false);
    const [portGeoJSON, setPortGeoJSON] = useState<any>(null);
    const [locationInfo, setLocationInfo] = useState<any>(null);
    const [mapLoading, setMapLoading] = useState(false);

    // Backend Integration State
    const [isSavingDb, setIsSavingDb] = useState(false);
    const [dbScenarios, setDbScenarios] = useState<Scenario[]>([]);
    const [showLoadModal, setShowLoadModal] = useState(false);

    // Fetch port GeoJSON and location info when port is selected
    useEffect(() => {
        if (!selectedPort || !showPortMap) {
            setPortGeoJSON(null);
            setLocationInfo(null);
            return;
        }

        const fetchPortData = async () => {
            setMapLoading(true);
            try {
                // Fetch port GeoJSON
                const geoResponse = await fetch(`/marinedata/getportgeojson?port_id=${selectedPort.port_id}`, {
                    method: 'GET',
                    headers: { 'Accept': 'application/json' },
                });
                if (geoResponse.ok) {
                    const geoData = await geoResponse.json();
                    setPortGeoJSON(geoData);
                }

                // Fetch location info (terminals & berths)
                const locResponse = await fetch(`/marinedata/getlocationinfo?findName=${encodeURIComponent(selectedPort.port_name)}`, {
                    method: 'GET',
                    headers: { 'Accept': 'application/json' },
                });
                if (locResponse.ok) {
                    const locData = await locResponse.json();
                    setLocationInfo(locData);
                    console.log('Location info:', locData);
                }
            } catch (err) {
                console.error('Failed to fetch port data:', err);
                setPortGeoJSON(null);
                setLocationInfo(null);
            } finally {
                setMapLoading(false);
            }
        };
        fetchPortData();
    }, [selectedPort, showPortMap]);

    // Fetch ports from API on mount
    useEffect(() => {
        const fetchPorts = async () => {
            setPortsLoading(true);
            setPortsError(null);

            try {
                // Use relative URL - will be proxied by dev server to avoid CORS
                const response = await fetch('/marinedata/getportsdata', {
                    method: 'GET',
                    headers: {
                        'Accept': 'application/json',
                    },
                });
                if (!response.ok) throw new Error('Failed to fetch ports');
                const data: Port[] = await response.json();
                setPorts(data);
            } catch (err) {
                setPortsError('Unable to load ports. Check network connection.');
                console.error('Failed to fetch ports:', err);
            } finally {
                setPortsLoading(false);
            }
        };
        fetchPorts();
    }, []);

    // Filter ports based on search query
    const filteredPorts = useMemo(() => {
        if (!portSearchQuery.trim()) return ports.slice(0, 100); // Show first 100 if no search
        const query = portSearchQuery.toLowerCase();
        return ports.filter(p =>
            p.port_name.toLowerCase().includes(query) ||
            p.country.toLowerCase().includes(query) ||
            p.area.toLowerCase().includes(query)
        ).slice(0, 100);
    }, [ports, portSearchQuery]);

    const timelineRef = useRef<HTMLDivElement>(null);
    const draggingRef = useRef<{ id: number; type: 'move' | 'start' | 'end'; startX: number; startY: number; initialArrival: number; initialDeparture: number; initialRow: number; } | null>(null);

    // Timeline view settings
    const slotDuration = energyConfig.timeStepDurationMinutes || 15;
    const slotsPerDay = (24 * 60) / slotDuration;
    const slotsPerHour = 60 / slotDuration; // Keep slotsPerHour for profile editing

    // Calculate total days needed based on vessels, minimum 7 days, max 366 days
    const maxVesselSlot = useMemo(() => Math.max(0, ...vessels.map(v => v.departureSlot)), [vessels]);
    const requiredDays = Math.ceil(maxVesselSlot / slotsPerDay) + 2;
    const daysToShow = Math.min(366, Math.max(requiredDays, 7)); // Cap at a full year (leap year safe)
    const totalSlots = daysToShow * slotsPerDay;

    // Auto-calculate energy required for vessels
    useEffect(() => {
        vessels.forEach(vessel => {
            if (vessel.coldIroningMode === 'coldIroningOnly' && vessel.powerSupplyConnection) {
                const dockingTimeHours = (vessel.departureSlot - vessel.arrivalSlot) * slotDuration / 60;
                const calculatedEnergy = Math.round(vessel.powerSupplyConnection * dockingTimeHours);
                if (vessel.energyRequired !== calculatedEnergy) {
                    setVessels(prev => prev.map(v => v.id === vessel.id ? { ...v, energyRequired: calculatedEnergy } : v));
                }
            } else if (vessel.coldIroningMode === 'both' && vessel.powerSupplyConnection && vessel.propulsionEnergy) {
                const dockingTimeHours = (vessel.departureSlot - vessel.arrivalSlot) * slotDuration / 60;
                const coldIroningEnergy = vessel.powerSupplyConnection * dockingTimeHours;
                const calculatedEnergy = Math.round(coldIroningEnergy + vessel.propulsionEnergy);
                if (vessel.energyRequired !== calculatedEnergy) {
                    setVessels(prev => prev.map(v => v.id === vessel.id ? { ...v, energyRequired: calculatedEnergy } : v));
                }
            }
        });
    }, [vessels, slotDuration, setVessels]);

    // Auto-scroll to first vessel start
    useEffect(() => {
        if (vessels.length > 0 && timelineRef.current) {
            const minArrival = Math.min(...vessels.map(v => v.arrivalSlot));
            if (minArrival < Infinity && minArrival > 0) {
                // Scroll to 2 hours before the first vessel
                const scrollToSlot = Math.max(0, minArrival - 8);
                const rect = timelineRef.current.getBoundingClientRect();
                const totalWidth = rect.width; // This might be unreliable if width is %, but let's try
                // Better: rely on parent scrollLeft
                const parent = timelineRef.current.parentElement;
                if (parent) {
                    const scrollPercent = scrollToSlot / totalSlots;
                    // We need the scrollWidth of the content
                    const scrollWidth = parent.scrollWidth;
                    // Calculate target scroll position
                    const targetScroll = scrollWidth * scrollPercent;
                    parent.scrollTo({ left: targetScroll, behavior: 'smooth' });
                    console.log(`Auto-scrolling timeline to slot ${minArrival} (approx px: ${targetScroll})`);
                }
            }
        }
    }, [vessels, totalSlots]);

    const formatTime = useCallback((slot: number) => {
        // Assume 2024 for display consistency
        const startOfYearMs = Date.UTC(2024, 0, 1, 0, 0, 0);
        const slotMs = slotDuration * 60 * 1000;
        const dateObj = new Date(startOfYearMs + slot * slotMs);

        const pad = (n: number) => n.toString().padStart(2, '0');
        // Compact format for timeline: DD/MM HH:mm
        return `${pad(dateObj.getUTCDate())}/${pad(dateObj.getUTCMonth() + 1)} ${pad(dateObj.getUTCHours())}:${pad(dateObj.getUTCMinutes())}`;
    }, [slotDuration]);

    useEffect(() => {
        if (editingProfile) {
            if (editingProfile === 'grid') {
                if (!energyConfig.grid.priceProfile) {
                    const newProfile = Array(slotsPerDay).fill(energyConfig.grid.costPerMWh);
                    setEnergyConfig(prev => ({ ...prev, grid: { ...prev.grid, priceProfile: newProfile } }));
                }
            } else if (editingProfile === 'grid-capacity') {
                if (!energyConfig.grid.capacityProfile) {
                    const newProfile = Array(slotsPerDay).fill(1); // Default to 100% capacity
                    setEnergyConfig(prev => ({ ...prev, grid: { ...prev.grid, capacityProfile: newProfile } }));
                }
            } else {
                const config = editingProfile === 'solar' ? energyConfig.solar : energyConfig.wind;
                if (!config.customProfile) {
                    const newProfile = Array.from({ length: slotsPerDay }, (_, i) => {
                        const outputKw = editingProfile === 'solar'
                            ? calculateSolarOutput(i, 1000, config.efficiency, undefined, slotsPerDay, slotDuration / 60)
                            : calculateWindOutput(i, 1000, config.efficiency, (config as any).profileSeed, undefined, slotsPerDay);
                        return Math.min(1, Math.max(0, outputKw / 1000));
                    });
                    setEnergyConfig(prev => ({
                        ...prev,
                        [editingProfile]: { ...prev[editingProfile], customProfile: newProfile }
                    }));
                }
            }
        }
    }, [
        editingProfile,
        slotsPerDay,
        slotDuration,
        energyConfig.grid.capacityProfile,
        energyConfig.grid.costPerMWh,
        energyConfig.grid.priceProfile,
        energyConfig.solar,
        energyConfig.wind,
        setEnergyConfig
    ]);

    const handleProfileDraw = (hourIndex: number, value: number) => {
        if (!editingProfile) return;
        let newValue = Math.max(0, Math.min(1, value));
        if (editingProfile === 'grid') newValue = newValue * MAX_PRICE_SCALE;

        setEnergyConfig(prev => {
            if (editingProfile === 'grid') {
                const currentProfile = [...(prev.grid.priceProfile || Array(slotsPerDay).fill(prev.grid.costPerMWh))];
                while (currentProfile.length < slotsPerDay) currentProfile.push(prev.grid.costPerMWh);
                for (let i = 0; i < slotsPerHour; i++) {
                    const idx = hourIndex * slotsPerHour + i;
                    if (idx < slotsPerDay) currentProfile[idx] = newValue;
                }
                return { ...prev, grid: { ...prev.grid, priceProfile: currentProfile } };
            } else if (editingProfile === 'grid-capacity') {
                const currentProfile = [...(prev.grid.capacityProfile || Array(slotsPerDay).fill(1))];
                while (currentProfile.length < slotsPerDay) currentProfile.push(1);
                for (let i = 0; i < slotsPerHour; i++) {
                    const idx = hourIndex * slotsPerHour + i;
                    if (idx < slotsPerDay) currentProfile[idx] = newValue;
                }
                return { ...prev, grid: { ...prev.grid, capacityProfile: currentProfile } };
            } else {
                const profileKey = editingProfile as 'solar' | 'wind';
                const currentProfile = [...(prev[profileKey].customProfile || Array(slotsPerDay).fill(0))];
                while (currentProfile.length < slotsPerDay) currentProfile.push(0);

                for (let i = 0; i < slotsPerHour; i++) {
                    const idx = hourIndex * slotsPerHour + i;
                    if (idx < slotsPerDay) currentProfile[idx] = newValue;
                }
                return { ...prev, [profileKey]: { ...prev[profileKey], customProfile: currentProfile } };
            }
        });
    };

    const handleDragStart = (e: React.MouseEvent, id: number, type: 'move' | 'start' | 'end') => {
        e.stopPropagation();
        const vessel = vessels.find(v => v.id === id);
        if (!vessel) return;
        draggingRef.current = {
            id,
            type,
            startX: e.clientX,
            startY: e.clientY,
            initialArrival: vessel.arrivalSlot,
            initialDeparture: vessel.departureSlot,
            initialRow: vessel.rowPosition ?? 0
        };
        setSelectedVesselId(id);
        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseup', handleMouseUp);
    };

    const handleMouseMove = (e: MouseEvent) => {
        if (!draggingRef.current || !timelineRef.current) return;
        const { id, type, startX, startY, initialArrival, initialDeparture, initialRow } = draggingRef.current;
        const rect = timelineRef.current.getBoundingClientRect();
        const slotWidth = rect.width / totalSlots;
        const deltaSlots = Math.round((e.clientX - startX) / slotWidth);

        // Calculate vertical row change
        const rowHeight = 60; // Height of each row
        const deltaY = e.clientY - startY;
        const deltaRows = Math.round(deltaY / rowHeight);
        const newRow = Math.max(0, Math.min(19, initialRow + deltaRows)); // Max 20 rows (0-19)

        setVessels(prev => prev.map(v => {
            if (v.id !== id) return v;
            let newArrival = v.arrivalSlot;
            let newDeparture = v.departureSlot;
            const duration = initialDeparture - initialArrival;

            if (type === 'move') {
                newArrival = Math.max(0, Math.min(totalSlots - duration, initialArrival + deltaSlots));
                newDeparture = newArrival + duration;
                return { ...v, arrivalSlot: newArrival, departureSlot: newDeparture, rowPosition: newRow };
            } else if (type === 'start') {
                newArrival = Math.max(0, Math.min(initialDeparture - 1, initialArrival + deltaSlots));
            } else if (type === 'end') {
                newDeparture = Math.max(initialArrival + 1, Math.min(totalSlots, initialDeparture + deltaSlots));
            }
            return { ...v, arrivalSlot: newArrival, departureSlot: newDeparture };
        }));
    };

    const handleMouseUp = () => {
        draggingRef.current = null;
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
    };

    // --- SAVE & LOAD LOGIC ---

    const handleSaveToDatabase = async () => {
        setIsSavingDb(true);
        try {
            const name = `Scenario ${new Date().toLocaleString()}`;
            const description = `Saved from Scenario Editor on ${new Date().toLocaleString()}`;
            await scenarios.saveScenario(name, description, vessels, energyConfig);
            alert("✅ Scenario saved to Cloud Database!");
        } catch (err) {
            console.error(err);
            alert("❌ Failed to save to Cloud Database.");
        } finally {
            setIsSavingDb(false);
        }
    };

    const handleLoadFromDatabase = async () => {
        try {
            const scenarioList = await scenarios.listScenarios();
            setDbScenarios(scenarioList || []);
            setShowLoadModal(true);
        } catch (err) {
            console.error(err);
            alert("❌ Failed to fetch scenarios from Cloud.");
        }
    };

    const loadDbScenario = async (id: number) => {
        try {
            const scenario = await scenarios.getScenario(id);
            if (scenario) {
                setVessels(scenario.vessels || []);
                setEnergyConfig(scenario.energy_config || energyConfig);
                setShowLoadModal(false);
                alert(`✅ Loaded scenario: ${scenario.name}`);
            }
        } catch (err) {
            console.error(err);
            alert("❌ Failed to load scenario details.");
        }
    };

    const handleSaveLocal = () => {
        const scenario = { vessels, energyConfig };
        localStorage.setItem('portOptimaScenario', JSON.stringify(scenario));
        alert("✅ Scenario saved to Browser Storage.");
    };

    const handleLoadLocal = () => {
        const saved = localStorage.getItem('portOptimaScenario');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (parsed.vessels) setVessels(parsed.vessels);
                if (parsed.energyConfig) setEnergyConfig(parsed.energyConfig);
                alert("✅ Scenario loaded from Browser Storage.");
            } catch (e) {
                alert("❌ Failed to parse saved scenario.");
            }
        } else {
            alert("ℹ️ No saved scenario found in this browser.");
        }
    };

    const handleExportJson = () => {
        const scenario = { vessels, energyConfig };
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(scenario, null, 2));
        const downloadAnchorNode = document.createElement('a');
        downloadAnchorNode.setAttribute("href", dataStr);
        downloadAnchorNode.setAttribute("download", `port_scenario_${new Date().toISOString().slice(0, 10)}.json`);
        document.body.appendChild(downloadAnchorNode);
        downloadAnchorNode.click();
        downloadAnchorNode.remove();
    };

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const result = event.target?.result as string;
                if (file.name.toLowerCase().endsWith('.csv')) {
                    const newVessels = parseCSV(result);
                    if (newVessels.length > 0) setVessels(newVessels);
                    else alert("No valid vessel data found in CSV.");
                    return;
                }
                const json = JSON.parse(result);
                if (Array.isArray(json)) {
                    setVessels(json.map((v: any) => ({ ...v, id: v.id || Date.now() + Math.random(), status: 'scheduled' })));
                } else if (json.vessels && json.energyConfig) {
                    setVessels(json.vessels);
                    setEnergyConfig(json.energyConfig);
                }
            } catch (err) { alert("Invalid file format."); }
            e.target.value = '';
        };
        reader.readAsText(file);
    };

    const handleFullYearVesselUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            const parsed = parseFullYearVesselScheduleCsv(text, new Date().getFullYear());
            if (parsed.length === 0) {
                setFleetUploadStatus(`No vessels detected in ${file.name}`);
                return;
            }
            setVessels(parsed);
            setFleetUploadStatus(`Loaded ${parsed.length.toLocaleString()} vessels from ${file.name}`);
        } catch (err) {
            console.error('Failed to load vessel schedule', err);
            setFleetUploadStatus(`Failed to load ${file.name}`);
        }
    };

    const handleTimeseriesProfileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            const timeseries = parseFullYearTimeseriesCsv(text);
            if (timeseries.length === 0) {
                setTimeseriesUploadStatus(`No rows detected in ${file.name}`);
                return;
            }
            const derived = deriveEnergyConfigFromTimeseries(timeseries);
            setEnergyConfig(prev => ({
                ...prev,
                timeStepDurationMinutes: derived.timeStepDurationMinutes ?? prev.timeStepDurationMinutes,
                grid: {
                    ...prev.grid,
                    capacity: derived.grid.capacity,
                    costPerMWh: derived.grid.costPerMWh,
                    priceProfile: derived.grid.priceProfile,
                    capacityProfile: derived.grid.capacityProfile
                },
                solar: {
                    ...prev.solar,
                    capacity: derived.solar.capacity,
                    efficiency: derived.solar.efficiency,
                    customProfile: derived.solar.customProfile
                },
                wind: {
                    ...prev.wind,
                    capacity: derived.wind.capacity,
                    efficiency: derived.wind.efficiency,
                    profileSeed: derived.wind.profileSeed,
                    customProfile: derived.wind.customProfile
                }
            }));
            setTimeseriesUploadStatus(`Loaded ${timeseries.length.toLocaleString()} slots from ${file.name}`);
        } catch (err) {
            console.error('Failed to load timeseries', err);
            setTimeseriesUploadStatus(`Failed to load ${file.name}`);
        }
    };

    const energyPreviewData = useMemo(() => {
        return Array.from({ length: slotsPerDay }, (_, i) => ({
            slot: i, time: formatTime(i),
            solar: calculateSolarOutput(i, energyConfig.solar.capacity * 1000, energyConfig.solar.efficiency, energyConfig.solar.customProfile, slotsPerDay, slotDuration / 60),
            wind: calculateWindOutput(i, energyConfig.wind.capacity * 1000, energyConfig.wind.efficiency, energyConfig.wind.profileSeed, energyConfig.wind.customProfile, slotsPerDay),
            price: energyConfig.grid.priceProfile ? energyConfig.grid.priceProfile[i] : energyConfig.grid.costPerMWh,
            gridCapacity: energyConfig.grid.capacityProfile ? energyConfig.grid.capacityProfile[i] : 1
        }));
    }, [energyConfig, slotsPerDay, slotDuration, formatTime]);

    const selectedVessel = vessels.find(v => v.id === selectedVesselId);

    return (
        <div className="flex flex-col gap-6 h-[calc(100vh-8rem)] animate-in fade-in duration-500 relative">
            {showLoadModal && (
                <div className="absolute inset-0 z-[100] bg-white/80 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-gray-50 border border-gray-300 rounded-xl shadow-2xl max-w-lg w-full max-h-[80vh] flex flex-col">
                        <div className="p-4 border-b border-gray-300 flex justify-between items-center">
                            <h3 className="font-bold text-lg text-gray-900">Load Scenario</h3>
                            <button onClick={() => setShowLoadModal(false)} className="text-gray-600 hover:text-gray-900"><X className="w-5 h-5" /></button>
                        </div>
                        <div className="flex-1 overflow-y-auto p-2 space-y-2">
                            {dbScenarios.map(s => (
                                <button key={s.id} onClick={() => loadDbScenario(s.id)} className="w-full text-left p-3 hover:bg-white border border-gray-200 rounded-lg border border-transparent hover:border-gray-300 transition-all group">
                                    <div className="flex justify-between items-start">
                                        <span className="font-bold text-natpower-600 group-hover:text-natpower-700">{s.name}</span>
                                        <span className="text-xs text-gray-600">{new Date(s.created_at).toLocaleDateString()}</span>
                                    </div>
                                    <p className="text-xs text-gray-600 mt-1 line-clamp-2">{s.description || 'No description'}</p>
                                </button>
                            ))}
                            {dbScenarios.length === 0 && <div className="p-8 text-center text-gray-600">No scenarios found.</div>}
                        </div>
                    </div>
                </div>
            )}

            {/* --- Visual Timeline Editor --- */}
            <div className="bg-white border border-gray-300 rounded-xl shadow-xl flex flex-col flex-1 overflow-hidden">
                <div className="p-4 border-b border-gray-300 flex justify-between items-center bg-gray-50/50">
                    <div className="flex items-center gap-3">
                        <Ship className="w-5 h-5 text-natpower-600" />
                        <h3 className="font-bold text-gray-900 hidden md:block">Fleet Editor</h3>
                    </div>

                    <div className="flex items-center gap-2">
                        {/* Save/Load Group */}
                        <div className="flex items-center gap-0.5 bg-white border border-gray-200/80 rounded-lg p-1 mr-2 border border-gray-300">
                            <button onClick={handleSaveToDatabase} disabled={isSavingDb} className="p-2 hover:bg-gray-100 rounded text-natpower-600 hover:text-gray-900 group relative" title="Save to Cloud">
                                <Cloud className="w-4 h-4" />
                                <span className="absolute top-full mt-1 left-1/2 -translate-x-1/2 text-[10px] bg-black px-2 py-1 rounded opacity-0 group-hover:opacity-100 whitespace-nowrap z-50 pointer-events-none">Save Cloud</span>
                            </button>
                            <button onClick={handleLoadFromDatabase} className="p-2 hover:bg-gray-100 rounded text-natpower-600 hover:text-gray-900 group relative" title="Load from Cloud">
                                <Database className="w-4 h-4" />
                                <span className="absolute top-full mt-1 left-1/2 -translate-x-1/2 text-[10px] bg-black px-2 py-1 rounded opacity-0 group-hover:opacity-100 whitespace-nowrap z-50 pointer-events-none">Load Cloud</span>
                            </button>
                            <div className="w-px h-4 bg-gray-300 mx-1"></div>
                            <button onClick={handleLoadLocal} className="p-2 hover:bg-gray-100 rounded text-gray-600 hover:text-gray-900 group relative" title="Load from Browser">
                                <HardDrive className="w-4 h-4" />
                                <span className="absolute top-full mt-1 left-1/2 -translate-x-1/2 text-[10px] bg-black px-2 py-1 rounded opacity-0 group-hover:opacity-100 whitespace-nowrap z-50 pointer-events-none">Load Browser</span>
                            </button>
                            <button onClick={handleSaveLocal} className="p-2 hover:bg-gray-100 rounded text-gray-600 hover:text-gray-900 group relative" title="Save to Browser">
                                <Save className="w-4 h-4" />
                                <span className="absolute top-full mt-1 left-1/2 -translate-x-1/2 text-[10px] bg-black px-2 py-1 rounded opacity-0 group-hover:opacity-100 whitespace-nowrap z-50 pointer-events-none">Save Browser</span>
                            </button>
                            <div className="w-px h-4 bg-gray-300 mx-1"></div>
                            <button onClick={handleExportJson} className="p-2 hover:bg-gray-100 rounded text-gray-600 hover:text-gray-900 group relative" title="Download JSON">
                                <Download className="w-4 h-4" />
                                <span className="absolute top-full mt-1 left-1/2 -translate-x-1/2 text-[10px] bg-black px-2 py-1 rounded opacity-0 group-hover:opacity-100 whitespace-nowrap z-50 pointer-events-none">Export File</span>
                            </button>
                            <label className="p-2 hover:bg-gray-100 rounded text-gray-600 hover:text-gray-900 cursor-pointer group relative" title="Import JSON/CSV">
                                <Upload className="w-4 h-4" />
                                <input type="file" accept=".json,.csv" className="hidden" onChange={handleFileUpload} />
                                <span className="absolute top-full mt-1 left-1/2 -translate-x-1/2 text-[10px] bg-black px-2 py-1 rounded opacity-0 group-hover:opacity-100 whitespace-nowrap z-50 pointer-events-none">Import File</span>
                            </label>
                        </div>

                        {/* Port Selection Dropdown */}
                        <div className="relative group">
                            <button
                                className="flex items-center gap-1 px-2 py-1 bg-indigo-50 border border-indigo-300 rounded text-indigo-700 hover:text-gray-900 cursor-pointer text-xs"
                                title={selectedPort ? `Selected: ${selectedPort.port_name}` : 'Select a port'}
                            >
                                <Ship className="w-3 h-3" />
                                {selectedPort ? selectedPort.port_name.substring(0, 15) + (selectedPort.port_name.length > 15 ? '...' : '') : 'Select Port'}
                            </button>
                            <div className="absolute left-0 top-full mt-1 bg-gray-50 border border-gray-300 rounded-lg shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50 min-w-[280px] max-h-[300px] overflow-hidden">
                                <div className="p-2 border-b border-gray-300">
                                    <input
                                        type="text"
                                        placeholder="Search ports..."
                                        value={portSearchQuery}
                                        onChange={(e) => setPortSearchQuery(e.target.value)}
                                        onClick={(e) => e.stopPropagation()}
                                        className="w-full bg-white border border-gray-300 rounded px-2 py-1 text-xs text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-natpower-500"
                                    />
                                </div>
                                <div className="max-h-[220px] overflow-y-auto">
                                    {portsLoading ? (
                                        <div className="p-3 text-center text-gray-600 text-xs">Loading ports...</div>
                                    ) : portsError ? (
                                        <div className="p-3 text-center text-red-400 text-xs">{portsError}</div>
                                    ) : filteredPorts.length === 0 ? (
                                        <div className="p-3 text-center text-gray-600 text-xs">No ports found</div>
                                    ) : (
                                        filteredPorts.map(port => (
                                            <button
                                                key={port.port_id}
                                                onClick={() => {
                                                    setSelectedPort(port);
                                                    setFleetUploadStatus(`Port selected: ${port.port_name}, ${port.country}`);
                                                }}
                                                className={`w-full text-left px-3 py-2 text-xs hover:bg-white border border-gray-200 flex flex-col ${selectedPort?.port_id === port.port_id ? 'bg-indigo-50 text-indigo-700' : 'text-gray-700'}`}
                                            >
                                                <span className="font-medium">{port.port_name}</span>
                                                <span className="text-[10px] text-gray-600">{port.country} • {port.area}</span>
                                            </button>
                                        ))
                                    )}
                                </div>
                                {ports.length > 100 && !portSearchQuery && (
                                    <div className="p-2 border-t border-gray-300 text-center text-[10px] text-gray-600">
                                        Showing 100 of {ports.length} ports. Search to find more.
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* View Map Button - shows when port is selected */}
                        {selectedPort && (
                            <button
                                onClick={() => setShowPortMap(!showPortMap)}
                                className={`flex items-center gap-1 px-2 py-1 ${showPortMap ? 'bg-green-600' : 'bg-green-50'} border border-green-300 rounded text-green-700 hover:text-gray-900 text-xs`}
                                title={`View ${selectedPort.port_name} on map`}
                            >
                                🗺️ {showPortMap ? 'Hide' : 'Map'}
                            </button>
                        )}


                        <label className="flex items-center gap-1 px-2 py-1 bg-gray-50/60 border border-gray-300 rounded text-gray-600 hover:text-gray-900 cursor-pointer text-xs" title="Load full-year vessel schedule CSV">
                            <Calendar className="w-3 h-3" />
                            Full-year CSV
                            <input type="file" accept=".csv" className="hidden" onChange={handleFullYearVesselUpload} />
                        </label>

                        <button
                            onClick={() => {
                                // Find next available row
                                const usedRows = vessels.map(v => v.rowPosition ?? 0);
                                const nextRow = usedRows.length > 0 ? Math.max(...usedRows) + 1 : 0;
                                const newVessel: Vessel = {
                                    id: Date.now(), name: `Vessel ${vessels.length + 1}`, type: 'Container',
                                    arrivalSlot: 32, departureSlot: 64, energyRequired: 20000, maxChargeRate: 3000,
                                    priority: 3, status: 'scheduled', energyDelivered: 0, chargingRate: 0,
                                    color: `hsl(${Math.random() * 360}, 70%, 50%)`,
                                    rowPosition: Math.min(nextRow, 19),
                                    coldIroningMode: 'coldIroningOnly',
                                    powerSupplyConnection: 500
                                };
                                setVessels([...vessels, newVessel]);
                                setSelectedVesselId(newVessel.id);
                            }}
                            className="flex items-center gap-2 px-3 py-1.5 bg-natpower-600 hover:bg-natpower-700 rounded-lg text-xs font-bold text-white"
                        >
                            <Plus className="w-4 h-4" /> <span className="hidden sm:inline">Add</span>
                        </button>
                    </div>
                </div>

                {/* Timeline */}
                <div className="flex-1 overflow-x-auto overflow-y-hidden relative select-none bg-gray-50/30">
                    <div ref={timelineRef} className="h-full relative" style={{ width: `${daysToShow * 300}px` }}>
                        <div className="absolute inset-0 pointer-events-none flex">
                            {Array.from({ length: daysToShow }).map((_, d) => {
                                // Explicitly use 2024 base year for consistent date rendering
                                const date = new Date(Date.UTC(2024, 0, d + 1));
                                const dateStr = date.toLocaleDateString('en-GB', { month: 'short', day: 'numeric', weekday: 'short' }); // "Mon, Jan 1"

                                return (
                                    <div key={d} className="flex-1 border-r border-gray-300/50 relative" style={{ minWidth: '300px' }}>
                                        <div className="absolute top-0 left-2 text-xs font-bold text-gray-600 uppercase tracking-widest mt-1 bg-gray-50/80 px-2 py-0.5 rounded border border-gray-300/50 shadow-sm z-20">
                                            {dateStr}
                                        </div>
                                        <div className="flex w-full h-full">
                                            {Array.from({ length: 24 }).map((_, h) => (
                                                <div key={h} className="flex-1 border-r border-gray-300/20 flex flex-col items-center">
                                                    <span className="text-[9px] text-gray-700 mt-6">{h % 6 === 0 ? `${h.toString().padStart(2, '0')}:00` : ''}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        <div className="relative z-10 h-full pt-10 px-0">
                            {vessels.map((vessel) => {
                                const startPercent = (vessel.arrivalSlot / totalSlots) * 100;
                                const widthPercent = ((vessel.departureSlot - vessel.arrivalSlot) / totalSlots) * 100;
                                const isSelected = selectedVesselId === vessel.id;

                                // Auto-assign row position based on vessel type if not set
                                const typeRowOffsetMap: Partial<Record<Vessel['type'], number>> = {
                                    Container: 0,
                                    Tanker: 0,
                                    Ferry: 0,
                                    Cruise: 0,
                                    Tug: 0,
                                    RoRo: 0,
                                    Bulk: 0,
                                    'General Cargo': 0,
                                    Reefer: 0
                                };
                                const typeRowOffset = typeRowOffsetMap[vessel.type] ?? 0;
                                const defaultRow = vessel.rowPosition === undefined ? (vessel.id % 10) + typeRowOffset : vessel.rowPosition;
                                const rowOffset = defaultRow * 60; // 60px per row for better spacing

                                return (
                                    <div
                                        key={vessel.id}
                                        className={`absolute h-12 rounded-md shadow-lg flex items-center px-3 cursor-move overflow-hidden transition-all group ${isSelected ? 'ring-2 ring-white z-20' : 'z-10 hover:brightness-110'}`}
                                        style={{
                                            left: `${startPercent}%`,
                                            width: `${Math.max(widthPercent, 0.2)}%`,
                                            top: `${rowOffset + 10}px`,
                                            backgroundColor: isSelected ? vessel.color : `${vessel.color}cc`
                                        }}
                                        onClick={(e) => { e.stopPropagation(); setSelectedVesselId(vessel.id); }}
                                        onMouseDown={(e) => handleDragStart(e, vessel.id, 'move')}
                                        title={`${vessel.name} (${vessel.type}) - Row ${defaultRow + 1}`}
                                    >
                                        <GripVertical className="w-3 h-3 text-black/40 mr-1 flex-shrink-0" />
                                        <div className="flex flex-col leading-none min-w-0">
                                            <span className="text-[10px] font-bold text-gray-900 truncate drop-shadow-md">{vessel.name}</span>
                                            <span className="text-[8px] text-gray-700 truncate drop-shadow-md">{vessel.type} • {formatTime(vessel.arrivalSlot)}</span>
                                        </div>
                                        <div className="absolute left-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-gray-200 flex items-center justify-center opacity-0 group-hover:opacity-100" onMouseDown={(e) => handleDragStart(e, vessel.id, 'start')} />
                                        <div className="absolute right-0 top-0 bottom-0 w-2 cursor-col-resize hover:bg-gray-200 flex items-center justify-center opacity-0 group-hover:opacity-100" onMouseDown={(e) => handleDragStart(e, vessel.id, 'end')} />
                                    </div>
                                );
                            })}
                        </div>
                        {fleetUploadStatus && (
                            <p className="mt-2 text-[11px] text-natpower-600">{fleetUploadStatus}</p>
                        )}
                    </div>
                </div>
            </div>

            {/* Port Map Panel */}
            {showPortMap && selectedPort && (
                <div className="bg-white border border-gray-300 rounded-xl shadow-xl overflow-hidden">
                    <div className="p-3 border-b border-gray-300 flex justify-between items-center bg-gray-50/50">
                        <div className="flex items-center gap-2">
                            <MapPin className="w-4 h-4 text-green-600" />
                            <span className="font-bold text-gray-900 text-sm">{selectedPort.port_name}</span>
                            <span className="text-xs text-gray-600">• {selectedPort.country}</span>
                        </div>
                        <button
                            onClick={() => setShowPortMap(false)}
                            className="p-1 hover:bg-gray-100 rounded text-gray-600 hover:text-gray-900"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                    <div className="h-[350px] relative">
                        {mapLoading ? (
                            <div className="absolute inset-0 flex items-center justify-center bg-gray-50">
                                <div className="text-gray-600 text-sm">Loading map...</div>
                            </div>
                        ) : (
                            <MapContainer
                                center={[0, 0]}
                                zoom={2}
                                style={{ height: '100%', width: '100%' }}
                                className="z-0"
                            >
                                <TileLayer
                                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                                />
                                {portGeoJSON && (
                                    <GeoJSON
                                        key={selectedPort.port_id}
                                        data={portGeoJSON}
                                        style={() => ({
                                            color: '#22d3ee',
                                            weight: 2,
                                            fillColor: '#22d3ee',
                                            fillOpacity: 0.2
                                        })}
                                    />
                                )}
                                {/* Display terminals from location info */}
                                {locationInfo?.terminals?.map((terminal: any, idx: number) => (
                                    terminal.latitude && terminal.longitude && (
                                        <CircleMarker
                                            key={`terminal-${idx}`}
                                            center={[terminal.latitude, terminal.longitude]}
                                            radius={8}
                                            pathOptions={{ color: '#f97316', fillColor: '#f97316', fillOpacity: 0.8 }}
                                        >
                                            <Popup>
                                                <div className="text-sm">
                                                    <strong>🏭 Terminal</strong><br />
                                                    {terminal.name || terminal.terminal_name || 'Terminal ' + (idx + 1)}
                                                </div>
                                            </Popup>
                                        </CircleMarker>
                                    )
                                ))}
                                {/* Display berths from location info */}
                                {locationInfo?.berths?.map((berth: any, idx: number) => (
                                    berth.latitude && berth.longitude && (
                                        <CircleMarker
                                            key={`berth-${idx}`}
                                            center={[berth.latitude, berth.longitude]}
                                            radius={6}
                                            pathOptions={{ color: '#22c55e', fillColor: '#22c55e', fillOpacity: 0.8 }}
                                        >
                                            <Popup>
                                                <div className="text-sm">
                                                    <strong>⚓ Berth</strong><br />
                                                    {berth.name || berth.berth_name || 'Berth ' + (idx + 1)}
                                                </div>
                                            </Popup>
                                        </CircleMarker>
                                    )
                                ))}
                                {/* Display locations if available */}
                                {Array.isArray(locationInfo) && locationInfo.map((loc: any, idx: number) => (
                                    loc.latitude && loc.longitude && (
                                        <CircleMarker
                                            key={`loc-${idx}`}
                                            center={[loc.latitude, loc.longitude]}
                                            radius={7}
                                            pathOptions={{
                                                color: loc.type === 'terminal' ? '#f97316' : loc.type === 'berth' ? '#22c55e' : '#a855f7',
                                                fillColor: loc.type === 'terminal' ? '#f97316' : loc.type === 'berth' ? '#22c55e' : '#a855f7',
                                                fillOpacity: 0.8
                                            }}
                                        >
                                            <Popup>
                                                <div className="text-sm">
                                                    <strong>{loc.type === 'terminal' ? '🏭' : loc.type === 'berth' ? '⚓' : '📍'} {loc.type || 'Location'}</strong><br />
                                                    {loc.name || loc.location_name || 'Location ' + (idx + 1)}
                                                </div>
                                            </Popup>
                                        </CircleMarker>
                                    )
                                ))}
                                {portGeoJSON && <FitBounds geoJSON={portGeoJSON} />}
                            </MapContainer>
                        )}
                        {/* Legend */}
                        <div className="absolute bottom-2 right-2 bg-white border border-gray-200/90 border border-gray-300 rounded px-2 py-1 text-[10px] text-gray-700 z-[1000]">
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-cyan-400"></span> Port</span>
                                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-orange-500"></span> Terminal</span>
                                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500"></span> Berth</span>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* --- Details & Config --- */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 h-auto md:h-72">
                {/* Vessel Editor */}
                <div className="bg-white border border-gray-300 rounded-xl p-5 shadow-lg overflow-y-auto">
                    <h4 className="text-sm font-bold text-gray-600 uppercase mb-4 flex items-center justify-between">
                        Vessel Configuration
                        {selectedVessel && (
                            <div className="flex items-center gap-1">
                                <div className="relative group">
                                    <button
                                        className={`p-1.5 rounded transition-colors ${selectedVessel.coldIroningMode === 'both' ? 'bg-green-600 text-white' : 'bg-natpower-600 text-white'} hover:opacity-80`}
                                        title={selectedVessel.coldIroningMode === 'both' ? 'Cold Ironing + Propulsion' : 'Cold Ironing Only'}
                                    >
                                        <Zap className="w-4 h-4" />
                                    </button>
                                    <div className="absolute right-0 top-full mt-1 bg-gray-50 border border-gray-300 rounded-lg shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50 min-w-[180px]">
                                        <div className="p-2 text-xs text-gray-600 border-b border-gray-300">Power Supply Mode</div>
                                        <button
                                            onClick={() => setVessels(v => v.map(i => i.id === selectedVessel.id ? { ...i, coldIroningMode: 'coldIroningOnly' } : i))}
                                            className={`w-full text-left px-3 py-2 text-sm hover:bg-white border border-gray-200 flex items-center gap-2 ${selectedVessel.coldIroningMode !== 'both' ? 'text-natpower-600' : 'text-gray-700'}`}
                                        >
                                            🔌 Cold Ironing Only
                                            {selectedVessel.coldIroningMode !== 'both' && <span className="ml-auto text-natpower-600">✓</span>}
                                        </button>
                                        <button
                                            onClick={() => setVessels(v => v.map(i => i.id === selectedVessel.id ? { ...i, coldIroningMode: 'both' } : i))}
                                            className={`w-full text-left px-3 py-2 text-sm hover:bg-white border border-gray-200 flex items-center gap-2 ${selectedVessel.coldIroningMode === 'both' ? 'text-green-600' : 'text-gray-700'}`}
                                        >
                                            🔌⚡ Cold Ironing + Propulsion
                                            {selectedVessel.coldIroningMode === 'both' && <span className="ml-auto text-green-600">✓</span>}
                                        </button>
                                    </div>
                                </div>
                                <button onClick={() => { setVessels(prev => prev.filter(v => v.id !== selectedVessel!.id)); setSelectedVesselId(null); }} className="text-red-400 hover:bg-red-900/30 p-1 rounded"><Trash2 className="w-4 h-4" /></button>
                            </div>
                        )}
                    </h4>
                    {selectedVessel ? (
                        <div className="space-y-6">
                            {/* Basic Information */}
                            <div className="space-y-3">
                                <h5 className="text-xs font-semibold text-gray-600 uppercase border-b border-gray-300/50 pb-2">Basic Information</h5>
                                <div>
                                    <label className="text-xs text-gray-600 mb-1 block">Vessel Name</label>
                                    <input type="text" value={selectedVessel.name} onChange={(e) => setVessels(v => v.map(i => i.id === selectedVessel.id ? { ...i, name: e.target.value } : i))} className="w-full bg-gray-50 border border-gray-300 rounded px-3 py-2 text-sm text-gray-900 focus:ring-2 focus:ring-natpower-500 outline-none" />
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="text-xs text-gray-600 mb-1 block">Vessel Type</label>
                                        <select value={selectedVessel.type} onChange={(e) => setVessels(v => v.map(i => i.id === selectedVessel.id ? { ...i, type: e.target.value as any } : i))} className="w-full bg-gray-50 border border-gray-300 rounded px-3 py-2 text-sm text-gray-900">
                                            <option value="Container">Container</option>
                                            <option value="Tanker">Tanker</option>
                                            <option value="Ferry">Ferry</option>
                                            <option value="Cruise">Cruise</option>
                                            <option value="Tug">Tug</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="text-xs text-gray-600 mb-1 block">Priority</label>
                                        <select value={selectedVessel.priority} onChange={(e) => setVessels(v => v.map(i => i.id === selectedVessel.id ? { ...i, priority: parseInt(e.target.value) } : i))} className="w-full bg-gray-50 border border-gray-300 rounded px-3 py-2 text-sm text-gray-900">
                                            <option value="1">Critical (1)</option>
                                            <option value="2">High (2)</option>
                                            <option value="3">Normal (3)</option>
                                            <option value="4">Low (4)</option>
                                            <option value="5">Lowest (5)</option>
                                        </select>
                                    </div>
                                </div>
                            </div>

                            {/* Timing Configuration */}
                            <div className="space-y-3">
                                <h5 className="text-xs font-semibold text-gray-600 uppercase border-b border-gray-300/50 pb-2">Docking Schedule</h5>
                                <div className="grid grid-cols-2 gap-3 bg-gray-50/30 p-3 rounded-lg">
                                    <div>
                                        <label className="text-xs text-gray-600 mb-1 flex items-center gap-1"><Calendar className="w-3 h-3" /> Arrival</label>
                                        <input
                                            type="datetime-local"
                                            className="w-full bg-white border border-gray-300 rounded px-2 py-1.5 text-xs text-gray-900 focus:outline-none focus:border-natpower-500"
                                            value={(() => {
                                                const d = new Date(Date.UTC(2024, 0, 1));
                                                d.setMinutes(d.getMinutes() + (selectedVessel.arrivalSlot * slotDuration));
                                                return d.toISOString().slice(0, 16);
                                            })()}
                                            onChange={(e) => {
                                                if (!e.target.value) return;
                                                const [datePart, timePart] = e.target.value.split('T');
                                                const [yy, mm, dd] = datePart.split('-').map(Number);
                                                const [hh, min] = timePart.split(':').map(Number);
                                                // Assuming 2024 base year for simulation consistency
                                                const targetMs = Date.UTC(2024, mm - 1, dd, hh, min);
                                                const startMs = Date.UTC(2024, 0, 1);
                                                const totalMinutes = (targetMs - startMs) / 1000 / 60;
                                                const newSlot = Math.round(totalMinutes / slotDuration);
                                                const duration = selectedVessel.departureSlot - selectedVessel.arrivalSlot;

                                                setVessels(v => v.map(i => i.id === selectedVessel.id ? {
                                                    ...i,
                                                    arrivalSlot: Math.max(0, newSlot),
                                                    departureSlot: Math.max(0, newSlot) + duration
                                                } : i));
                                            }}
                                        />
                                    </div>
                                    <div>
                                        <label className="text-xs text-gray-600 mb-1 flex items-center gap-1"><Calendar className="w-3 h-3" /> Departure</label>
                                        <input
                                            type="datetime-local"
                                            className="w-full bg-white border border-gray-300 rounded px-2 py-1.5 text-xs text-gray-900 focus:outline-none focus:border-natpower-500"
                                            value={(() => {
                                                const d = new Date(Date.UTC(2024, 0, 1));
                                                d.setMinutes(d.getMinutes() + (selectedVessel.departureSlot * slotDuration));
                                                return d.toISOString().slice(0, 16);
                                            })()}
                                            onChange={(e) => {
                                                if (!e.target.value) return;
                                                const [datePart, timePart] = e.target.value.split('T');
                                                const [yy, mm, dd] = datePart.split('-').map(Number);
                                                const [hh, min] = timePart.split(':').map(Number);

                                                const targetMs = Date.UTC(2024, mm - 1, dd, hh, min);
                                                const startMs = Date.UTC(2024, 0, 1);
                                                const totalMinutes = (targetMs - startMs) / 1000 / 60;
                                                const newSlot = Math.round(totalMinutes / slotDuration);

                                                setVessels(v => v.map(i => i.id === selectedVessel.id ? {
                                                    ...i,
                                                    departureSlot: Math.max(i.arrivalSlot + 1, newSlot)
                                                } : i));
                                            }}
                                        />
                                    </div>
                                </div>
                                <div className="bg-gray-50/20 p-3 rounded-lg">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs text-gray-600">Docking Duration:</span>
                                        <span className="text-sm font-medium text-natpower-600">{((selectedVessel.departureSlot - selectedVessel.arrivalSlot) * slotDuration / 60).toFixed(1)} hours</span>
                                    </div>
                                </div>
                            </div>

                            {/* Energy Configuration */}
                            <div className="space-y-3">
                                <h5 className="text-xs font-semibold text-gray-600 uppercase border-b border-gray-300/50 pb-2">Energy Requirements</h5>



                                {/* Energy Input Fields */}
                                <div className="bg-gray-50/30 p-3 rounded-lg space-y-3">
                                    {selectedVessel.coldIroningMode === 'both' ? (
                                        <>
                                            <div className="grid grid-cols-2 gap-3">
                                                <div>
                                                    <label className="text-xs text-gray-600 mb-1 block flex items-center gap-1">
                                                        <Zap className="w-3 h-3 text-blue-600" />
                                                        Cold Ironing Power (kW)
                                                    </label>
                                                    <input
                                                        type="number"
                                                        value={selectedVessel.powerSupplyConnection || ''}
                                                        onChange={(e) => setVessels(v => v.map(i => i.id === selectedVessel.id ? { ...i, powerSupplyConnection: parseFloat(e.target.value) || undefined } : i))}
                                                        className="w-full bg-white border border-gray-300 rounded px-3 py-2 text-sm text-gray-900 focus:ring-2 focus:ring-blue-500 outline-none"
                                                        placeholder="Constant shore power"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-xs text-gray-600 mb-1 block flex items-center gap-1">
                                                        <Battery className="w-3 h-3 text-green-600" />
                                                        Propulsion Energy (kWh)
                                                    </label>
                                                    <input
                                                        type="number"
                                                        value={selectedVessel.propulsionEnergy || ''}
                                                        onChange={(e) => setVessels(v => v.map(i => i.id === selectedVessel.id ? { ...i, propulsionEnergy: parseFloat(e.target.value) || undefined } : i))}
                                                        className="w-full bg-white border border-gray-300 rounded px-3 py-2 text-sm text-gray-900 focus:ring-2 focus:ring-green-500 outline-none"
                                                        placeholder="Variable propulsion demand"
                                                    />
                                                </div>
                                            </div>
                                            <div className="border-t border-gray-300/50 pt-3">
                                                <label className="text-xs text-gray-600 mb-1 block flex items-center gap-1">
                                                    <CheckCircle2 className="w-3 h-3 text-natpower-600" />
                                                    Total Energy Required (kWh)
                                                </label>
                                                <div className="bg-white border border-gray-300 rounded px-3 py-2 text-sm font-medium text-natpower-600">
                                                    {selectedVessel.powerSupplyConnection && selectedVessel.propulsionEnergy
                                                        ? `${(selectedVessel.powerSupplyConnection * ((selectedVessel.departureSlot - selectedVessel.arrivalSlot) * slotDuration / 60) + selectedVessel.propulsionEnergy).toFixed(1)} kWh`
                                                        : 'Enter power values above'
                                                    }
                                                </div>
                                            </div>
                                        </>
                                    ) : (
                                        <>
                                            <div>
                                                <label className="text-xs text-gray-600 mb-1 block flex items-center gap-1">
                                                    <Zap className="w-3 h-3 text-blue-600" />
                                                    Cold Ironing Power (kW)
                                                </label>
                                                <input
                                                    type="number"
                                                    value={selectedVessel.powerSupplyConnection || ''}
                                                    onChange={(e) => setVessels(v => v.map(i => i.id === selectedVessel.id ? { ...i, powerSupplyConnection: parseFloat(e.target.value) || undefined } : i))}
                                                    className="w-full bg-white border border-gray-300 rounded px-3 py-2 text-sm text-gray-900 focus:ring-2 focus:ring-blue-500 outline-none"
                                                    placeholder="Shore power connection"
                                                />
                                            </div>
                                            <div className="border-t border-gray-300/50 pt-3">
                                                <label className="text-xs text-gray-600 mb-1 block flex items-center gap-1">
                                                    <CheckCircle2 className="w-3 h-3 text-natpower-600" />
                                                    Calculated Energy Required (kWh)
                                                </label>
                                                <div className="bg-white border border-gray-300 rounded px-3 py-2 text-sm font-medium text-natpower-600">
                                                    {selectedVessel.powerSupplyConnection
                                                        ? `${(selectedVessel.powerSupplyConnection * ((selectedVessel.departureSlot - selectedVessel.arrivalSlot) * slotDuration / 60)).toFixed(1)} kWh`
                                                        : 'Enter power above'
                                                    }
                                                </div>
                                            </div>
                                        </>
                                    )}
                                </div>

                                {/* Charging Configuration */}
                                <div>
                                    <label className="text-xs text-gray-600 mb-1 block flex items-center gap-1">
                                        <Battery className="w-3 h-3 text-orange-400" />
                                        Max Charging Rate (kW)
                                    </label>
                                    <input
                                        type="number"
                                        value={selectedVessel.maxChargeRate}
                                        onChange={(e) => setVessels(v => v.map(i => i.id === selectedVessel.id ? { ...i, maxChargeRate: parseInt(e.target.value) } : i))}
                                        className="w-full bg-gray-50 border border-gray-300 rounded px-3 py-2 text-sm text-gray-900 focus:ring-2 focus:ring-orange-500 outline-none"
                                    />
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="h-full flex flex-col items-center justify-center text-slate-600 space-y-2"><Ship className="w-8 h-8 opacity-20" /><p className="text-sm">Select a vessel</p></div>
                    )}
                </div>

                {/* Energy Config */}
                <div className="md:col-span-2 bg-white border border-gray-300 rounded-xl p-5 shadow-lg flex flex-col md:flex-row gap-6 relative overflow-hidden">
                    <div className="flex-1 space-y-4 overflow-y-auto pr-2">

                        {/* Simulation Settings */}
                        <div className="bg-gray-50/30 p-3 rounded-lg border border-gray-300/30 space-y-2">
                            <h5 className="text-xs font-bold text-gray-600 uppercase flex items-center gap-2"><Clock className="w-3 h-3" /> Simulation Settings</h5>
                            <div>
                                <label className="text-[10px] text-gray-600 uppercase">Time Step Duration</label>
                                <select
                                    value={energyConfig.timeStepDurationMinutes || 15}
                                    onChange={(e) => setEnergyConfig(prev => ({ ...prev, timeStepDurationMinutes: parseInt(e.target.value) }))}
                                    className="w-full bg-white border border-gray-300 rounded px-2 py-1 text-xs text-gray-900 focus:ring-1 focus:ring-natpower-500 outline-none"
                                >
                                    <option value="15">15 Minutes (Standard)</option>
                                    <option value="30">30 Minutes</option>
                                    <option value="60">60 Minutes (Hourly)</option>
                                </select>
                            </div>
                            <div>
                                <label className="text-[10px] text-gray-600 uppercase">Energy profile & price CSV</label>
                                <input
                                    type="file"
                                    accept=".csv"
                                    onChange={handleTimeseriesProfileUpload}
                                    className="w-full bg-white border border-gray-300 rounded px-2 py-1 text-xs text-gray-900 mt-1"
                                />
                                {timeseriesUploadStatus && (
                                    <p className="text-[11px] text-natpower-600 mt-1">{timeseriesUploadStatus}</p>
                                )}
                            </div>
                        </div>

                        <div className={`p-3 rounded-lg border ${editingProfile === 'solar' ? 'bg-yellow-500/10 border-yellow-500/50' : 'bg-gray-50/30 border-gray-300/30'}`}>
                            <div className="flex justify-between items-center mb-1">
                                <span className="flex items-center gap-2 text-sm text-yellow-600 font-medium"><Sun className="w-4 h-4" /> Solar PV</span>
                                <div className="flex items-center gap-2">
                                    <button onClick={() => setEditingProfile(editingProfile === 'solar' ? null : 'solar')} className={`p-1 rounded ${editingProfile === 'solar' ? 'text-yellow-600 bg-gray-200' : 'text-gray-600'}`}><PenTool className="w-3 h-3" /></button>
                                    <span className="text-xs text-gray-900 bg-gray-100 px-2 py-0.5 rounded">{energyConfig.solar.capacity} MWp</span>
                                </div>
                            </div>
                            <input type="range" min="0" max="100" step="1" value={energyConfig.solar.capacity} onChange={(e) => setEnergyConfig(prev => ({ ...prev, solar: { ...prev.solar, capacity: parseFloat(e.target.value) } }))} className="w-full accent-yellow-400 h-1.5 bg-gray-100 rounded-lg appearance-none cursor-pointer" />
                            <div className="flex justify-between items-center mt-2">
                                <span className="text-[10px] text-gray-600 uppercase">LCOE (£/MWh)</span>
                                <input
                                    type="number"
                                    min="0" max="200" step="5"
                                    value={energyConfig.solar.lcoe ?? 40}
                                    onChange={(e) => setEnergyConfig(prev => ({ ...prev, solar: { ...prev.solar, lcoe: parseFloat(e.target.value) || 40 } }))}
                                    className="w-16 bg-white border border-gray-300 rounded px-2 py-0.5 text-xs text-yellow-600 text-right"
                                    title="Levelized Cost of Energy - accounts for CAPEX/OPEX"
                                />
                            </div>
                        </div>

                        <div className={`p-3 rounded-lg border ${editingProfile === 'wind' ? 'bg-cyan-500/10 border-cyan-500/50' : 'bg-gray-50/30 border-gray-300/30'}`}>
                            <div className="flex justify-between items-center mb-1">
                                <span className="flex items-center gap-2 text-sm text-natpower-600 font-medium"><Wind className="w-4 h-4" /> Wind Farm</span>
                                <div className="flex gap-2 items-center">
                                    <button onClick={() => setEditingProfile(editingProfile === 'wind' ? null : 'wind')} className={`p-1 rounded ${editingProfile === 'wind' ? 'text-natpower-600 bg-gray-200' : 'text-gray-600'}`}><PenTool className="w-3 h-3" /></button>
                                    <span className="text-xs text-gray-900 bg-gray-100 px-2 py-0.5 rounded">{energyConfig.wind.capacity} MWp</span>
                                </div>
                            </div>
                            <input type="range" min="0" max="100" step="1" value={energyConfig.wind.capacity} onChange={(e) => setEnergyConfig(prev => ({ ...prev, wind: { ...prev.wind, capacity: parseFloat(e.target.value) } }))} className="w-full accent-cyan-400 h-1.5 bg-gray-100 rounded-lg appearance-none cursor-pointer" />
                            <div className="flex justify-between items-center mt-2">
                                <span className="text-[10px] text-gray-600 uppercase">LCOE (£/MWh)</span>
                                <input
                                    type="number"
                                    min="0" max="200" step="5"
                                    value={energyConfig.wind.lcoe ?? 50}
                                    onChange={(e) => setEnergyConfig(prev => ({ ...prev, wind: { ...prev.wind, lcoe: parseFloat(e.target.value) || 50 } }))}
                                    className="w-16 bg-white border border-gray-300 rounded px-2 py-0.5 text-xs text-natpower-600 text-right"
                                    title="Levelized Cost of Energy - accounts for CAPEX/OPEX"
                                />
                            </div>
                        </div>

                        <div className={`p-3 rounded-lg border ${editingProfile === 'grid' || editingProfile === 'grid-capacity' ? 'bg-rose-500/10 border-rose-500/50' : 'bg-gray-50/30 border-gray-300/30'}`}>
                            <div className="flex justify-between items-center mb-2">
                                <span className="flex items-center gap-2 text-sm text-rose-600 font-medium"><Zap className="w-4 h-4" /> Grid Connection</span>
                                <div className="flex items-center gap-2">
                                    <button onClick={() => setEditingProfile(editingProfile === 'grid' ? null : 'grid')} className={`p-1.5 rounded text-xs flex items-center gap-1 ${editingProfile === 'grid' ? 'text-rose-600 bg-rose-100' : 'text-gray-600 hover:bg-gray-100'}`} title="Draw Price Profile">
                                        <PenTool className="w-3 h-3" /> Price
                                    </button>
                                    <button onClick={() => setEditingProfile(editingProfile === 'grid-capacity' ? null : 'grid-capacity')} className={`p-1.5 rounded text-xs flex items-center gap-1 ${editingProfile === 'grid-capacity' ? 'text-rose-600 bg-rose-100' : 'text-gray-600 hover:bg-gray-100'}`} title="Draw Capacity Profile">
                                        <Zap className="w-3 h-3" /> Limit
                                    </button>
                                </div>
                            </div>

                            {/* Direct Inputs */}
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="text-[10px] text-gray-600 uppercase mb-1 block">Capacity (MW)</label>
                                    <input
                                        type="number"
                                        step="0.5"
                                        min="0.5"
                                        value={energyConfig.grid.capacity}
                                        onChange={(e) => setEnergyConfig(prev => ({ ...prev, grid: { ...prev.grid, capacity: parseFloat(e.target.value) || 0 } }))}
                                        className="w-full bg-white border border-gray-200 border border-rose-600/50 rounded px-3 py-1.5 text-sm text-gray-900 focus:ring-2 focus:ring-rose-500 outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="text-[10px] text-gray-600 uppercase mb-1 block">Price (£/MWh)</label>
                                    <input
                                        type="number"
                                        min="0"
                                        value={energyConfig.grid.costPerMWh}
                                        onChange={(e) => {
                                            const price = parseInt(e.target.value) || 0;
                                            // Update price and reset profile to flat at this price
                                            const slotDuration = energyConfig.timeStepDurationMinutes || 15;
                                            const slotsPerDay = Math.round((24 * 60) / slotDuration);
                                            setEnergyConfig(prev => ({
                                                ...prev,
                                                grid: {
                                                    ...prev.grid,
                                                    costPerMWh: price,
                                                    priceProfile: Array(slotsPerDay).fill(price)
                                                }
                                            }));
                                        }}
                                        className="w-full bg-white border border-gray-200 border border-rose-600/50 rounded px-3 py-1.5 text-sm text-gray-900 focus:ring-2 focus:ring-rose-500 outline-none"
                                    />
                                </div>
                            </div>

                            <p className="text-[9px] text-gray-600 italic mt-2">Draw time-of-use prices on the chart using the 'Price' button →</p>
                        </div>

                        <div className="bg-gray-50/30 p-3 rounded-lg border border-gray-300/30 space-y-3">
                            {/* Header with Enable Toggle */}
                            <div className="flex justify-between items-center">
                                <span className="flex items-center gap-2 text-sm text-green-600 font-medium"><Battery className="w-4 h-4" /> BESS</span>
                                <label className="flex items-center gap-2 text-xs cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={energyConfig.bess.capacity > 0}
                                        onChange={(e) => {
                                            const enabled = e.target.checked;
                                            setEnergyConfig(prev => ({
                                                ...prev,
                                                bess: enabled ? {
                                                    capacity: 5000,
                                                    maxPower: 2500,
                                                    initialSoc: 2500,
                                                    minSoc: 10,
                                                    efficiency: 0.90,
                                                    cycleLife: 5000,
                                                    replacementCost: 280
                                                } : { capacity: 0, maxPower: 0, initialSoc: 0, minSoc: 0, efficiency: 0.90, cycleLife: 5000, replacementCost: 280 }
                                            }));
                                        }}
                                        className="w-4 h-4 accent-green-400 rounded"
                                    />
                                    <span className={energyConfig.bess.capacity > 0 ? 'text-green-600' : 'text-gray-600'}>
                                        {energyConfig.bess.capacity > 0 ? 'Enabled' : 'Disabled'}
                                    </span>
                                </label>
                            </div>

                            {energyConfig.bess.capacity > 0 && (
                                <>
                                    {/* Quick Presets */}
                                    <div className="flex gap-1 flex-wrap">
                                        {[
                                            { label: '1 MW/2h', power: 1000, energy: 2000 },
                                            { label: '2 MW/2h', power: 2000, energy: 4000 },
                                            { label: '5 MW/2h', power: 5000, energy: 10000 },
                                            { label: '5 MW/4h', power: 5000, energy: 20000 },
                                            { label: '10 MW/4h', power: 10000, energy: 40000 },
                                        ].map(preset => (
                                            <button
                                                key={preset.label}
                                                onClick={() => setEnergyConfig(prev => ({
                                                    ...prev,
                                                    bess: {
                                                        ...prev.bess,
                                                        capacity: preset.energy,
                                                        maxPower: preset.power,
                                                        initialSoc: preset.energy * 0.5
                                                    }
                                                }))}
                                                className={`px-2 py-1 text-[10px] rounded-full transition-all ${energyConfig.bess.maxPower === preset.power && energyConfig.bess.capacity === preset.energy
                                                    ? 'bg-green-500 text-white'
                                                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                                                    }`}
                                            >
                                                {preset.label}
                                            </button>
                                        ))}
                                    </div>

                                    {/* Visual Summary Card */}
                                    <div className="bg-gradient-to-r from-green-900/30 to-cyan-900/30 rounded-lg p-3 border border-green-700/30">
                                        <div className="grid grid-cols-3 gap-2 text-center">
                                            <div>
                                                <div className="text-lg font-bold text-green-600">{(energyConfig.bess.maxPower / 1000).toFixed(1)}</div>
                                                <div className="text-[10px] text-gray-600 uppercase">MW Power</div>
                                            </div>
                                            <div>
                                                <div className="text-lg font-bold text-natpower-600">{(energyConfig.bess.capacity / 1000).toFixed(1)}</div>
                                                <div className="text-[10px] text-gray-600 uppercase">MWh Energy</div>
                                            </div>
                                            <div>
                                                <div className="text-lg font-bold text-purple-400">
                                                    {energyConfig.bess.maxPower > 0 ? (energyConfig.bess.capacity / energyConfig.bess.maxPower).toFixed(1) : '∞'}
                                                </div>
                                                <div className="text-[10px] text-gray-600 uppercase">Hours</div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Power & Energy Inputs */}
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="text-[10px] text-gray-600 uppercase flex justify-between mb-1">
                                                <span>Power (MW)</span>
                                            </label>
                                            <input
                                                type="number"
                                                step="0.5"
                                                min="0.1"
                                                value={(energyConfig.bess.maxPower / 1000).toFixed(1)}
                                                onChange={(e) => setEnergyConfig(prev => ({
                                                    ...prev,
                                                    bess: { ...prev.bess, maxPower: (parseFloat(e.target.value) || 0) * 1000 }
                                                }))}
                                                className="w-full bg-white border border-gray-200 border border-green-600/50 rounded px-3 py-2 text-sm text-gray-900 focus:ring-2 focus:ring-green-500 outline-none"
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[10px] text-gray-600 uppercase flex justify-between mb-1">
                                                <span>Energy (MWh)</span>
                                            </label>
                                            <input
                                                type="number"
                                                step="1"
                                                min="0.1"
                                                value={(energyConfig.bess.capacity / 1000).toFixed(1)}
                                                onChange={(e) => {
                                                    const newCap = (parseFloat(e.target.value) || 0) * 1000;
                                                    setEnergyConfig(prev => ({
                                                        ...prev,
                                                        bess: {
                                                            ...prev.bess,
                                                            capacity: newCap,
                                                            initialSoc: Math.min(prev.bess.initialSoc, newCap)
                                                        }
                                                    }));
                                                }}
                                                className="w-full bg-white border border-gray-200 border border-cyan-600/50 rounded px-3 py-2 text-sm text-gray-900 focus:ring-2 focus:ring-natpower-500 outline-none"
                                            />
                                        </div>
                                    </div>

                                    {/* SOC Section */}
                                    <div className="grid grid-cols-2 gap-3">
                                        <div>
                                            <label className="text-[10px] text-gray-600 uppercase flex justify-between mb-1">
                                                <span>Initial SOC</span>
                                                <span className="text-green-600">{Math.round((energyConfig.bess.initialSoc / energyConfig.bess.capacity) * 100)}%</span>
                                            </label>
                                            <input
                                                type="range" min="0" max="100" step="5"
                                                value={(energyConfig.bess.initialSoc / energyConfig.bess.capacity) * 100 || 0}
                                                onChange={(e) => setEnergyConfig(prev => ({ ...prev, bess: { ...prev.bess, initialSoc: (parseFloat(e.target.value) / 100) * prev.bess.capacity } }))}
                                                className="w-full accent-green-400 h-2 bg-gray-100 rounded-lg cursor-pointer"
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[10px] text-gray-600 uppercase flex justify-between mb-1">
                                                <span>Min SOC</span>
                                                <span className="text-orange-400">{energyConfig.bess.minSoc}%</span>
                                            </label>
                                            <input
                                                type="range" min="0" max="30" step="5"
                                                value={energyConfig.bess.minSoc}
                                                onChange={(e) => setEnergyConfig(prev => ({ ...prev, bess: { ...prev.bess, minSoc: parseFloat(e.target.value) } }))}
                                                className="w-full accent-orange-400 h-2 bg-gray-100 rounded-lg cursor-pointer"
                                            />
                                        </div>
                                    </div>

                                    {/* Advanced Settings (Collapsible Look) */}
                                    <details className="group">
                                        <summary className="text-[10px] text-gray-600 uppercase cursor-pointer hover:text-gray-600 flex items-center gap-1">
                                            <span>⚙️ Advanced Settings</span>
                                        </summary>
                                        <div className="grid grid-cols-3 gap-2 mt-2 pt-2 border-t border-gray-300/50">
                                            <div>
                                                <label className="text-[10px] text-gray-600 uppercase">Efficiency</label>
                                                <input
                                                    type="number"
                                                    min="80" max="98" step="1"
                                                    value={Math.round(energyConfig.bess.efficiency * 100)}
                                                    onChange={(e) => setEnergyConfig(prev => ({ ...prev, bess: { ...prev.bess, efficiency: (parseFloat(e.target.value) || 90) / 100 } }))}
                                                    className="w-full bg-white border border-gray-300 rounded px-2 py-1 text-xs text-gray-900"
                                                />
                                                <span className="text-[9px] text-slate-600">%</span>
                                            </div>
                                            <div>
                                                <label className="text-[10px] text-gray-600 uppercase">Cycles</label>
                                                <input type="number" value={energyConfig.bess.cycleLife} onChange={(e) => setEnergyConfig(prev => ({ ...prev, bess: { ...prev.bess, cycleLife: parseFloat(e.target.value) } }))} className="w-full bg-white border border-gray-300 rounded px-2 py-1 text-xs text-gray-900" />
                                            </div>
                                            <div>
                                                <label className="text-[10px] text-gray-600 uppercase">£/kWh</label>
                                                <input type="number" value={energyConfig.bess.replacementCost} onChange={(e) => setEnergyConfig(prev => ({ ...prev, bess: { ...prev.bess, replacementCost: parseFloat(e.target.value) } }))} className="w-full bg-white border border-gray-300 rounded px-2 py-1 text-xs text-gray-900" />
                                            </div>
                                        </div>
                                        {/* Ramping Rate */}
                                        <div className="mt-3 pt-2 border-t border-gray-300/30">
                                            <label className="text-[10px] text-gray-600 uppercase flex justify-between mb-1">
                                                <span>Ramping Rate</span>
                                                <span className="text-natpower-600">{energyConfig.bess.rampRatePercent ?? 10}%/min</span>
                                            </label>
                                            <input
                                                type="range" min="1" max="50" step="1"
                                                value={energyConfig.bess.rampRatePercent ?? 10}
                                                onChange={(e) => setEnergyConfig(prev => ({ ...prev, bess: { ...prev.bess, rampRatePercent: parseInt(e.target.value) } }))}
                                                className="w-full accent-cyan-400 h-2 bg-gray-100 rounded-lg cursor-pointer"
                                            />
                                            <p className="text-[9px] text-slate-600 mt-1">How fast BESS can change power (% of max per minute)</p>
                                        </div>
                                    </details>
                                </>
                            )}
                        </div>
                    </div>

                    <div className="flex-1 border-l border-gray-300 pl-6 flex flex-col relative">
                        <div className="flex justify-between items-center mb-4">
                            <h4 className="text-sm font-bold text-gray-600 uppercase flex items-center gap-2">
                                {editingProfile === 'grid' ? <><DollarSign className="w-4 h-4 text-rose-600" /> Grid Price</> :
                                    editingProfile === 'grid-capacity' ? <><Zap className="w-4 h-4 text-rose-600" /> Grid Capacity %</> :
                                        <><Zap className="w-4 h-4" /> Profile (24h)</>}
                            </h4>
                            {editingProfile && (
                                <div className="flex items-center gap-2">
                                    <span className="text-xs bg-gray-100 px-2 py-1 rounded text-gray-900 uppercase">{editingProfile}</span>
                                    <button onClick={() => setEditingProfile(null)} className="p-1 hover:bg-gray-100 rounded text-green-600"><CheckCircle2 className="w-4 h-4" /></button>
                                </div>
                            )}
                        </div>
                        <div className="flex-1 min-h-0 relative group">
                            <div className={`absolute inset-0 transition-opacity ${editingProfile ? 'opacity-30 pointer-events-none' : 'opacity-100'}`}>
                                <ResponsiveContainer width="100%" height="100%">
                                    <AreaChart data={energyPreviewData}>
                                        <defs>
                                            <linearGradient id="gS" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#facc15" stopOpacity={0.5} /><stop offset="95%" stopColor="#facc15" stopOpacity={0} /></linearGradient>
                                            <linearGradient id="gW" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#22d3ee" stopOpacity={0.5} /><stop offset="95%" stopColor="#22d3ee" stopOpacity={0} /></linearGradient>
                                            <linearGradient id="gP" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#f43f5e" stopOpacity={0.5} /><stop offset="95%" stopColor="#f43f5e" stopOpacity={0} /></linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#334155" vertical={false} />
                                        <Tooltip
                                            contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#f1f5f9' }}
                                            formatter={(value: number, name: string) => {
                                                if (name === 'gridCapacity') {
                                                    const mw = (value * energyConfig.grid.capacity).toFixed(1);
                                                    return [`${(value * 100).toFixed(0)}% (${mw} MW)`, 'Capacity'];
                                                }
                                                if (name === 'price') return [`£${value.toFixed(2)} / MWh`, 'Price'];
                                                if (name === 'solar') return [`${(value * 100).toFixed(0)}%`, 'Solar Output'];
                                                if (name === 'wind') return [`${(value * 100).toFixed(0)}%`, 'Wind Output'];
                                                return [value, name];
                                            }}
                                            labelFormatter={(label) => energyPreviewData[label]?.time || `Slot ${label}`}
                                        />
                                        {editingProfile === 'grid' ? <Area type="monotone" dataKey="price" stroke="#f43f5e" fill="url(#gP)" /> :
                                            editingProfile === 'grid-capacity' ? <Area type="step" dataKey="gridCapacity" stroke="#f43f5e" fill="url(#gP)" /> :
                                                <><Area type="monotone" dataKey="solar" stroke="#facc15" fill="url(#gS)" /><Area type="monotone" dataKey="wind" stroke="#22d3ee" fill="url(#gW)" /></>}
                                    </AreaChart>
                                </ResponsiveContainer>
                            </div>
                            {editingProfile && (
                                <div className="absolute inset-0 z-20 flex flex-col">
                                    {/* Y-axis labels */}
                                    <div className="absolute left-0 top-0 bottom-6 w-12 flex flex-col justify-between text-[9px] text-gray-600 pr-1 text-right">
                                        {editingProfile === 'grid' ? (
                                            <>
                                                <span>£{MAX_PRICE_SCALE}</span>
                                                <span>£{MAX_PRICE_SCALE / 2}</span>
                                                <span>£0</span>
                                            </>
                                        ) : editingProfile === 'grid-capacity' ? (
                                            <>
                                                <span>{energyConfig.grid.capacity} MW</span>
                                                <span>{(energyConfig.grid.capacity / 2).toFixed(1)} MW</span>
                                                <span>0</span>
                                            </>
                                        ) : editingProfile === 'solar' ? (
                                            <>
                                                <span>{energyConfig.solar.capacity} MW</span>
                                                <span>{(energyConfig.solar.capacity / 2).toFixed(1)} MW</span>
                                                <span>0</span>
                                            </>
                                        ) : (
                                            <>
                                                <span>{energyConfig.wind.capacity} MW</span>
                                                <span>{(energyConfig.wind.capacity / 2).toFixed(1)} MW</span>
                                                <span>0</span>
                                            </>
                                        )}
                                    </div>
                                    {/* Bars */}
                                    <div className="flex items-end justify-between px-1 gap-[2px] pb-6 flex-1" style={{ marginLeft: '48px' }}>
                                        {Array.from({ length: 24 }).map((_, h) => {
                                            let val = 0;
                                            let displayVal = '';
                                            let unit = '';
                                            if (editingProfile === 'grid') {
                                                const prof = energyConfig.grid.priceProfile || Array(slotsPerDay).fill(energyConfig.grid.costPerMWh);
                                                const idx = Math.min(prof.length - 1, Math.floor(h * slotsPerHour));
                                                const priceVal = prof[idx];
                                                val = priceVal / MAX_PRICE_SCALE;
                                                displayVal = `${Math.round(priceVal)}`;
                                                unit = '£';
                                            } else if (editingProfile === 'grid-capacity') {
                                                const prof = energyConfig.grid.capacityProfile || Array(slotsPerDay).fill(1);
                                                const idx = Math.min(prof.length - 1, Math.floor(h * slotsPerHour));
                                                val = prof[idx];
                                                displayVal = `${Math.round(val * 100)}`;
                                                unit = '%';
                                            } else if (editingProfile === 'solar') {
                                                const prof = energyConfig.solar.customProfile;
                                                const idx = Math.min((prof?.length || 0) - 1, Math.floor(h * slotsPerHour));
                                                val = prof ? prof[idx] : 0;
                                                const kwOutput = Math.round(val * energyConfig.solar.capacity * 1000); // MW to kW
                                                displayVal = kwOutput >= 1000 ? `${(kwOutput / 1000).toFixed(1)} MW` : `${kwOutput} kW`;
                                                unit = '';
                                            } else {
                                                const prof = energyConfig.wind.customProfile;
                                                const idx = Math.min((prof?.length || 0) - 1, Math.floor(h * slotsPerHour));
                                                val = prof ? prof[idx] : 0;
                                                const kwOutput = Math.round(val * energyConfig.wind.capacity * 1000); // MW to kW
                                                displayVal = kwOutput >= 1000 ? `${(kwOutput / 1000).toFixed(1)} MW` : `${kwOutput} kW`;
                                                unit = '';
                                            }
                                            const barColor = editingProfile === 'solar' ? 'bg-yellow-400' : editingProfile === 'wind' ? 'bg-cyan-400' : 'bg-rose-400';
                                            const textColor = editingProfile === 'solar' ? 'text-yellow-700' : editingProfile === 'wind' ? 'text-cyan-700' : 'text-rose-700';
                                            return (
                                                <div key={h} className="relative flex-1 h-full bg-white border border-gray-200/50 hover:bg-gray-100 cursor-row-resize rounded-t"
                                                    onMouseEnter={() => setHoveredBarIndex(h)}
                                                    onMouseLeave={() => setHoveredBarIndex(null)}
                                                    onMouseMove={(e) => { if (e.buttons === 1) { const r = e.currentTarget.getBoundingClientRect(); handleProfileDraw(h, 1 - (e.clientY - r.top) / r.height); } }}
                                                    onMouseDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); handleProfileDraw(h, 1 - (e.clientY - r.top) / r.height); }}
                                                >
                                                    {/* Colored bar */}
                                                    <div className={`absolute bottom-0 w-full pointer-events-none transition-all rounded-t ${barColor}`} style={{ height: `${Math.min(100, val * 100)}%` }} />

                                                    {/* Value tooltip - only shows for this bar when hovered */}
                                                    {hoveredBarIndex === h && (
                                                        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 z-50 pointer-events-none">
                                                            <div className="bg-gray-50 text-gray-900 text-sm font-bold px-3 py-1.5 rounded shadow-lg border border-gray-300 whitespace-nowrap">
                                                                {h}:00 → {unit}{displayVal}
                                                            </div>
                                                            <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-gray-50"></div>
                                                        </div>
                                                    )}

                                                    {/* Hour label */}
                                                    {h % 4 === 0 && (
                                                        <div className="absolute -bottom-4 left-1/2 -translate-x-1/2 text-[8px] text-gray-600">{h}:00</div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ScenarioEditor;