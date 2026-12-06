using System;

namespace HollowWalls
{
    /// <summary>Plain ground-plane vector so the maths has no engine dependency.</summary>
    public readonly struct Flat
    {
        public readonly float X, Z;
        public Flat(float x, float z) { X = x; Z = z; }
    }

    /// <summary>Sword and giant-attack maths.</summary>
    public static class CombatMath
    {
        public const float NORMAL_DAMAGE = 10f;
        public const float WEAK_DAMAGE = 40f;
        public const float GIANT_HEALTH = 60f;
        public const float BOSS_HEALTH = 400f;

        static void Normalize(float x, float z, out float nx, out float nz, out float len)
        {
            len = (float)Math.Sqrt(x * x + z * z);
            if (len < 1e-6f) { nx = 0; nz = 0; len = 0; return; }
            nx = x / len; nz = z / len;
        }

        /// <summary>Damage (0 = miss) of a slash; weak is true when the giant's back was struck.</summary>
        public static float Slash(Flat playerPos, Flat playerLook, Flat giantPos, Flat giantLook, float reach, out bool weak)
        {
            weak = false;
            Normalize(giantPos.X - playerPos.X, giantPos.Z - playerPos.Z, out float tx, out float tz, out float dist);
            if (dist > reach) return 0f;
            Normalize(playerLook.X, playerLook.Z, out float lx, out float lz, out _);
            if (dist > 2f && (lx * tx + lz * tz) < 0.2f) return 0f; // must face the giant
            Normalize(giantLook.X, giantLook.Z, out float gx, out float gz, out _);
            weak = (lx * gx + lz * gz) > 0.5f; // same direction as the giant = striking its back
            return weak ? WEAK_DAMAGE : NORMAL_DAMAGE;
        }

        /// <summary>Can a giant at giantPos facing giantLook hit something at targetPos?</summary>
        public static bool InAttackCone(Flat giantPos, Flat giantLook, Flat targetPos, float reach)
        {
            Normalize(targetPos.X - giantPos.X, targetPos.Z - giantPos.Z, out float tx, out float tz, out float dist);
            if (dist > reach) return false;
            Normalize(giantLook.X, giantLook.Z, out float gx, out float gz, out _);
            return dist < 2f || (gx * tx + gz * tz) > 0.3f;
        }

        public static int HitsToKill(float health) => (int)Math.Ceiling(health / WEAK_DAMAGE);
    }
}
