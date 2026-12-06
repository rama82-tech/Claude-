using System;
using System.Collections.Generic;
using UnityEngine;

namespace HollowWalls
{
    /// <summary>The eight townsfolk: walk between home and work, can be talked to with E.</summary>
    public class VillagerManager : MonoBehaviour
    {
        class Npc
        {
            public int Id; public Figure Fig; public Vector3 Home, Work;
            public bool GoWork = true, Arrived; public float Wait;
        }

        static readonly Color[] SHIRTS = {
            Util.Rgb(140, 109, 70), Util.Rgb(93, 107, 74), Util.Rgb(122, 90, 106), Util.Rgb(79, 95, 120),
            Util.Rgb(138, 122, 74), Util.Rgb(90, 122, 114), Util.Rgb(106, 74, 58), Util.Rgb(118, 106, 138) };
        static readonly Color[] SKIN = {
            Util.Rgb(234, 192, 158), Util.Rgb(198, 150, 112), Util.Rgb(141, 99, 70), Util.Rgb(245, 210, 180) };

        readonly Dictionary<int, Npc> _npcs = new Dictionary<int, Npc>();
        bool _night;

        public void Init(Mystery mystery, List<Vector3> doorsteps, Action<PlayerController, int> onTalk)
        {
            foreach (var v in mystery.Villagers)
            {
                var fig = Figure.Create(v.Name, SHIRTS[v.Id - 1], SKIN[v.Id % SKIN.Length], Util.Rgb(50, 46, 42), transform);
                Vector3 home = doorsteps[v.Id - 1];
                float wa = (v.Id - 1) * 2f * Mathf.PI / mystery.Villagers.Count + 1.3f;
                var work = new Vector3(Mathf.Cos(wa) * 40f, 0, Mathf.Sin(wa) * 40f + 10f);
                work.y = WorldBuilder.GroundAt(work.x, work.z);
                fig.transform.position = home;
                var it = fig.gameObject.AddComponent<Interactable>();
                it.ActionText = "Talk"; it.ObjectText = v.Name; it.MaxDistance = 12f;
                int id = v.Id;
                it.OnTriggered = p => onTalk(p, id);
                _npcs[v.Id] = new Npc { Id = v.Id, Fig = fig, Home = home, Work = work, Wait = UnityEngine.Random.Range(0f, 4f) };
            }
        }

        public void SetNight(bool night) { _night = night; }

        void Update()
        {
            foreach (var npc in _npcs.Values)
            {
                if (npc.Fig == null) continue;
                if (npc.Wait > 0f && !_night) { npc.Wait -= Time.deltaTime; npc.Fig.Walking = false; continue; }
                Vector3 target = (_night || !npc.GoWork) ? npc.Home : npc.Work;
                Vector3 pos = npc.Fig.transform.position;
                Vector3 d = new Vector3(target.x - pos.x, 0, target.z - pos.z);
                if (d.magnitude < 1.5f)
                {
                    npc.Fig.Walking = false;
                    if (!npc.Arrived) { npc.Arrived = true; npc.GoWork = !npc.GoWork; npc.Wait = UnityEngine.Random.Range(6f, 12f); }
                    continue;
                }
                npc.Arrived = false;
                Vector3 step = d.normalized * 7f * Time.deltaTime;
                pos += step;
                pos.y = WorldBuilder.GroundAt(pos.x, pos.z);
                npc.Fig.transform.position = pos;
                npc.Fig.transform.rotation = Quaternion.Slerp(npc.Fig.transform.rotation, Quaternion.LookRotation(d), 8f * Time.deltaTime);
                npc.Fig.Walking = true;
            }
        }

        public Vector3? HomeOf(int id) => _npcs.TryGetValue(id, out var n) ? n.Home : (Vector3?)null;

        /// <summary>Removes a villager (killed at night, or driven out after a wrong accusation).</summary>
        public void Remove(int id)
        {
            if (!_npcs.TryGetValue(id, out var n)) return;
            if (n.Fig != null) Destroy(n.Fig.gameObject);
            _npcs.Remove(id);
        }

        /// <summary>Hands the killer's figure over for the transformation and stops controlling it.</summary>
        public Figure TakeForTransform(int id)
        {
            if (!_npcs.TryGetValue(id, out var n)) return null;
            n.Fig.Walking = false;
            var it = n.Fig.GetComponent<Interactable>(); if (it != null) Destroy(it);
            _npcs.Remove(id);
            return n.Fig;
        }
    }
}
