using System.Collections.Generic;
using UnityEngine;

namespace HollowWalls
{
    /// <summary>Material and primitive helpers. Everything in the game is built from Unity primitives at runtime.</summary>
    public static class Util
    {
        static Shader _shader;
        static readonly Dictionary<Color, Material> Cache = new Dictionary<Color, Material>();
        static readonly Dictionary<Color, Material> GlowCache = new Dictionary<Color, Material>();

        static Shader FindShader()
        {
            if (_shader != null) return _shader;
            _shader = Shader.Find("Universal Render Pipeline/Lit");
            if (_shader == null) _shader = Shader.Find("Standard");
            if (_shader == null) _shader = Shader.Find("Sprites/Default");
            return _shader;
        }

        public static Material Mat(Color c, bool glow = false)
        {
            var cache = glow ? GlowCache : Cache;
            if (cache.TryGetValue(c, out var m) && m != null) return m;
            m = new Material(FindShader()) { color = c };
            if (glow && m.HasProperty("_EmissionColor"))
            {
                m.EnableKeyword("_EMISSION");
                m.SetColor("_EmissionColor", c * 2f);
            }
            cache[c] = m;
            return m;
        }

        public static GameObject Prim(PrimitiveType type, string name, Transform parent, Vector3 localPos,
                                      Vector3 localScale, Color color, bool collider = true, bool glow = false)
        {
            var go = GameObject.CreatePrimitive(type);
            go.name = name;
            if (!collider) Object.Destroy(go.GetComponent<Collider>());
            go.transform.SetParent(parent, false);
            go.transform.localPosition = localPos;
            go.transform.localScale = localScale;
            go.GetComponent<Renderer>().sharedMaterial = Mat(color, glow);
            return go;
        }

        public static Color Rgb(int r, int g, int b) => new Color(r / 255f, g / 255f, b / 255f);
        public static Flat Flat(Vector3 v) => new Flat(v.x, v.z);
    }
}
