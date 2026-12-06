using System.Collections.Generic;
using UnityEngine;

namespace HollowWalls
{
    /// <summary>Status bar, wall bar, messages, interaction prompt and the notebook (IMGUI, no assets).</summary>
    public class Hud : MonoBehaviour
    {
        public static bool NotebookOpen;
        public HollowGame Game;

        static readonly Color AMBER = Util.Rgb(255, 176, 46), PAPER = Util.Rgb(242, 230, 201), RED = Util.Rgb(255, 90, 74);
        string _message = ""; float _messageUntil;
        int _suspect;                                  // 0 = none
        readonly HashSet<int> _clues = new HashSet<int>();
        string _detail = "";
        Vector2 _scrollA, _scrollB;
        GUIStyle _box, _label, _btn;
        Texture2D _tex;

        public void Say(string text, float seconds) { _message = text; _messageUntil = Time.unscaledTime + seconds; }

        public void NotebookChanged()
        {
            if (_suspect != 0 && !Game.Round.Mystery.Get(_suspect).Alive) _suspect = 0;
            var valid = new HashSet<int>();
            foreach (var c in Game.Round.FoundClues()) valid.Add(c.Id);
            _clues.RemoveWhere(id => !valid.Contains(id));
        }

        void Update()
        {
            if (Input.GetKeyDown(KeyCode.N)) NotebookOpen = !NotebookOpen;
            if (Input.GetKeyDown(KeyCode.Escape)) NotebookOpen = false;
        }

        void Init()
        {
            if (_box != null) return;
            _tex = new Texture2D(1, 1); _tex.SetPixel(0, 0, new Color(0.08f, 0.09f, 0.13f, 0.82f)); _tex.Apply();
            _box = new GUIStyle(GUI.skin.box) { normal = { background = _tex, textColor = PAPER }, alignment = TextAnchor.MiddleLeft, fontSize = 18, wordWrap = true, padding = new RectOffset(10, 10, 4, 4) };
            _label = new GUIStyle(GUI.skin.label) { fontSize = 18, wordWrap = true, normal = { textColor = PAPER } };
            _btn = new GUIStyle(GUI.skin.button) { fontSize = 17, alignment = TextAnchor.MiddleLeft, wordWrap = true, normal = { textColor = PAPER } };
        }

        void OnGUI()
        {
            if (Game == null || Game.Round == null) return;
            Init();
            float s = Screen.height / 720f;
            GUI.matrix = Matrix4x4.Scale(new Vector3(s, s, 1));
            float W = Screen.width / s, H = Screen.height / s;
            var round = Game.Round;

            // Status
            string text;
            int night = Mathf.Min(round.Night, Mystery.NIGHTS);
            switch (round.Phase)
            {
                case Phase.Day: text = $"Night {night} of {Mystery.NIGHTS}  |  Day  |  Giants in {Mathf.CeilToInt(round.DayLeft)}s"; break;
                case Phase.Night: text = $"Night {night} of {Mystery.NIGHTS}  |  Giants left: {Game.Giants.Count}"; break;
                case Phase.Boss: text = "The killer has transformed! Strike its glowing weak point."; break;
                case Phase.Won: text = "Victory. The walls hold."; break;
                default: text = "The wall has fallen."; break;
            }
            _box.normal.textColor = (round.Phase == Phase.Day || round.Phase == Phase.Won) ? AMBER : RED;
            GUI.Box(new Rect(10, 8, 560, 38), text, _box);
            _box.normal.textColor = PAPER;
            float wf = Mathf.Clamp01(round.Wall / Config.WALL_MAX);
            GUI.Box(new Rect(10, 52, 360, 20), "", _box);
            var old = GUI.color; GUI.color = AMBER;
            GUI.DrawTexture(new Rect(10, 52, 360 * wf, 20), Texture2D.whiteTexture); GUI.color = old;
            GUI.Label(new Rect(378, 48, 160, 28), "Wall " + Mathf.CeilToInt(round.Wall), _label);
            // Player health
            float hf = Mathf.Clamp01(Game.Player.Health / Config.PLAYER_MAX_HEALTH);
            GUI.Box(new Rect(10, 78, 360, 14), "", _box);
            GUI.color = RED; GUI.DrawTexture(new Rect(10, 78, 360 * hf, 14), Texture2D.whiteTexture); GUI.color = old;
            if (GUI.Button(new Rect(W - 190, 8, 180, 38), "Notebook (N)", _btn)) NotebookOpen = !NotebookOpen;

            // Controls hint
            GUI.Label(new Rect(10, H - 30, 900, 26), "WASD move · Space jump · Mouse look · Click slash (hit the glowing back!) · Q dash · E interact · N notebook", _label);

            // Message
            if (Time.unscaledTime < _messageUntil)
                GUI.Box(new Rect(W * 0.15f, H - 120, W * 0.7f, 70), _message, _box);

            // Interaction prompt
            var pr = Game.Player.Prompt;
            if (pr != null && !NotebookOpen)
            {
                string t = "[E] " + pr.ActionText + (string.IsNullOrEmpty(pr.ObjectText) ? "" : "  -  " + pr.ObjectText);
                GUI.Box(new Rect(W / 2 - 160, H / 2 + 80, 320, 34), t, _box);
                if (pr.HoldDuration > 0f)
                {
                    GUI.color = AMBER; GUI.DrawTexture(new Rect(W / 2 - 160, H / 2 + 116, 320 * Game.Player.PromptProgress, 6), Texture2D.whiteTexture); GUI.color = old;
                }
            }
            if (Game.Player.Dead) GUI.Box(new Rect(W / 2 - 150, H / 2 - 20, 300, 40), "You fell... respawning", _box);
            if (!NotebookOpen && Cursor.lockState != CursorLockMode.Locked && !Game.Player.Dead)
                GUI.Box(new Rect(W / 2 - 160, 100, 320, 34), "Click to capture the mouse", _box);

            if (NotebookOpen) DrawNotebook(W, H);
        }

        void DrawNotebook(float W, float H)
        {
            var r = new Rect(W * 0.1f, H * 0.1f, W * 0.8f, H * 0.78f);
            GUI.Box(r, "", _box);
            GUILayout.BeginArea(new Rect(r.x + 12, r.y + 8, r.width - 24, r.height - 16));
            var head = new GUIStyle(_label) { fontStyle = FontStyle.Bold, normal = { textColor = AMBER } };
            GUILayout.Label("Notebook: pick a suspect and 3 clues that point at them", head);
            GUILayout.BeginHorizontal();
            GUILayout.BeginVertical(GUILayout.Width(r.width * 0.38f));
            GUILayout.Label("Suspects (click to read alibi)", head);
            _scrollA = GUILayout.BeginScrollView(_scrollA, GUILayout.Height(r.height * 0.6f));
            foreach (var v in Game.Round.Mystery.Villagers)
            {
                if (!v.Alive) continue;
                var prev = GUI.contentColor; GUI.contentColor = _suspect == v.Id ? AMBER : PAPER;
                if (GUILayout.Button((_suspect == v.Id ? "> " : "") + v.Name, _btn, GUILayout.Height(36)))
                {
                    _suspect = _suspect == v.Id ? 0 : v.Id;
                    _detail = v.Name + ": \"" + v.Alibi + "\"";
                }
                GUI.contentColor = prev;
            }
            GUILayout.EndScrollView();
            GUILayout.EndVertical();
            GUILayout.BeginVertical();
            GUILayout.Label("Clues you have found", head);
            _scrollB = GUILayout.BeginScrollView(_scrollB, GUILayout.Height(r.height * 0.6f));
            var found = Game.Round.FoundClues();
            if (found.Count == 0) GUILayout.Label("None yet. After each night, search the glowing spot by the victim's house.", _label);
            foreach (var c in found)
            {
                bool on = _clues.Contains(c.Id);
                var prev = GUI.contentColor; GUI.contentColor = on ? AMBER : PAPER;
                string line = $"[{(on ? "x" : " ")}] Night {c.Night}: {Mystery.ClueName(c.Kind)}, points to {Game.Round.Mystery.Get(c.PointsTo).Name}";
                if (GUILayout.Button(line, _btn, GUILayout.Height(36))) { if (on) _clues.Remove(c.Id); else _clues.Add(c.Id); }
                GUI.contentColor = prev;
            }
            GUILayout.EndScrollView();
            GUILayout.EndVertical();
            GUILayout.EndHorizontal();
            GUILayout.Label(_detail, _label, GUILayout.Height(60));
            GUILayout.BeginHorizontal();
            if (GUILayout.Button("Accuse", _btn, GUILayout.Width(160), GUILayout.Height(40)))
            {
                if (_suspect == 0) _detail = "Pick a suspect first.";
                else { _detail = Game.Accuse(_suspect, new List<int>(_clues)); _suspect = 0; _clues.Clear(); NotebookChanged(); }
            }
            GUILayout.FlexibleSpace();
            if (GUILayout.Button("Close", _btn, GUILayout.Width(120), GUILayout.Height(40))) NotebookOpen = false;
            GUILayout.EndHorizontal();
            GUILayout.EndArea();
        }
    }
}
