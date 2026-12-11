// Writes the shared JS configuration (vehicle specs, Poly Haven asset list) to JSON for the Blender scripts.
import { mkdirSync, writeFileSync } from 'node:fs';
import { VEHICLE_TYPES } from '../../src/entities/vehicleTypes.js';
import { POLYHAVEN_ASSETS } from '../polyhaven/assets.mjs';
mkdirSync('build/blender', { recursive: true });
writeFileSync('build/blender/vehicle-types.json', JSON.stringify(VEHICLE_TYPES, null, 2));
writeFileSync('build/blender/polyhaven-assets.json', JSON.stringify(POLYHAVEN_ASSETS, null, 2));
