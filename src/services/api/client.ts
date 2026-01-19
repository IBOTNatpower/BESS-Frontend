/**
 * Unified API Client
 * 
 * Base configuration and fetch wrapper with consistent error handling.
 */

const BASE_URL = process.env.REACT_APP_API_BASE || 'https://as-natpower-bess-simulation-backend-uksouth.azurewebsites.net';

if (!BASE_URL && process.env.NODE_ENV === 'development') {
    console.warn('REACT_APP_API_BASE is not defined. API requests may fail if not proxied.');
}

export interface ApiError {
    message: string;
    status: number;
}

/**
 * Generic API request wrapper with error handling.
 */
export async function apiRequest<T>(
    endpoint: string,
    options: RequestInit = {}
): Promise<T> {
    const response = await fetch(`${BASE_URL}${endpoint}`, {
        headers: {
            'Content-Type': 'application/json',
            ...options.headers,
        },
        ...options,
    });

    if (!response.ok) {
        const text = await response.text();
        throw new Error(text || `API Error: ${response.status}`);
    }

    return response.json();
}

/**
 * POST request helper.
 */
export async function apiPost<T>(endpoint: string, body: unknown): Promise<T> {
    return apiRequest<T>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
    });
}

/**
 * GET request helper.
 */
export async function apiGet<T>(endpoint: string): Promise<T> {
    return apiRequest<T>(endpoint, { method: 'GET' });
}

/**
 * Build URL for downloads (reports, CSVs).
 */
export function buildUrl(endpoint: string): string {
    return `${BASE_URL}${endpoint}`;
}

export { BASE_URL };
