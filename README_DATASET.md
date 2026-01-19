
# Full-Year Port Energy Simulation Dataset

## Overview

This dataset provides a complete **12-month synthetic simulation** for a marine port energy optimization and BESS sizing analysis. It includes:

- **2,899 vessel arrivals** with realistic scheduling, dwell times, and energy demands
- **35,136 hourly time steps** of energy profiles (solar, wind, grid prices, capacity)
- **Seasonal variation** in renewable generation and grid pricing
- **Realistic constraints** including grid capacity limits and maintenance outages

## Dataset Files

### 1. vessel_schedule_full_year_2024.csv
Vessel arrival/departure schedule with energy requirements.

**Columns:**
- `vessel_id`: Unique identifier
- `vessel_name`: Vessel name
- `vessel_type`: Container, RoRo, Tanker, Bulk, General Cargo, Reefer
- `port_arrival`: Arrival timestamp (DD/MM/YYYY HH:MM)
- `port_departure`: Departure timestamp
- `berth_arrival`: Berth arrival time (same as port_arrival for this dataset)
- `berth_departure`: Berth departure time
- `max_charging_power_kW`: Maximum charge rate (5-50 kW)
- `energy_required_kWh`: Total energy needed during dwell
- `dwell_hours`: Time between arrival and departure

**Statistics:**
- Total vessels: 2,899
- Avg arrivals/day: 7.9
- Avg dwell: 23.6 hours
- Total annual demand: ~1.02 million kWh

### 2. timeseries_full_year_2024.csv
Quarter-hourly energy and market data for the full year.

**Columns:**
- `step`: Time step number (0-35135)
- `datetime`: Timestamp for reference
- `date`: Date (DD/MM/YYYY)
- `time`: Time (HH:MM)
- `solar_generation_kW`: Solar output (kW, peak ~11 kW)
- `wind_generation_kW`: Wind output (kW, peak ~9 kW)
- `total_renewable_kW`: Combined renewable output
- `grid_price_£_per_MWh`: Electricity price
- `grid_capacity_kW`: Available grid connection capacity

**Patterns:**
- **Solar**: Seasonal (higher summer), daily sine curve (peak 12:00)
- **Wind**: Persistent, seasonal (higher winter), more variable
- **Grid prices**: Peak during 8-10am and 5-9pm; cheap at night/weekends
- **Renewable generation**: Average ~5.5 kW combined

## How to Use

### Option 1: Use the Loader Script (Recommended)

```python
from data_loader import load_full_year_data

# Load all data
vessels, timeseries, config = load_full_year_data()

# Now use with your simulation engine
simulation_engine.run(
    vessels=vessels,
    energy_config=config,
    timeseries=timeseries
)
```

### Option 2: Load Directly in Your Code

```python
import pandas as pd

# Load vessel schedule
vessels_df = pd.read_csv('vessel_schedule_full_year_2024.csv')

# Load timeseries
ts_df = pd.read_csv('timeseries_full_year_2024.csv')

# Convert to your format (see data_loader.py for reference)
```

### Option 3: Use in TypeScript/JavaScript

```typescript
import { loadFullYearData } from './data_loader';

const { vessels, timeseries, config } = await loadFullYearData(
    'vessel_schedule_full_year_2024.csv',
    'timeseries_full_year_2024.csv'
);

// Pass to your simulation
runSimulation(vessels, config, timeseries);
```

## Key Characteristics for Simulation

### Vessel Demand
- **Distribution**: Lognormal (most short dwell, some extended stays up to 72h)
- **Energy**: 50-100 kWh (small) to 1000+ kWh (large vessels)
- **Variability**: Realistic mix of vessel types and operational scenarios

### Renewable Generation
- **Solar**: ~3.2 kW average, peaks mid-day in summer (peak capacity ~11 kW)
- **Wind**: ~2.4 kW average, persists year-round (peak ~9 kW)
- **Combined renewable penetration**: Can supply 15-40% of demand depending on time

### Grid Prices
- **Range**: £10-£122/MWh (realistic UK market)
- **Peak pricing**: 8-10am (morning peak), 5-9pm (evening peak)
- **Off-peak**: 11pm-6am discounted ~40%
- **Seasonal**: ~50% higher in winter vs. summer

### Grid Constraints
- **Capacity**: ~187 kW average (realistic for a medium port)
- **Variability**: ~5% scheduled maintenance reduces capacity to 70%
- **Peak alignment**: Highest grid demand often coincides with high vessel charging

## Scenarios to Test

### 1. No BESS
- **Question**: How much grid import is needed?
- **Expected**: High grid peaks, high costs during price peaks

### 2. Small BESS (500-1000 kWh)
- **Question**: Can we smooth daily peaks?
- **Expected**: Some peak shaving, limited cost savings

### 3. Optimal BESS (3000-5000 kWh)
- **Question**: What size maximizes ROI?
- **Run ROI analysis with different sizes**

### 4. Large BESS (10,000+ kWh)
- **Question**: Diminishing returns?
- **Expected**: Payback period extends, NPV decreases

### 5. Renewable + BESS
- **Question**: Full decarbonization feasible?
- **Expected**: High renewable utilization, BESS needed for time-shifting

## Data Quality Notes

- ✅ **Realistic vessel arrivals**: Poisson-distributed (~8/day, mimics real port operations)
- ✅ **Seasonal patterns**: Solar/wind/prices follow real UK market patterns
- ✅ **Grid constraints**: Maintenance outages and capacity limits included
- ✅ **Reproducible**: Fixed random seed (42) for consistency
- ⚠️  **Simplified grid**: Single connection point (real ports may have multiple)
- ⚠️  **No vessel scheduling optimization**: Arrivals are independent (real ports coordinate)
- ⚠️  **Synthetic weather**: Not calibrated to actual 2024 weather

## Next Steps

1. **Load the data** using `data_loader.py`
2. **Configure your simulation** with the EnergyConfig from the loader
3. **Run full-year simulations** for different BESS sizes
4. **Use the ROI calculator** to find optimal configuration
5. **Export results** (KPIs, costs, emissions, BESS utilization)
6. **Validate assumptions** against real port data

## For Production Use

To adapt this dataset to your specific port:

1. **Replace vessel schedule** with actual historical/forecasted arrivals
2. **Calibrate renewable profiles** using local weather data (PVLIB, NREL, etc.)
3. **Update grid prices** with real DSO pricing zones
4. **Adjust grid capacity** based on actual connection limits
5. **Account for port operations** (maintenance windows, seasonal closures, etc.)

---

*Generated for marine port energy optimization simulation | 2024*
