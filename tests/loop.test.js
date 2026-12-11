import { describe, it, expect } from 'vitest';
import { clampDt } from '../src/engine/loop.js';
import { EventBus } from '../src/engine/events.js';

describe('clampDt', () => {
  it('caps huge frame gaps at 0.1 s', () => expect(clampDt(5)).toBe(0.1));
  it('floors negatives at 0', () => expect(clampDt(-1)).toBe(0));
  it('passes normal frames through', () => expect(clampDt(0.016)).toBe(0.016));
});

describe('EventBus', () => {
  it('calls handlers in order and unsubscribe stops calls', () => {
    const bus = new EventBus();
    const seen = [];
    const off = bus.on('x', (p) => seen.push('a' + p));
    bus.on('x', (p) => seen.push('b' + p));
    bus.emit('x', 1);
    off();
    bus.emit('x', 2);
    expect(seen).toEqual(['a1', 'b1', 'b2']);
  });
});
