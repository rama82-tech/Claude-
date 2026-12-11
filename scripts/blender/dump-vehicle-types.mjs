// Writes src/entities/vehicleTypes.js to JSON so the Blender scripts share one source of truth.
import { mkdirSync, writeFileSync } from 'node:fs';
import { VEHICLE_TYPES } from '../../src/entities/vehicleTypes.js';
mkdirSync('build/blender', { recursive: true });
writeFileSync('build/blender/vehicle-types.json', JSON.stringify(VEHICLE_TYPES, null, 2));
