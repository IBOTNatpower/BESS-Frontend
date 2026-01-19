/**
 * Unified API Module
 * 
 * Single entry point for all API services.
 * 
 * Usage:
 *   import { simulation, scenarios, sizing, dataLoader } from '../services/api';
 *   
 *   // Run simulation
 *   const result = await simulation.runSimulation(request);
 *   
 *   // Save scenario
 *   const id = await scenarios.saveScenario(...);
 */

// Re-export modules as namespaces for organized access
import * as simulation from './simulation';
import * as scenarios from './scenarios';
import * as sizing from './sizing';
import * as dataLoader from './dataLoader';

export { simulation, scenarios, sizing, dataLoader };

// Also export individual items for direct imports
export * from './client';
export * from './simulation';
export * from './scenarios';
export * from './sizing';
export * from './dataLoader';
