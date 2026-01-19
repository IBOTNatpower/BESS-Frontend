/**
 * Scenarios API
 * 
 * CRUD operations for saved scenarios and file uploads.
 */

import { apiPost, apiGet, buildUrl } from './client';
import { Vessel, EnergyConfig, OptimizerConfig, Scenario } from '../../types';

// =====================================================================
// API Functions
// =====================================================================

/**
 * List all saved scenarios.
 */
export async function listScenarios(): Promise<Scenario[]> {
    return apiGet<Scenario[]>('/api/scenarios');
}

/**
 * Get a specific scenario by ID.
 */
export async function getScenario(id: number): Promise<Scenario> {
    return apiGet<Scenario>(`/api/scenarios/${id}`);
}

/**
 * Save a new scenario.
 */
export async function saveScenario(
    name: string,
    description: string,
    vessels: Vessel[],
    energyConfig: EnergyConfig,
    optimizerConfig?: OptimizerConfig
): Promise<number> {
    const data = await apiPost<{ id: number }>('/api/scenarios', {
        name,
        description,
        vessels,
        energy_config: energyConfig,
        optimizer_config: optimizerConfig,
    });
    return data.id;
}

/**
 * Upload a vessel CSV/Excel file.
 */
export async function uploadVessels(file: File): Promise<Vessel[]> {
    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch(buildUrl('/api/upload/vessels'), {
        method: 'POST',
        body: formData,
    });

    if (!response.ok) {
        const err = await response.json().catch(() => ({ detail: 'Upload failed' }));
        throw new Error(err.detail || 'Failed to upload file');
    }

    return response.json();
}

/**
 * Get PDF report download URL.
 */
export function getReportUrl(resultId: number): string {
    return buildUrl(`/api/results/${resultId}/report`);
}

/**
 * Get CSV export download URL.
 */
export function getCsvUrl(resultId: number): string {
    return buildUrl(`/api/results/${resultId}/csv`);
}
