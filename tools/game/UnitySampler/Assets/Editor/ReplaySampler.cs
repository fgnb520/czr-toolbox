using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using UnityEditor;
using UnityEngine;
using UnityEngine.Animations;
using UnityEngine.Playables;

// Only load the dedicated rig asset and clips. No game scenes or game scripts.
public static class ReplaySampler
{
    [Serializable] class Rig { public string file, asset, avatar; }
    [Serializable] class ClipSpec { public string key, name, file, asset; public int frames; }
    [Serializable] class Job
    {
        public string session, version;
        public Rig rig;
        public string[] nodes;
        public int[] parents;
        public ClipSpec[] clips;
    }
    [Serializable] class Track { public string key; public float[] values; }
    [Serializable] class Result { public string session, version; public Track[] tracks; }

    static AssetBundle Open(string file)
    {
        var bundle = AssetBundle.LoadFromFile(file);
        if (!bundle) throw new InvalidDataException("Cannot read bundle " + file);
        return bundle;
    }

    [MenuItem("Replay/Sample local animation clips")]
    public static void Run()
    {
        string work = Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", "work"));
        var job = JsonUtility.FromJson<Job>(File.ReadAllText(Path.Combine(work, "unity-job.json")));
        if (job.version != Application.unityVersion || job.nodes.Length != 20 || job.parents.Length != 20)
            throw new InvalidDataException("Unexpected Unity version or skeleton");
        var result = new List<Track>();
        var source = Open(job.rig.file);
        try
        {
            var rig = source.LoadAsset<GameObject>(job.rig.asset);
            if (!rig) throw new InvalidDataException("Rig not found");
            foreach (var group in job.clips.GroupBy(entry => entry.file))
            {
                var bundle = Open(group.Key);
                try
                {
                    foreach (var spec in group)
                    {
                        var assets = string.IsNullOrEmpty(spec.asset)
                            ? bundle.LoadAllAssets<AnimationClip>()
                            : bundle.LoadAssetWithSubAssets<AnimationClip>(spec.asset);
                        var clip = assets.SingleOrDefault(c => c && c.name == spec.name);
                        if (!clip) throw new InvalidDataException("Clip missing " + spec.name);
                        result.Add(Sample(job, rig, clip, spec));
                    }
                }
                finally { bundle.Unload(true); }
            }
        }
        finally { source.Unload(true); }
        var report = new Result { session = job.session, version = Application.unityVersion, tracks = result.ToArray() };
        File.WriteAllText(Path.Combine(work, "unity-result.json"), JsonUtility.ToJson(report));
        Debug.Log("Sampled " + result.Count + " tracks");
    }

    static Track Sample(Job job, GameObject original, AnimationClip clip, ClipSpec spec)
    {
        var root = UnityEngine.Object.Instantiate(original);
        root.hideFlags = HideFlags.HideAndDontSave;
        var graph = PlayableGraph.Create("ReplaySample");
        try
        {
            root.SetActive(true);
            var animator = root.GetComponent<Animator>();
            if (!animator || !animator.avatar || !animator.avatar.isValid || !animator.isHuman ||
                animator.avatar.name != job.rig.avatar)
                throw new InvalidDataException("Incompatible Avatar");
            var tree = root.GetComponentsInChildren<Transform>(true);
            var bones = job.nodes.Select(n => tree.Single(t => t.name == n)).ToArray();
            var inverseBind = bones.Select(t => Quaternion.Inverse(t.rotation)).ToArray();
            var bindHip = root.transform.InverseTransformPoint(bones[0].position);
            var bindRoot = root.transform.rotation;
            animator.runtimeAnimatorController = null;
            animator.applyRootMotion = false;
            animator.fireEvents = false;
            animator.cullingMode = AnimatorCullingMode.AlwaysAnimate;
            animator.Rebind();
            graph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
            var output = AnimationPlayableOutput.Create(graph, "Pose", animator);
            var playable = AnimationClipPlayable.Create(graph, clip);
            playable.SetApplyFootIK(false);
            playable.SetApplyPlayableIK(false);
            playable.SetSpeed(0);
            output.SetSourcePlayable(playable);
            graph.Play();
            var q = new Quaternion[bones.Length];
            var values = new float[spec.frames * (3 + bones.Length * 4)];
            int offset = 0;
            for (int frame = 0; frame < spec.frames; ++frame)
            {
                playable.SetTime(Math.Min(frame / 30.0, clip.length));
                graph.Evaluate(0);
                // The recording drives the actor root, so retain only the hip offset.
                var hip = root.transform.InverseTransformPoint(bones[0].position) - bindHip;
                values[offset++] = hip.x;
                values[offset++] = hip.y;
                values[offset++] = -hip.z;
                for (int i = 0; i < bones.Length; ++i)
                {
                    q[i] = Quaternion.Inverse(root.transform.rotation) * bones[i].rotation * inverseBind[i] * bindRoot;
                    var local = job.parents[i] < 0 ? q[i] : Quaternion.Inverse(q[job.parents[i]]) * q[i];
                    // The viewer reflects the Z axis, and its bind rotations are identity.
                    values[offset++] = -local.x;
                    values[offset++] = -local.y;
                    values[offset++] = local.z;
                    values[offset++] = local.w;
                }
            }
            return new Track { key = spec.key, values = values };
        }
        finally
        {
            if (graph.IsValid()) graph.Destroy();
            UnityEngine.Object.DestroyImmediate(root);
        }
    }
}
