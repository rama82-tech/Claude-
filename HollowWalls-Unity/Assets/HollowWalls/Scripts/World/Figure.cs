using UnityEngine;

namespace HollowWalls
{
    /// <summary>A plain blocky humanoid (pivot at the feet, faces +Z) with a simple walk swing.</summary>
    public class Figure : MonoBehaviour
    {
        Transform _legL, _legR, _armL, _armR;
        public GameObject WeakPoint;
        public bool Walking;
        float _phase;

        public static readonly Color WeakColor = Util.Rgb(255, 176, 46);

        public static Figure Create(string name, Color shirt, Color skin, Color pants, Transform parent = null)
        {
            var root = new GameObject(name);
            if (parent != null) root.transform.SetParent(parent, false);
            var f = root.AddComponent<Figure>();
            Transform Limb(string n, Vector3 hip, Vector3 size, Color c)
            {
                var pivot = new GameObject(n).transform;
                pivot.SetParent(root.transform, false);
                pivot.localPosition = hip;
                Util.Prim(PrimitiveType.Cube, n + "Mesh", pivot, new Vector3(0, -size.y / 2f, 0), size, c, false);
                return pivot;
            }
            f._legL = Limb("LegL", new Vector3(-0.5f, 2f, 0), new Vector3(0.9f, 2f, 1f), pants);
            f._legR = Limb("LegR", new Vector3(0.5f, 2f, 0), new Vector3(0.9f, 2f, 1f), pants);
            f._armL = Limb("ArmL", new Vector3(-1.4f, 3.9f, 0), new Vector3(0.8f, 1.8f, 0.8f), skin);
            f._armR = Limb("ArmR", new Vector3(1.4f, 3.9f, 0), new Vector3(0.8f, 1.8f, 0.8f), skin);
            Util.Prim(PrimitiveType.Cube, "Torso", root.transform, new Vector3(0, 3f, 0), new Vector3(2f, 2f, 1f), shirt, false);
            Util.Prim(PrimitiveType.Sphere, "Head", root.transform, new Vector3(0, 4.7f, 0), new Vector3(1.2f, 1.2f, 1.2f), skin, false);
            return f;
        }

        public Transform RightHand => _armR;

        /// <summary>Glowing weak point on the back (-Z) of the neck.</summary>
        public void AddWeakPoint()
        {
            if (WeakPoint != null) return;
            WeakPoint = Util.Prim(PrimitiveType.Cube, "WeakPoint", transform, new Vector3(0, 3.8f, -0.6f),
                                  new Vector3(0.9f, 0.6f, 0.3f), WeakColor, false, true);
            var l = WeakPoint.AddComponent<Light>();
            l.type = LightType.Point; l.color = WeakColor; l.range = 6f * Mathf.Max(1f, transform.localScale.x); l.intensity = 2f;
        }

        public void Paint(Color c)
        {
            foreach (var r in GetComponentsInChildren<Renderer>())
                if (r.gameObject != WeakPoint) r.sharedMaterial = Util.Mat(c);
        }

        /// <summary>Swing the right arm (used for the blade slash).</summary>
        public void Swing() { _swing = 0.25f; }
        float _swing;

        void Update()
        {
            float target = 0f;
            if (Walking) { _phase += Time.deltaTime * (transform.localScale.x > 2f ? 4f : 8f); target = Mathf.Sin(_phase) * 35f; }
            _legL.localRotation = Quaternion.Euler(target, 0, 0);
            _legR.localRotation = Quaternion.Euler(-target, 0, 0);
            _armL.localRotation = Quaternion.Euler(-target, 0, 0);
            if (_swing > 0f) { _swing -= Time.deltaTime; _armR.localRotation = Quaternion.Euler(-120f * (_swing / 0.25f), 0, 0); }
            else _armR.localRotation = Quaternion.Euler(target, 0, 0);
        }
    }
}
