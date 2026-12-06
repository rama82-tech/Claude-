namespace HollowWalls
{
    /// <summary>Tuning values. Distances are in world units (1 unit = 1 Roblox stud).</summary>
    public static class Config
    {
        public const float DAY_LENGTH = 90f;           // seconds of daylight before giants attack
        public const float WALL_MAX = 100f;
        public const int WRONG_ACCUSATION_BONUS = 2;   // extra giants per wave for every wrong accusation
        public const float TOWN_RADIUS = 160f;         // the wall ring
        public const float BREACH_RADIUS = 330f;       // where giants appear
        public const float GIANT_SCALE = 5f;
        public const float BOSS_SCALE = 8f;
        public const float GIANT_WALK_SPEED = 9f;
        public const float BOSS_WALK_SPEED = 14f;
        public const float GIANT_WALL_DPS = 1.2f;      // per giant at the wall
        public const float GIANT_PLAYER_DPS = 15f;
        public const float BOSS_PLAYER_DPS = 30f;
        public const float SLASH_COOLDOWN = 0.35f;
        public const float SLASH_EXTRA_REACH = 9f;
        public const float DASH_SPEED = 110f;
        public const float DASH_TIME = 0.18f;
        public const float DASH_COOLDOWN = 1.5f;
        public const float RESTART_DELAY = 20f;
        public const float PLAYER_WALK_SPEED = 16f;
        public const float PLAYER_MAX_HEALTH = 100f;
    }
}
