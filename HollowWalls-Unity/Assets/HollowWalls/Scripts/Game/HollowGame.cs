using System;
using System.Collections.Generic;
using UnityEngine;

namespace HollowWalls
{
    /// <summary>
    /// Runs rounds and connects the rules (Round) to the world. Drop it on any GameObject, or do nothing:
    /// it bootstraps itself when you press Play in any scene.
    /// </summary>
    public class HollowGame : MonoBehaviour
    {
        public static HollowGame Instance;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
        static void Boot()
        {
            if (Instance == null) new GameObject("HollowWalls").AddComponent<HollowGame>();
        }

        public Round Round { get; private set; }
        public GiantManager Giants { get; private set; }
        public PlayerController Player { get; private set; }
        VillagerManager _villagers;
        Hud _hud;
        Transform _world, _scenes;
        Light _sun;
        int _roundToken;
        float _restartAt = -1f;

        void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
            foreach (var l in FindObjectsOfType<Light>()) if (l.type == LightType.Directional) l.enabled = false;
            var sunGo = new GameObject("Sun");
            _sun = sunGo.AddComponent<Light>();
            _sun.type = LightType.Directional; _sun.shadows = LightShadows.Soft;
            Player = PlayerController.Create(this);
            _hud = gameObject.AddComponent<Hud>(); _hud.Game = this;
            StartRound();
        }

        public void Say(string text, float seconds = 6f) { if (_hud != null) _hud.Say(text, seconds); }

        // Mood ---------------------------------------------------------------------------------
        void SetMood(string phase)
        {
            Color sky, ambient, sunColor; float sunX, intensity, fog;
            switch (phase)
            {
                case "Day": sky = Util.Rgb(150, 180, 205); ambient = Util.Rgb(150, 150, 150); sunColor = Util.Rgb(255, 245, 230); sunX = 55f; intensity = 1.1f; fog = 0.0012f; break;
                case "Night": sky = Util.Rgb(14, 18, 36); ambient = Util.Rgb(50, 58, 90); sunColor = Util.Rgb(150, 165, 255); sunX = 25f; intensity = 0.35f; fog = 0.0022f; break;
                default: sky = Util.Rgb(110, 50, 42); ambient = Util.Rgb(120, 70, 60); sunColor = Util.Rgb(255, 150, 120); sunX = 8f; intensity = 0.8f; fog = 0.0025f; break;
            }
            RenderSettings.ambientMode = UnityEngine.Rendering.AmbientMode.Flat;
            RenderSettings.ambientLight = ambient;
            RenderSettings.fog = true; RenderSettings.fogMode = FogMode.ExponentialSquared;
            RenderSettings.fogColor = sky; RenderSettings.fogDensity = fog;
            _sun.color = sunColor; _sun.intensity = intensity;
            _sun.transform.rotation = Quaternion.Euler(sunX, 40f, 0);
            Player.SetSkyColor(sky);
        }

        // Rounds -------------------------------------------------------------------------------
        public void StartRound()
        {
            _roundToken++;
            _restartAt = -1f;
            StopAllCoroutines();
            if (_world != null) Destroy(_world.gameObject);
            if (_scenes != null) Destroy(_scenes.gameObject);
            Interactable.All.Clear();
            Hud.NotebookOpen = false;

            int seed = (int)(DateTimeOffset.UtcNow.ToUnixTimeSeconds() % 100000) + _roundToken;
            Round = new Round(seed, Config.DAY_LENGTH, Config.WALL_MAX, Config.WRONG_ACCUSATION_BONUS);

            _world = new GameObject("World").transform;
            var doorsteps = WorldBuilder.Build(seed, Mystery.VILLAGERS, _world);
            _scenes = new GameObject("CrimeScenes").transform;

            var vGo = new GameObject("Villagers"); vGo.transform.SetParent(_world, false);
            _villagers = vGo.AddComponent<VillagerManager>();
            _villagers.Init(Round.Mystery, doorsteps, OnTalk);

            var gGo = new GameObject("Giants"); gGo.transform.SetParent(_world, false);
            Giants = gGo.AddComponent<GiantManager>();
            Giants.OnEffect = Burst.Spawn;
            Giants.OnWallDamage = amount => { var ev = Round.DamageWall(amount); if (ev != null && ev.Lost) EndRound(false); };
            Giants.OnGiantDown = OnGiantDown;

            SetMood("Day");
            Player.Respawn();
            _hud.NotebookChanged();
            Say("Night 1 approaches. Talk to the townsfolk, defend the wall, find the killer among them.", 8f);
        }

        void EndRound(bool won)
        {
            SetMood(won ? "Won" : "Lost");
            Say(won ? "The killer has fallen. The walls hold. You win!" : "The wall has fallen. Game over.", Config.RESTART_DELAY);
            _restartAt = Time.time + Config.RESTART_DELAY;
        }

        void OnTalk(PlayerController p, int villagerId)
        {
            var v = Round.Mystery.Get(villagerId);
            if (v != null && v.Alive) Say(v.Name + ": \"" + v.Alibi + "\"", 9f);
        }

        void PlaceScene(int night, int victimId)
        {
            var home = _villagers.HomeOf(victimId);
            if (home == null) return;
            var h = home.Value;
            var marker = Util.Prim(PrimitiveType.Cube, "CrimeScene", _scenes, new Vector3(h.x, WorldBuilder.GroundAt(h.x, h.z) + 0.8f, h.z),
                                   new Vector3(1f, 1.6f, 1f), Figure.WeakColor, false, true);
            var light = marker.AddComponent<Light>(); light.color = Figure.WeakColor; light.range = 14f;
            var it = marker.AddComponent<Interactable>();
            it.ActionText = "Search the scene"; it.ObjectText = "Night " + night; it.HoldDuration = 1.5f; it.MaxDistance = 12f;
            it.OnTriggered = p =>
            {
                var found = Round.Inspect(night);
                if (found.Count == 0) { Say("Nothing more to find here.", 4f); return; }
                var lines = new List<string>();
                foreach (var c in found) lines.Add(Mystery.ClueName(c.Kind) + " (points to " + Round.Mystery.Get(c.PointsTo).Name + ")");
                Say("You searched the scene: " + string.Join("; ", lines), 10f);
                _hud.NotebookChanged();
                Destroy(marker);
            };
        }

        void StartBoss(int killerId)
        {
            var fig = _villagers.TakeForTransform(killerId);
            if (fig == null) return;
            Say(Round.Mystery.Get(killerId).Name + " smiles... and begins to grow.", 8f);
            SetMood("Boss");
            StartCoroutine(Giants.Transform(fig));
        }

        void OnGiantDown(bool isBoss)
        {
            if (isBoss)
            {
                if (Round.BossDefeated() != null) EndRound(true);
                return;
            }
            if (Giants.Count != 0 || Round.Phase != Phase.Night) return;
            var ev = Round.GiantsCleared();
            if (ev == null) return;
            if (ev.Victim != 0) { PlaceScene(ev.SceneNight, ev.Victim); _villagers.Remove(ev.Victim); }
            _villagers.SetNight(false);
            if (ev.Transform != 0)
            {
                Say("Dawn. Someone else is gone... and the killer can no longer hide.", 8f);
                StartBoss(ev.Transform);
            }
            else
            {
                SetMood("Day");
                var victim = ev.Victim != 0 ? Round.Mystery.Get(ev.Victim) : null;
                Say(victim != null ? "Dawn. " + victim.Name + " was found dead. Search the glowing spot by their house." : "Dawn.", 9f);
            }
            _hud.NotebookChanged();
        }

        /// <summary>Called by the notebook. Returns the message to show.</summary>
        public string Accuse(int villagerId, List<int> clueIds)
        {
            var v = Round.Mystery.Get(villagerId);
            string name = v != null ? v.Name : "?";
            var result = Round.Accuse(villagerId, clueIds, out var ev);
            if (result == AccuseResult.Correct)
            {
                Say("You accused " + name + ".", 6f);
                StartBoss(ev.Transform);
            }
            else if (result == AccuseResult.Wrong)
            {
                Say("You accused " + name + ", who was innocent. They were driven out of town, and the walls feel weaker.", 9f);
                _villagers.Remove(villagerId);
            }
            _hud.NotebookChanged();
            switch (result)
            {
                case AccuseResult.NotEnoughClues: return "You need " + Mystery.CLUES_TO_ACCUSE + " found clues that point at them.";
                case AccuseResult.MixedClues: return "Those clues point at different people.";
                case AccuseResult.TargetDead: return "They are no longer in town.";
                case AccuseResult.NotNow: return "There is no time for that now.";
                case AccuseResult.Correct: return "You were right. Now survive what comes next.";
                default: return name + " was innocent.";
            }
        }

        void Update()
        {
            if (Round == null) return;
            var ev = Round.Tick(Time.deltaTime);
            if (ev != null && ev.StartNight)
            {
                SetMood("Night");
                _villagers.SetNight(true);
                float angle = UnityEngine.Random.value * 2f * Mathf.PI;
                Giants.SpawnWave(ev.WaveSize, angle);
                string[] compass = { "east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east" };
                
                Say("Night " + ev.Night + ": " + ev.WaveSize + " giants approach from the " +
                    compass[(Mathf.FloorToInt(angle / (Mathf.PI / 4f) + 0.5f)) % 8] + "!", 8f);
            }
            if (Round.Phase == Phase.Night || Round.Phase == Phase.Boss) Giants.UpdateGiants(Time.deltaTime, Player);
            if (_restartAt > 0f && Time.time >= _restartAt) StartRound();
        }
    }
}
