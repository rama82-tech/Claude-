using System.Collections.Generic;
using UnityEngine;

namespace HollowWalls
{
    /// <summary>Builds the walled town, terrain, houses and trees.</summary>
    public static class WorldBuilder
    {
        static readonly Color STONE = Util.Rgb(107, 99, 88);
        static readonly Color WOOD = Util.Rgb(110, 78, 52);
        static readonly Color ROOF = Util.Rgb(70, 50, 45);
        static float _seedOffset;

        static float TownBlend(float r)
        {
            float t = Mathf.Clamp01((r - (Config.TOWN_RADIUS + 20f)) / 90f);
            return t * t * (3f - 2f * t);
        }

        static float Noise(float x, float z) => Mathf.PerlinNoise(x + 1000f + _seedOffset, z + 1000f + _seedOffset) * 2f - 1f;

        /// <summary>Height of the rolling countryside (flat inside the town).</summary>
        public static float GroundHeight(float x, float z)
        {
            float r = Mathf.Sqrt(x * x + z * z);
            float n = Noise(x / 220f, z / 220f) + 0.5f * Noise(x / 90f + 7f, z / 90f + 7f);
            return n * 38f * TownBlend(r);
        }

        /// <summary>Walkable height under a point (town plaza and ring road sit slightly above the terrain).</summary>
        public static float GroundAt(float x, float z)
        {
            float r = Mathf.Sqrt(x * x + z * z);
            if (r < Config.TOWN_RADIUS - 8f) return 0.2f;
            if (r < Config.TOWN_RADIUS + 30f) return 0.1f;
            return GroundHeight(x, z);
        }

        static void BuildTerrain(Transform parent)
        {
            const int step = 16, extent = 512;
            int n = extent * 2 / step + 1;
            var verts = new Vector3[n * n];
            var tris = new List<int>();
            for (int i = 0; i < n; i++)
                for (int j = 0; j < n; j++)
                {
                    float x = -extent + i * step, z = -extent + j * step;
                    verts[i * n + j] = new Vector3(x, GroundHeight(x, z), z);
                }
            for (int i = 0; i < n - 1; i++)
                for (int j = 0; j < n - 1; j++)
                {
                    int a = i * n + j, b = a + 1, c = a + n, d = c + 1;
                    tris.AddRange(new[] { a, b, c, b, d, c }); // faces up
                }
            var mesh = new Mesh { name = "Terrain", indexFormat = UnityEngine.Rendering.IndexFormat.UInt32, vertices = verts };
            mesh.SetTriangles(tris, 0);
            mesh.RecalculateNormals();
            var go = new GameObject("Terrain");
            go.transform.SetParent(parent, false);
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            go.AddComponent<MeshRenderer>().sharedMaterial = Util.Mat(Util.Rgb(74, 98, 56));
            go.AddComponent<MeshCollider>().sharedMesh = mesh;

            Disc("RingRoad", parent, Config.TOWN_RADIUS + 30f, 0.1f, Util.Rgb(110, 90, 68));
            Disc("Plaza", parent, Config.TOWN_RADIUS - 8f, 0.2f, Util.Rgb(120, 116, 108));
        }

        static void Disc(string name, Transform parent, float radius, float top, Color c)
        {
            // Cylinder primitive is 2 tall, so scale.y = thickness/2.
            var go = Util.Prim(PrimitiveType.Cylinder, name, parent, new Vector3(0, top - 0.5f, 0),
                               new Vector3(radius * 2f, 0.5f, radius * 2f), c, false);
            go.AddComponent<MeshCollider>();
        }

        static void BuildWall(Transform parent)
        {
            const int segments = 72;
            float circumference = 2f * Mathf.PI * Config.TOWN_RADIUS;
            float width = circumference / segments + 1f;
            for (int i = 0; i < segments; i++)
            {
                bool gate = i % 18 == 0;
                float a = i * 2f * Mathf.PI / segments;
                var pos = new Vector3(Mathf.Cos(a) * Config.TOWN_RADIUS, 0, Mathf.Sin(a) * Config.TOWN_RADIUS);
                var rot = Quaternion.LookRotation(-pos.normalized, Vector3.up); // forward points at the centre
                var seg = new GameObject(gate ? "Gate" : "WallSegment").transform;
                seg.SetParent(parent, false); seg.SetPositionAndRotation(pos, rot);
                if (gate)
                {
                    Util.Prim(PrimitiveType.Cube, "GateArch", seg, new Vector3(0, 43, 0), new Vector3(width, 14, 9), STONE);
                    Util.Prim(PrimitiveType.Cube, "GatePost", seg, new Vector3(-width / 2f + 1.5f, 18, 0), new Vector3(3, 36, 9), STONE);
                    Util.Prim(PrimitiveType.Cube, "GatePost", seg, new Vector3(width / 2f - 1.5f, 18, 0), new Vector3(3, 36, 9), STONE);
                }
                else Util.Prim(PrimitiveType.Cube, "Wall", seg, new Vector3(0, 25, 0), new Vector3(width, 50, 8), STONE);
            }
        }

        /// <summary>Builds a house; returns the doorstep position in front of it.</summary>
        static Vector3 BuildHouse(Transform parent, Vector3 pos)
        {
            pos.y = GroundAt(pos.x, pos.z);
            var house = new GameObject("House").transform;
            house.SetParent(parent, false);
            var toCentre = new Vector3(-pos.x, 0, -pos.z);
            house.SetPositionAndRotation(pos, Quaternion.LookRotation(toCentre, Vector3.up));
            Util.Prim(PrimitiveType.Cube, "Walls", house, new Vector3(0, 6, 0), new Vector3(18, 12, 14), WOOD);
            var l = Util.Prim(PrimitiveType.Cube, "RoofA", house, new Vector3(0, 14.6f, 3.4f), new Vector3(18.4f, 0.6f, 8.6f), ROOF);
            l.transform.localRotation = Quaternion.Euler(35f, 0, 0);
            var r = Util.Prim(PrimitiveType.Cube, "RoofB", house, new Vector3(0, 14.6f, -3.4f), new Vector3(18.4f, 0.6f, 8.6f), ROOF);
            r.transform.localRotation = Quaternion.Euler(-35f, 0, 0);
            Util.Prim(PrimitiveType.Cube, "Door", house, new Vector3(0, 3.5f, 7.1f), new Vector3(4, 7, 0.4f), Util.Rgb(60, 40, 28), false);
            return house.TransformPoint(new Vector3(0, 0, 11f));
        }

        static void BuildTrees(Transform parent, int seed)
        {
            var rng = new System.Random(seed);
            float Range(float a, float b) => a + (float)rng.NextDouble() * (b - a);
            int placed = 0;
            while (placed < 140)
            {
                float x = Range(-500, 500), z = Range(-500, 500);
                if (Mathf.Sqrt(x * x + z * z) <= Config.TOWN_RADIUS + 40f) continue;
                float y = GroundHeight(x, z), trunk = Range(12, 20), s = Range(10, 16);
                Util.Prim(PrimitiveType.Cylinder, "Trunk", parent, new Vector3(x, y + trunk / 2f, z),
                          new Vector3(2.5f, trunk / 2f, 2.5f), Util.Rgb(74, 58, 42));
                Util.Prim(PrimitiveType.Sphere, "Leaves", parent, new Vector3(x, y + trunk + s * 0.3f, z),
                          new Vector3(s, s, s), Util.Rgb(47, 61, 42), false);
                placed++;
            }
        }

        static void BuildChapel(Transform parent)
        {
            Util.Prim(PrimitiveType.Cube, "Chapel", parent, new Vector3(0, 13, -60), new Vector3(22, 26, 30), STONE);
            Util.Prim(PrimitiveType.Cube, "ChapelTower", parent, new Vector3(0, 25, -78), new Vector3(10, 50, 10), STONE);
            var bell = Util.Prim(PrimitiveType.Cube, "Lantern", parent, new Vector3(0, 46, -73), Vector3.one * 3f, Figure.WeakColor, false, true);
            var light = bell.AddComponent<Light>(); light.type = LightType.Point; light.range = 40f; light.color = Figure.WeakColor;
        }

        static void BuildMarket(Transform parent)
        {
            for (int i = 0; i < 6; i++)
            {
                float a = i * Mathf.PI / 3f;
                var pos = new Vector3(Mathf.Cos(a) * 30f, 0, Mathf.Sin(a) * 30f + 20f);
                Util.Prim(PrimitiveType.Cube, "Stall", parent, pos + Vector3.up * 2.2f, new Vector3(8, 4, 5), WOOD);
                Util.Prim(PrimitiveType.Cube, "Awning", parent, pos + Vector3.up * 8f, new Vector3(9, 0.5f, 6),
                          i % 2 == 0 ? Util.Rgb(140, 60, 50) : Util.Rgb(200, 170, 110), false);
            }
        }

        /// <summary>Builds everything under root; returns one doorstep position per villager.</summary>
        public static List<Vector3> Build(int seed, int villagerCount, Transform root)
        {
            _seedOffset = (seed % 1000) * 0.37f;
            BuildTerrain(root);
            BuildWall(root);
            BuildChapel(root);
            BuildMarket(root);
            var trees = new GameObject("Trees").transform; trees.SetParent(root, false);
            BuildTrees(trees, seed);
            var doorsteps = new List<Vector3>();
            for (int i = 0; i < villagerCount; i++)
            {
                float a = i * 2f * Mathf.PI / villagerCount + 0.2f;
                doorsteps.Add(BuildHouse(root, new Vector3(Mathf.Cos(a) * 110f, 0, Mathf.Sin(a) * 110f)));
            }
            return doorsteps;
        }
    }
}
