// engineTorque is the total drive force in newtons at standstill (the name follows the plan); topSpeed in m/s.
export const VEHICLE_TYPES = {
  sedan:  { kind: 'sedan', mass: 1300, topSpeed: 38, maxSteer: 0.5,  engineTorque: 9000,  hp: 100, color: 0x2f6fb5, half: { x: 0.9,  y: 0.4,  z: 2.1 }, wheelBase: 2.7, track: 0.82, radius: 0.34, cabin: { h: 0.45, len: 1.9, back: -0.2 } },
  sports: { kind: 'sports', mass: 1100, topSpeed: 55, maxSteer: 0.45, engineTorque: 12000, hp: 80,  color: 0xd13b2f, half: { x: 0.95, y: 0.34, z: 2.15 }, wheelBase: 2.6, track: 0.88, radius: 0.34, cabin: { h: 0.36, len: 1.4, back: -0.3 } },
  truck:  { kind: 'truck', mass: 3500, topSpeed: 30, maxSteer: 0.42, engineTorque: 16000, hp: 160, color: 0xd9a21b, half: { x: 1.1,  y: 0.55, z: 2.9 }, wheelBase: 3.8, track: 1.0,  radius: 0.5,  cabin: { h: 0.9, len: 1.4, back: 1.3 } },
};
