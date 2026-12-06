using UnityEngine;

namespace HollowWalls
{
    /// <summary>
    /// Third-person player. WASD move, mouse look, Space jump, left click slash, Q dash,
    /// hold E to interact, N notebook.
    /// </summary>
    [RequireComponent(typeof(CharacterController))]
    public class PlayerController : MonoBehaviour
    {
        public static PlayerController Create(HollowGame game)
        {
            var go = new GameObject("Player");
            var cc = go.AddComponent<CharacterController>();
            cc.height = 5f; cc.radius = 1.1f; cc.center = new Vector3(0, 2.6f, 0); cc.stepOffset = 0.6f; cc.slopeLimit = 55f;
            var p = go.AddComponent<PlayerController>();
            p._game = game; p._cc = cc;
            p._fig = Figure.Create("Body", Util.Rgb(60, 110, 190), Util.Rgb(234, 192, 158), Util.Rgb(50, 46, 42), go.transform);
            // The blade, held in the right hand.
            var blade = Util.Prim(PrimitiveType.Cube, "Blade", p._fig.RightHand, new Vector3(0, -1.9f, 1.6f), new Vector3(0.3f, 0.3f, 4.2f),
                                  Util.Rgb(216, 216, 224), false);
            p._health = Config.PLAYER_MAX_HEALTH;
            p.SetupCamera();
            return p;
        }

        HollowGame _game; CharacterController _cc; Figure _fig; Camera _cam;
        float _yaw, _pitch = 15f, _vy, _health, _lastSlash = -9, _dashEnd, _dashReady, _respawnAt, _lastHit = -99;
        Vector3 _dashDir;
        float _hold; Interactable _holdTarget;

        public bool Dead { get; private set; }
        public float Health => _health;
        public Interactable Prompt { get; private set; }
        public float PromptProgress => (_holdTarget != null && Prompt != null && Prompt.HoldDuration > 0f) ? _hold / Prompt.HoldDuration : 0f;
        public float DashCooldownLeft => Mathf.Max(0f, _dashReady - Time.time);

        void SetupCamera()
        {
            foreach (var c in FindObjectsOfType<Camera>()) c.enabled = false;
            var camGo = new GameObject("PlayerCamera");
            _cam = camGo.AddComponent<Camera>();
            camGo.AddComponent<AudioListener>();
            _cam.clearFlags = CameraClearFlags.SolidColor;
            _cam.fieldOfView = 70f; _cam.nearClipPlane = 0.3f; _cam.farClipPlane = 2500f;
            camGo.tag = "MainCamera";
        }

        public void Respawn()
        {
            Dead = false; _health = Config.PLAYER_MAX_HEALTH; _vy = 0;
            _cc.enabled = false;
            transform.position = new Vector3(0, WorldBuilder.GroundAt(0, 0) + 3f, 0);
            transform.rotation = Quaternion.identity; _yaw = 0;
            _fig.transform.localRotation = Quaternion.identity;
            _cc.enabled = true;
            _fig.gameObject.SetActive(true);
        }

        public void TakeDamage(float amount)
        {
            if (Dead) return;
            _health -= amount; _lastHit = Time.time;
            if (_health <= 0f)
            {
                _health = 0f; Dead = true; _respawnAt = Time.time + 3f;
                _fig.gameObject.SetActive(false);
                Burst.Spawn(transform.position + Vector3.up * 2f, Util.Rgb(190, 60, 50), 40, 1.2f, 25f);
            }
        }

        void Update()
        {
            if (_game == null) return;
            bool ui = Hud.NotebookOpen;
            bool locked = Cursor.lockState == CursorLockMode.Locked;
            if (!ui && !locked)
            {
                if (Input.GetMouseButtonDown(0)) { Cursor.lockState = CursorLockMode.Locked; Cursor.visible = false; }
            }
            else if (ui) { Cursor.lockState = CursorLockMode.None; Cursor.visible = true; }
            if (!ui && locked) { Cursor.visible = false; }

            if (Dead)
            {
                if (Time.time >= _respawnAt) Respawn();
                UpdateCamera();
                return;
            }
            if (Time.time - _lastHit > 3f && _health < Config.PLAYER_MAX_HEALTH) _health = Mathf.Min(Config.PLAYER_MAX_HEALTH, _health + Time.deltaTime);

            bool play = !ui && locked;
            if (play)
            {
                _yaw += Input.GetAxis("Mouse X") * 2.5f;
                _pitch = Mathf.Clamp(_pitch - Input.GetAxis("Mouse Y") * 2.5f, -20f, 70f);
            }
            var yawRot = Quaternion.Euler(0, _yaw, 0);
            Vector3 input = play ? new Vector3(Input.GetAxisRaw("Horizontal"), 0, Input.GetAxisRaw("Vertical")) : Vector3.zero;
            Vector3 move = yawRot * Vector3.ClampMagnitude(input, 1f);
            Vector3 vel = move * Config.PLAYER_WALK_SPEED;

            if (play && Input.GetKeyDown(KeyCode.Q) && Time.time >= _dashReady)
            {
                _dashReady = Time.time + Config.DASH_COOLDOWN; _dashEnd = Time.time + Config.DASH_TIME;
                _dashDir = move.sqrMagnitude > 0.01f ? move.normalized : transform.forward;
            }
            if (Time.time < _dashEnd) vel = _dashDir * Config.DASH_SPEED;

            if (_cc.isGrounded) { _vy = -2f; if (play && Input.GetKeyDown(KeyCode.Space)) _vy = 50f; }
            else _vy -= 196f * Time.deltaTime;
            vel.y = _vy;
            _cc.Move(vel * Time.deltaTime);

            if (move.sqrMagnitude > 0.01f && Time.time >= _dashEnd)
                transform.rotation = Quaternion.Slerp(transform.rotation, Quaternion.LookRotation(move), 12f * Time.deltaTime);
            _fig.Walking = move.sqrMagnitude > 0.01f && _cc.isGrounded;

            if (play && Input.GetMouseButtonDown(0) && Time.time >= _lastSlash + Config.SLASH_COOLDOWN) Slash(yawRot);
            UpdateInteract(play);
            UpdateCamera();
        }

        void Slash(Quaternion aim)
        {
            _lastSlash = Time.time;
            transform.rotation = aim; // face where the camera looks, so the strike lands
            _fig.Swing();
            Burst.Spawn("slash", transform.position + aim * Vector3.forward * 3f + Vector3.up * 3f);
            _game.Giants.Slash(transform.position, aim * Vector3.forward);
        }

        void UpdateInteract(bool play)
        {
            Interactable best = null; float bestD = float.MaxValue;
            foreach (var it in Interactable.All)
            {
                float d = Vector3.Distance(transform.position, it.transform.position);
                if (d <= it.MaxDistance && d < bestD) { best = it; bestD = d; }
            }
            Prompt = best;
            if (best == null || !play) { _hold = 0; _holdTarget = null; return; }
            if (_holdTarget != best) { _holdTarget = best; _hold = 0; }
            if (best.HoldDuration <= 0f)
            {
                if (Input.GetKeyDown(KeyCode.E)) best.OnTriggered?.Invoke(this);
            }
            else if (Input.GetKey(KeyCode.E))
            {
                _hold += Time.deltaTime;
                if (_hold >= best.HoldDuration) { _hold = 0; _holdTarget = null; best.OnTriggered?.Invoke(this); }
            }
            else _hold = 0;
        }

        void UpdateCamera()
        {
            var rot = Quaternion.Euler(_pitch, _yaw, 0);
            Vector3 pivot = transform.position + Vector3.up * 4.5f;
            Vector3 pos = pivot - rot * Vector3.forward * 16f;
            float ground = WorldBuilder.GroundAt(pos.x, pos.z) + 1f;
            if (pos.y < ground) pos.y = ground;
            _cam.transform.SetPositionAndRotation(pos, Quaternion.LookRotation(pivot - pos));
        }

        public void SetSkyColor(Color c) { if (_cam != null) _cam.backgroundColor = c; }
    }
}
