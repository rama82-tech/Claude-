using System;
using System.Collections.Generic;
using System.Linq;
using HollowWalls;

// Run: dotnet run --project LogicTests   (prints "dump <seed>" lines with --dump for cross-checks)
static class Program
{
    static int fails, checks;
    static void Check(bool ok, string what) { checks++; if (!ok) { fails++; Console.WriteLine("FAIL: " + what); } }

    static int Main(string[] args)
    {
        if (args.Length > 0 && args[0] == "--dump") { Dump(); return 0; }

        for (int seed = 1; seed <= 300; seed++)
        {
            var a = new Mystery(seed); var b = new Mystery(seed);
            Check(a.KillerId == b.KillerId, "deterministic killer " + seed);
            Check(a.KillerId >= 1 && a.KillerId <= 8, "killer in range");
            Check(a.Villagers.Count(v => v.Alibi.Contains(a.AlibiLie)) == 1, "only the killer's alibi has the lie, seed " + seed);
            Check(a.Get(a.KillerId).Alibi.Contains(a.AlibiLie), "killer alibi holds the lie");

            for (int night = 1; night <= Mystery.NIGHTS; night++)
            {
                int victim = a.VictimForNight(night);
                Check(victim != 0 && victim != a.KillerId, "victim never the killer, seed " + seed);
                Check(!a.Get(victim).Alive, "victim dead");
                Check(a.VictimForNight(night) == victim, "victim decided once");
                var clues = a.CluesFor(night);
                Check(clues.Count == 3, "three clues per night (seed " + seed + " night " + night + "): " + clues.Count);
                Check(clues.Count(c => c.Genuine && c.PointsTo == a.KillerId) == 2, "two genuine clues");
                Check(clues.Count(c => !c.Genuine && c.PointsTo != a.KillerId) == 1, "one red herring");
                Check(night % 2 != 1 || clues[0].Kind == ClueKind.FalseAlibi, "odd nights open with the alibi clue");
            }
            Check(a.VictimForNight(0) == 0 && a.VictimForNight(6) == 0, "no victim outside the nights");
            Check(a.Villagers.Count(v => v.Alive) >= 3, "killer + decoy + one survive");
        }

        {   // Accusation rules
            var m = new Mystery(42);
            m.VictimForNight(1); m.VictimForNight(2);
            var killerClues = Enumerable.Range(1, 6).Where(i => m.ClueById(i).PointsTo == m.KillerId).ToList();
            Check(killerClues.Count == 4, "four genuine clues after two nights");
            Check(m.Accuse(m.KillerId, killerClues.Take(2)) == AccuseResult.NotEnoughClues, "needs 3 clues");
            Check(m.Accuse(m.KillerId, new[] { killerClues[0], killerClues[0], killerClues[0] }) == AccuseResult.NotEnoughClues, "duplicates count once");
            var mixed = killerClues.Take(2).Concat(new[] { Enumerable.Range(1, 6).First(i => m.ClueById(i).PointsTo != m.KillerId) });
            Check(m.Accuse(m.KillerId, mixed) == AccuseResult.MixedClues, "mixed clues rejected");
            Check(!m.Exposed, "rejected accusations change nothing");
            int innocent = m.Villagers.First(v => v.Alive && v.Id != m.KillerId).Id;
            Check(m.Accuse(innocent, killerClues.Take(3)) == AccuseResult.MixedClues, "clues must point at the accused");
            Check(m.Accuse(m.KillerId, killerClues.Take(3)) == AccuseResult.Correct, "correct accusation");
            Check(m.Exposed, "killer exposed");
        }

        {   // Round flow
            var r = new Round(7, 10f, 100f, 2);
            Check(r.WaveSize() == 2, "wave 1 = 2 giants");
            Check(r.Tick(5f) == null && r.Phase == Phase.Day, "still day");
            var ev = r.Tick(6f);
            Check(ev != null && ev.StartNight && ev.WaveSize == 2 && r.Phase == Phase.Night, "night starts");
            Check(r.Accuse(1, new int[0], out _) == AccuseResult.NotEnoughClues, "can accuse at night");
            var dawn = r.GiantsCleared();
            Check(dawn.Dawn && dawn.Victim != 0 && dawn.SceneNight == 1 && r.Phase == Phase.Day && r.Night == 2, "dawn after clearing");
            Check(r.Inspect(1).Count == 3 && r.Inspect(1).Count == 0, "scene searched once");
            Check(r.Inspect(2).Count == 0, "future scenes can't be searched");
            Check(r.FoundClues().Count == 3, "found clues tracked");

            // Wrong accusation grows the next wave and removes the innocent.
            int innocent = r.Mystery.Villagers.First(v => v.Alive && v.Id != r.Mystery.KillerId).Id;
            var wrongClues = r.FoundClues().Where(c => c.PointsTo == r.Mystery.KillerId).Select(c => c.Id).ToList();
            var decoyClue = r.FoundClues().First(c => c.PointsTo != r.Mystery.KillerId);
            int decoy = decoyClue.PointsTo;
            // three clues pointing at the decoy do not exist; so a wrong accusation needs 3 clues for one innocent
            var r2 = new Round(11, 10f);
            for (int n = 1; n <= 3; n++) { r2.Tick(99); r2.GiantsCleared(); r2.Inspect(n); }
            var byTarget = r2.FoundClues().GroupBy(c => c.PointsTo).First(g => g.Key != r2.Mystery.KillerId);
            Check(byTarget.Count() >= 1, "decoy clues exist");
            // After 3 nights the decoy has 3 red-herring clues, enough for a (wrong) accusation.
            var r3 = new Round(13, 10f);
            for (int n = 1; n <= 3; n++) { r3.Tick(99); r3.GiantsCleared(); r3.Inspect(n); }
            var decoyGroup = r3.FoundClues().GroupBy(c => c.PointsTo).Where(g => g.Key != r3.Mystery.KillerId && g.Count() >= 3).ToList();
            Check(decoyGroup.Count == 1, "decoy collects 3 red herrings in 3 nights");
            if (decoyGroup.Count > 0)
            {
                int before = r3.WaveSize();
                var res = r3.Accuse(decoyGroup[0].Key, decoyGroup[0].Select(c => c.Id).Take(3), out var wev);
                Check(res == AccuseResult.Wrong && wev == null && r3.Wrong == 1, "wrong accusation counted");
                Check(r3.WaveSize() == before + 2, "wrong accusation adds 2 giants");
            }
        }

        {   // Win and lose
            var r = new Round(5, 10f, 10f);
            Check(r.DamageWall(4f) == null && r.Wall == 6f, "wall damage");
            Check(r.DamageWall(-3f) == null && r.Wall == 6f, "negative damage ignored");
            Check(r.DamageWall(99f).Lost && r.Phase == Phase.Lost, "wall falls = lost");
            Check(r.DamageWall(1f) == null, "no damage after loss");

            var w = new Round(5, 1f);
            RoundEvent last = null;
            for (int n = 1; n <= 5; n++) { w.Tick(5); last = w.GiantsCleared(); w.Inspect(n); }
            Check(last.Transform == w.Mystery.KillerId && w.Phase == Phase.Boss, "five nights without exposing the killer -> boss");
            Check(w.BossDefeated().Won && w.Phase == Phase.Won, "boss defeat wins");

            var x = new Round(5, 1f);
            for (int n = 1; n <= 3; n++) { x.Tick(5); x.GiantsCleared(); x.Inspect(n); }
            var kc = x.FoundClues().Where(c => c.PointsTo == x.Mystery.KillerId).Select(c => c.Id).Take(3).ToList();
            var res = x.Accuse(x.Mystery.KillerId, kc, out var tev);
            Check(res == AccuseResult.Correct && tev.Transform == x.Mystery.KillerId && x.Phase == Phase.Boss, "correct accusation starts boss");
            Check(x.Accuse(1, kc, out _) == AccuseResult.NotNow, "no accusing during the boss fight");
        }

        {   // Combat maths
            var g = new Flat(0, 0); var gLook = new Flat(0, 1);
            Check(CombatMath.Slash(new Flat(0, 5), new Flat(0, -1), g, gLook, 12, out bool weak) == 10f && !weak, "front hit = 10");
            Check(CombatMath.Slash(new Flat(0, -5), new Flat(0, 1), g, gLook, 12, out weak) == 40f && weak, "back hit = 40, weak");
            Check(CombatMath.Slash(new Flat(0, -50), new Flat(0, 1), g, gLook, 12, out _) == 0f, "out of reach");
            Check(CombatMath.Slash(new Flat(0, -5), new Flat(0, -1), g, gLook, 12, out _) == 0f, "facing away misses");
            Check(CombatMath.HitsToKill(CombatMath.GIANT_HEALTH) == 2 && CombatMath.HitsToKill(CombatMath.BOSS_HEALTH) == 10, "hits to kill");
            Check(CombatMath.InAttackCone(g, gLook, new Flat(0, 5), 10), "in front is in the cone");
            Check(!CombatMath.InAttackCone(g, gLook, new Flat(0, -5), 10), "behind is safe");
            Check(CombatMath.InAttackCone(g, gLook, new Flat(0.5f, -0.5f), 10), "underfoot is hit");
        }

        Console.WriteLine($"{checks - fails}/{checks} checks passed");
        return fails == 0 ? 0 : 1;
    }

    static void Dump()
    {
        foreach (int seed in new[] { 1, 42, 777, 31337, 99999 })
        {
            var m = new Mystery(seed);
            var s = $"seed {seed}: killer={m.KillerId} lie=\"{m.AlibiLie}\"";
            for (int n = 1; n <= 5; n++)
            {
                int v = m.VictimForNight(n);
                s += $" | n{n} victim={v} " + string.Join(",", m.CluesFor(n).Select(c => $"{c.Kind}->{c.PointsTo}"));
            }
            Console.WriteLine(s);
        }
    }
}
