using UnityEngine;

namespace HollowWalls
{
    /// <summary>Short-lived particle burst made of tiny cubes (no particle assets needed).</summary>
    public class Burst : MonoBehaviour
    {
        Vector3 _vel; float _life, _age, _size;

        public static void Spawn(string effect, Vector3 pos)
        {
            switch (effect)
            {
                case "slash": Spawn(pos, Util.Rgb(242, 230, 201), 10, 0.6f, 18f); break;
                case "hit": Spawn(pos, Util.Rgb(230, 220, 200), 18, 1.2f, 25f); break;
                case "weak_hit": Spawn(pos, Figure.WeakColor, 45, 2f, 40f); break;
                case "giant_fall": Spawn(pos, Util.Rgb(200, 200, 200), 80, 6f, 20f); break;
                case "transform": Spawn(pos, Util.Rgb(255, 120, 60), 150, 5f, 35f); break;
            }
        }

        public static void Spawn(Vector3 pos, Color color, int count, float size, float speed)
        {
            for (int i = 0; i < count; i++)
            {
                var go = Util.Prim(PrimitiveType.Cube, "Spark", null, pos, Vector3.one * size, color, false, true);
                var b = go.AddComponent<Burst>();
                b._vel = Random.onUnitSphere * Random.Range(speed * 0.5f, speed);
                b._life = Random.Range(0.4f, 1.2f); b._size = size;
            }
        }

        void Update()
        {
            _age += Time.deltaTime;
            if (_age >= _life) { Destroy(gameObject); return; }
            transform.position += _vel * Time.deltaTime;
            _vel *= 1f - Time.deltaTime * 2f;
            transform.localScale = Vector3.one * _size * (1f - _age / _life);
        }
    }
}
