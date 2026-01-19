/**
 * Simulation API
 * 
 * Endpoints for running simulations and background jobs.
 */

import { apiPost, apiGet } from './client';
import { Vessel, EnergyConfig, OptimizerConfig, SimulationStepRecord, KPI } from '../../types';

// =====================================================================
// Request/Response Types
// =====================================================================

export interface SimulateRequest {
    vessels: Vessel[];
    energy_config: EnergyConfig;
    optimizer_config?: OptimizerConfig;
    total_slots: number;
    timeseries?: any[];
}

export interface SimulateSlotRequest {
    current_slot: number;
    vessels: Vessel[];
    energy_config: EnergyConfig;
    current_bess_soc_kwh: number;
    current_bess_soh?: number;
    optimizer_config?: OptimizerConfig;
    slot_overrides?: any;
}

export interface SimulationResult {
    records: SimulationStepRecord[];
    kpis: KPI;
    vessels: Vessel[];
}

export interface JobStatus {
    status: 'pending' | 'running' | 'completed' | 'failed';
    result_id?: number;
    error?: string;
    result?: {
        records: SimulationStepRecord[];
        kpis: KPI;
        db_id?: number;
    };
}

// =====================================================================
// API Functions
// =====================================================================





/**
 * Start a background simulation job.
 */
export async function startJob(request: SimulateRequest): Promise<string> {
    const data = await apiPost<{ job_id: string }>('/api/jobs', request);
    return data.job_id;
}

/**
 * Poll job status by ID.
 */
export async function getJobStatus(jobId: string): Promise<JobStatus> {
    return apiGet<JobStatus>(`/api/jobs/${jobId}`);
}


