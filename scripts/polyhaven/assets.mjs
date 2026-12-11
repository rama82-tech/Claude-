// Curated CC0 Poly Haven models used for street furniture, vegetation and the harbour.
// `tris` is the triangle budget after meshoptimizer simplification; `height` is the expected real-world height (m, +-35%).
export const POLYHAVEN_ASSETS = {
  fire_hydrant:          { tris: 1500, height: 0.9, use: 'sidewalk' },
  street_lamp_01:        { tris: 1200, height: 7,   use: 'sidewalk' },
  metal_trash_can:       { tris: 1500, height: 1.0, use: 'sidewalk' },
  utility_box_01:        { tris: 1200, height: 1.2, use: 'sidewalk' },
  concrete_road_barrier: { tris: 800,  height: 0.8, use: 'road' },
  wooden_crate_01:       { tris: 600,  height: 0.9, use: 'harbour' },
  covered_car:           { tris: 2500, height: 1.5, use: 'street' },
  jacaranda_tree:        { tris: 7000, height: 9,   use: 'park', error: 0.2 },
  painted_wooden_bench:  { tris: 630,  height: 0.9, use: 'sidewalk' },
  ship_pinnace:          { tris: 6000, height: 12,  use: 'harbour' },
  dutch_ship_medium:     { tris: 8000, height: 22,  use: 'harbour' },
};
export const TEXTURE_SIZE = 256;

// CC0 PBR textures from Poly Haven (scripts/polyhaven/textures.mjs); keys are the game's material names.
export const POLYHAVEN_TEXTURES = {
  road: 'asphalt_02', sidewalk: 'concrete_pavement', brick: 'brick_wall_005', concrete: 'concrete_wall_004',
  roof: 'bitumen', grass: 'grass_ground', sand: 'coast_sand_01',
};
export const TEXTURE_PX = 512;
