using System;
using System.Collections.Generic;

namespace HollowWalls
{
    public enum ClueKind { BurntPage, ScarredHand, MuddyBoots, TornCloth, AshOnSleeve, FalseAlibi }
    public enum AccuseResult { NotEnoughClues, MixedClues, TargetDead, Correct, Wrong, NotNow }

    public class Villager
    {
        public int Id;            // 1-based
        public string Name, Work, Alibi;
        public bool Alive;
    }

    public class Clue
    {
        public int Id;            // 1-based
        public ClueKind Kind;
        public int PointsTo;      // villager id
        public bool Genuine;
        public int Night;
    }

    /// <summary>
    /// The mystery rules. One villager is a hidden killer. Each night someone dies and three clues are
    /// left: two genuine ones pointing at the killer and a red herring pointing at a decoy suspect.
    /// A seed always yields the same game (Park-Miller RNG, same as the Roblox original).
    /// </summary>
    public class Mystery
    {
        public const int VILLAGERS = 8;
        public const int NIGHTS = 5;
        public const int CLUES_TO_ACCUSE = 3;

        static readonly string[] NAMES = { "Ilse Varga", "Tomas Reed", "Mara Quill", "Oskar Lund", "Edda Fenn", "Corin Hale", "Nell Brandt", "Petra Saal" };
        static readonly string[] WORK = { "mill", "wall gate", "chapel", "bakery", "watchtower", "ferry", "forge", "market" };
        static readonly string[] DETAILS = {
            "the gate bell rang twice", "the chapel lamps were lit all night", "the ferry was moored on the far bank",
            "the forge fire was still burning", "rain fell before midnight", "the market well was locked" };
        static readonly ClueKind[] GENUINE_KINDS = { ClueKind.BurntPage, ClueKind.ScarredHand, ClueKind.AshOnSleeve, ClueKind.MuddyBoots, ClueKind.TornCloth };

        const long MOD = 2147483647;
        long _state;
        int Rand(int n) { _state = (_state * 48271) % MOD; return (int)(_state % n) + 1; } // 1..n

        readonly int _killer;
        int _decoy;                       // 0 = none
        readonly string _lie;
        bool _exposed;
        readonly Dictionary<int, int> _victims = new Dictionary<int, int>();
        readonly List<Clue> _clues = new List<Clue>();
        public readonly List<Villager> Villagers = new List<Villager>();

        public static string ClueName(ClueKind k)
        {
            switch (k)
            {
                case ClueKind.BurntPage: return "Burnt page";
                case ClueKind.ScarredHand: return "Scarred hand print";
                case ClueKind.MuddyBoots: return "Muddy boot prints";
                case ClueKind.TornCloth: return "Torn cloth";
                case ClueKind.AshOnSleeve: return "Ash on a sleeve";
                case ClueKind.FalseAlibi: return "Alibi contradiction";
                default: return "Unknown clue";
            }
        }

        public Mystery(long seed)
        {
            _state = (long)Math.Floor(Math.Abs((double)seed)) % MOD;
            if (_state == 0) _state = 1;
            int n = VILLAGERS;
            _killer = Rand(n);
            _decoy = ((_killer + Rand(n - 1) - 1) % n) + 1; // never the killer
            int lieIndex = Rand(DETAILS.Length);
            _lie = DETAILS[lieIndex - 1];
            for (int i = 1; i <= n; i++)
            {
                string detail = i == _killer
                    ? _lie
                    : DETAILS[((lieIndex + (i % (DETAILS.Length - 1))) % DETAILS.Length)]; // any detail but the lie
                Villagers.Add(new Villager
                {
                    Id = i, Name = NAMES[i - 1], Work = WORK[i - 1], Alive = true,
                    Alibi = "I was at the " + WORK[i - 1] + " all evening, and I'm sure " + detail + ".",
                });
            }
        }

        public Villager Get(int id) => (id >= 1 && id <= Villagers.Count) ? Villagers[id - 1] : null;
        public int KillerId => _killer;
        public bool Exposed => _exposed;
        public string AlibiLie => _lie;

        int PickDecoy()
        {
            if (_decoy != 0 && Get(_decoy).Alive) return _decoy;
            _decoy = 0;
            foreach (var v in Villagers) if (v.Alive && v.Id != _killer) { _decoy = v.Id; break; }
            return _decoy;
        }

        /// <summary>Decides once who dies on this night and leaves 3 clues. Returns the victim id (0 = nobody).</summary>
        public int VictimForNight(int night)
        {
            if (night < 1 || night > NIGHTS) return 0;
            if (_victims.TryGetValue(night, out int existing)) return existing;
            int decoy = PickDecoy();
            var pool = new List<int>();
            foreach (var v in Villagers) if (v.Alive && v.Id != _killer && v.Id != decoy) pool.Add(v.Id);
            if (pool.Count == 0)
                foreach (var v in Villagers) if (v.Alive && v.Id != _killer) pool.Add(v.Id);
            if (pool.Count == 0) return 0;
            int victim = pool[Rand(pool.Count) - 1];
            Get(victim).Alive = false;
            _victims[night] = victim;
            decoy = PickDecoy();

            void Add(ClueKind kind, int who, bool genuine) =>
                _clues.Add(new Clue { Id = _clues.Count + 1, Kind = kind, PointsTo = who, Genuine = genuine, Night = night });

            ClueKind first = (night % 2 == 1) ? ClueKind.FalseAlibi : GENUINE_KINDS[Rand(GENUINE_KINDS.Length) - 1];
            Add(first, _killer, true);
            Add(GENUINE_KINDS[Rand(GENUINE_KINDS.Length) - 1], _killer, true);
            if (decoy != 0) Add(GENUINE_KINDS[Rand(GENUINE_KINDS.Length) - 1], decoy, false);
            return victim;
        }

        public int VictimOf(int night) => _victims.TryGetValue(night, out int v) ? v : 0;

        public List<Clue> CluesFor(int night) => _clues.FindAll(c => c.Night == night);
        public Clue ClueById(int id) => (id >= 1 && id <= _clues.Count) ? _clues[id - 1] : null;

        /// <summary>Rejected results (NotEnoughClues, MixedClues, TargetDead) change nothing.</summary>
        public AccuseResult Accuse(int villagerId, IEnumerable<int> clueIds)
        {
            var target = Get(villagerId);
            if (target == null || !target.Alive) return AccuseResult.TargetDead;
            var unique = new List<int>();
            var seen = new HashSet<int>();
            if (clueIds != null)
                foreach (int id in clueIds)
                    if (ClueById(id) != null && seen.Add(id)) unique.Add(id);
            if (unique.Count < CLUES_TO_ACCUSE) return AccuseResult.NotEnoughClues;
            foreach (int id in unique)
                if (ClueById(id).PointsTo != villagerId) return AccuseResult.MixedClues;
            if (villagerId == _killer) { _exposed = true; return AccuseResult.Correct; }
            target.Alive = false; // an innocent is lost
            return AccuseResult.Wrong;
        }
    }
}
