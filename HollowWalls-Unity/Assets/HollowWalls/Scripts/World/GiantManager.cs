using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;

namespace HollowWalls
{
    /// <summary>
    /// Giants: huge plain figures with a glowing weak point on the back of the neck.
    /// Normal giants walk to the wall and pound it; the boss hunts the player.
    /// </summary>
    public class GiantManager : MonoBehaviour
    {
        class Giant
        {
            public Figure Fig; public bool Boss; public float Scale, Hp; public Vector3 WallTarget; public bool HasWallTarget;
        }

        static readonly Color GIANT_SKIN = Util.Rgb(168, 132, 110);
        static readonly Color BOSS_SKIN = Util.Rgb(122, 42, 34);

        public Action<float> OnWallDamage;
        public Action<string, Vector3> OnEffect;
        public Action<bool> OnGiantDown;
        readonly List<Giant> _list = new List<Giant>();

        public int Count => _list.Count;

        public void SpawnWave(int count, float breachAngle)
        {
            for (int i = 1; i <= count; i++)
            {
                float a = breachAngle + (i - (count + 1) / 2f) * 0.12f;
                float x = Mathf.Cos(a) * Config.BREACH_RADIUS, z = Mathf.Sin(a) * Config.BREACH_RADIUS;
                var fig = Figure.Create("Giant", GIANT_SKIN, GIANT_SKIN, GIANT_SKIN, transform);
                fig.AddWeakPoint();
                fig.Paint(GIANT_SKIN);
                fig.transform.localScale = Vector3.one * Config.GIANT_SCALE;
                fig.transform.position = new Vector3(x, WorldBuilder.GroundAt(x, z), z);
                fig.transform.rotation = Quaternion.LookRotation(new Vector3(-x, 0, -z));
                float wallR = Config.TOWN_RADIUS + 14f;
                _list.Add(new Giant { Fig = fig, Boss = false, Scale = Config.GIANT_SCALE, Hp = CombatMath.GIANT_HEALTH,
                                      WallTarget = new Vector3(Mathf.Cos(a) * wallR, 0, Mathf.Sin(a) * wallR), HasWallTarget = true });
            }
        }

        /// <summary>Grows the killer's villager figure into the boss over a few seconds.</summary>
        public IEnumerator Transform(Figure fig)
        {
            fig.transform.SetParent(transform, true);
            fig.AddWeakPoint();
            OnEffect?.Invoke("transform", fig.transform.position + Vector3.up * 3f);
            const int steps = 30;
            for (int i = 1; i <= steps; i++)
            {
                if (fig == null) yield break;
                fig.transform.localScale = Vector3.one * (1f + (Config.BOSS_SCALE - 1f) * i / steps);
                if (i == steps / 2) fig.Paint(BOSS_SKIN);
                yield return new WaitForSeconds(0.1f);
            }
            if (fig != null)
                _list.Add(new Giant { Fig = fig, Boss = true, Scale = Config.BOSS_SCALE, Hp = CombatMath.BOSS_HEALTH });
        }

        public void UpdateGiants(float dt, PlayerController player)
        {
            // A giant that vanished counts as defeated, so the night can still end.
            for (int i = _list.Count - 1; i >= 0; i--)
                if (_list[i].Fig == null) { bool boss = _list[i].Boss; _list.RemoveAt(i); OnGiantDown?.Invoke(boss); }

            foreach (var g in _list.ToArray())
            {
                var t = g.Fig.transform;
                Vector3 pos = t.position;
                float reach = g.Scale * 1.6f + 4f;
                bool hunting = g.Boss && player != null && !player.Dead;
                bool hasGoal = hunting || (!g.Boss && g.HasWallTarget);
                Vector3 goal = hunting ? player.transform.position : g.WallTarget;
                bool walking = false;
                if (hasGoal)
                {
                    Vector3 d = new Vector3(goal.x - pos.x, 0, goal.z - pos.z);
                    if (d.magnitude > reach * 0.8f)
                    {
                        float speed = g.Boss ? Config.BOSS_WALK_SPEED : Config.GIANT_WALK_SPEED;
                        pos += d.normalized * speed * dt;
                        pos.y = WorldBuilder.GroundAt(pos.x, pos.z);
                        t.position = pos;
                        t.rotation = Quaternion.Slerp(t.rotation, Quaternion.LookRotation(d), 3f * dt);
                        walking = true;
                    }
                    else if (!g.Boss) OnWallDamage?.Invoke(Config.GIANT_WALL_DPS * dt);
                }
                g.Fig.Walking = walking;
                // Anyone standing in front of a giant gets hit.
                if (player != null && !player.Dead &&
                    CombatMath.InAttackCone(Util.Flat(pos), Util.Flat(t.forward), Util.Flat(player.transform.position), reach))
                    player.TakeDamage((g.Boss ? Config.BOSS_PLAYER_DPS : Config.GIANT_PLAYER_DPS) * dt);
            }
        }

        /// <summary>A player's sword swing. Returns true if anything was hit.</summary>
        public bool Slash(Vector3 playerPos, Vector3 playerLook)
        {
            bool hitAny = false;
            for (int i = _list.Count - 1; i >= 0; i--)
            {
                var g = _list[i];
                if (g.Fig == null) continue;
                var t = g.Fig.transform;
                float dmg = CombatMath.Slash(Util.Flat(playerPos), Util.Flat(playerLook), Util.Flat(t.position), Util.Flat(t.forward),
                                             g.Scale * 1.2f + Config.SLASH_EXTRA_REACH, out bool weak);
                if (dmg <= 0f) continue;
                hitAny = true;
                Vector3 at = (weak && g.Fig.WeakPoint != null) ? g.Fig.WeakPoint.transform.position : t.position + Vector3.up * g.Scale * 2.5f;
                OnEffect?.Invoke(weak ? "weak_hit" : "hit", at);
                g.Hp -= dmg;
                if (g.Hp <= 0f)
                {
                    _list.RemoveAt(i);
                    StartCoroutine(Fall(g));
                    OnGiantDown?.Invoke(g.Boss);
                }
            }
            return hitAny;
        }

        IEnumerator Fall(Giant g)
        {
            g.Fig.Walking = false;
            OnEffect?.Invoke("giant_fall", g.Fig.transform.position);
            var from = g.Fig.transform.rotation;
            var to = from * Quaternion.Euler(-90f, 0, 0); // topples forward
            for (float t = 0; t < 1f && g.Fig != null; t += Time.deltaTime)
            {
                g.Fig.transform.rotation = Quaternion.Slerp(from, to, t * t);
                yield return null;
            }
            if (g.Fig != null) Destroy(g.Fig.gameObject, 2.5f);
        }

        public float HpOf(bool boss)
        {
            foreach (var g in _list) if (g.Boss == boss) return g.Hp;
            return 0f;
        }

        public void Clear()
        {
            _list.Clear();
            StopAllCoroutines();
            foreach (Transform c in transform) Destroy(c.gameObject);
        }
    }
}
