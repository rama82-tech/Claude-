using System.Collections.Generic;

namespace HollowWalls
{
    public enum Phase { Day, Night, Boss, Won, Lost }

    /// <summary>What just happened; the game scripts turn these into things in the world.</summary>
    public class RoundEvent
    {
        public bool StartNight; public int WaveSize; public int Night;
        public bool Dawn; public int Victim; public int SceneNight; // Victim 0 = none
        public int Transform;                                       // killer id, 0 = none
        public bool Lost, Won;
    }

    /// <summary>The flow of one round: day, night, waves, clues, accusation, win and lose.</summary>
    public class Round
    {
        public readonly Mystery Mystery;
        public Phase Phase = Phase.Day;
        public int Night = 1;
        public float DayLeft, Wall;
        public int Wrong;
        readonly float _dayLength, _wallMax; readonly int _wrongBonus;
        readonly HashSet<int> _inspected = new HashSet<int>();

        public Round(long seed, float dayLength = 90f, float wallMax = 100f, int wrongBonus = 2)
        {
            _dayLength = dayLength; _wallMax = wallMax; _wrongBonus = wrongBonus;
            Mystery = new Mystery(seed);
            DayLeft = dayLength; Wall = wallMax;
        }

        public int WaveSize() => 1 + Night + Wrong * _wrongBonus;

        /// <summary>Advance time. Returns an event when something changes, otherwise null.</summary>
        public RoundEvent Tick(float dt)
        {
            if (Phase != Phase.Day) return null;
            DayLeft -= dt > 0 ? dt : 0;
            if (DayLeft <= 0)
            {
                DayLeft = 0; Phase = Phase.Night;
                return new RoundEvent { StartNight = true, WaveSize = WaveSize(), Night = Night };
            }
            return null;
        }

        RoundEvent DoTransform() { Phase = Phase.Boss; return new RoundEvent { Transform = Mystery.KillerId }; }

        /// <summary>Every giant of tonight's wave is down.</summary>
        public RoundEvent GiantsCleared()
        {
            if (Phase != Phase.Night) return null;
            int victim = Mystery.VictimForNight(Night);
            int night = Night;
            Night++;
            if (Night > Mystery.NIGHTS && !Mystery.Exposed)
            {
                var ev = DoTransform();
                ev.Victim = victim; ev.SceneNight = night;
                return ev;
            }
            Phase = Phase.Day; DayLeft = _dayLength;
            return new RoundEvent { Dawn = true, Victim = victim, SceneNight = night };
        }

        /// <summary>Search the crime scene of a past night. Returns the clues found now (empty if none).</summary>
        public List<Clue> Inspect(int night)
        {
            if (night < 1 || night >= Night || _inspected.Contains(night)) return new List<Clue>();
            if (Mystery.VictimOf(night) == 0) return new List<Clue>();
            _inspected.Add(night);
            return Mystery.CluesFor(night);
        }

        public List<Clue> FoundClues()
        {
            var o = new List<Clue>();
            for (int n = 1; n < Night; n++) if (_inspected.Contains(n)) o.AddRange(Mystery.CluesFor(n));
            return o;
        }

        public AccuseResult Accuse(int villagerId, IEnumerable<int> clueIds, out RoundEvent ev)
        {
            ev = null;
            if (Phase != Phase.Day && Phase != Phase.Night) return AccuseResult.NotNow;
            var found = new HashSet<int>();
            foreach (var c in FoundClues()) found.Add(c.Id);
            var usable = new List<int>();
            if (clueIds != null) foreach (int id in clueIds) if (found.Contains(id)) usable.Add(id);
            var result = Mystery.Accuse(villagerId, usable);
            if (result == AccuseResult.Correct) ev = DoTransform();
            else if (result == AccuseResult.Wrong) Wrong++;
            return result;
        }

        public RoundEvent DamageWall(float amount)
        {
            if (Phase == Phase.Won || Phase == Phase.Lost || amount <= 0) return null;
            Wall = System.Math.Max(0f, Wall - amount);
            if (Wall <= 0) { Phase = Phase.Lost; return new RoundEvent { Lost = true }; }
            return null;
        }

        public RoundEvent BossDefeated()
        {
            if (Phase != Phase.Boss) return null;
            Phase = Phase.Won;
            return new RoundEvent { Won = true };
        }
    }
}
