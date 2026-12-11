export function createHealth(max) {
  return {
    hp: max, max, dead: false,
    damage(n) {
      this.hp = Math.max(0, this.hp - n);
      if (this.hp === 0) this.dead = true;
    },
  };
}
