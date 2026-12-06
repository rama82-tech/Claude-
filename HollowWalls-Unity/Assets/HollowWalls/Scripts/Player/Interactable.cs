using System;
using System.Collections.Generic;
using UnityEngine;

namespace HollowWalls
{
    /// <summary>Something the player can use with E (replaces Roblox ProximityPrompt).</summary>
    public class Interactable : MonoBehaviour
    {
        public static readonly List<Interactable> All = new List<Interactable>();
        public string ActionText = "Interact", ObjectText = "";
        public float HoldDuration = 0f, MaxDistance = 12f;
        public Action<PlayerController> OnTriggered;

        void OnEnable() { All.Add(this); }
        void OnDisable() { All.Remove(this); }
    }
}
