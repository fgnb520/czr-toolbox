"""Prepare and check a read-only Unity sampling job, optional for the browser viewer."""

import argparse
from collections import defaultdict
from pathlib import Path
import json
import os
import subprocess
import sys
import uuid

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
from assets import base_avatar, get, pathof, g, write_js
from wardrobe import bones, np
from motion import clips

WORK = ROOT / "work"
JOB = WORK / "unity-job.json"
RESULT = WORK / "unity-result.json"
VERSION = (
    (g / "persistentDataPath" / "Unity_Version").read_text(encoding="utf-8-sig").strip()
)


def source_file(name):
    path = pathof(name)
    if not path or not path.resolve().is_relative_to(g.resolve()):
        raise ValueError(f"Missing local source: {name}")
    return str(path)


def make_job():
    n, pack, avatar = base_avatar()
    if any(
        o.type.name
        not in {"Animator", "AssetBundle", "Avatar", "Transform", "GameObject"}
        for o in pack.objects
    ):
        raise ValueError("Skeleton package contains unexpected components")
    rig_path = next(
        k
        for k, v in pack.container.items()
        if v.type.name == "GameObject" and k.endswith(".fbx")
    )
    hierarchy = [o.read().m_Name for o in pack.objects if o.type.name == "GameObject"]
    target = {
        "file": source_file(n),
        "asset": rig_path,
        "avatar": avatar.m_Name,
    }
    nodes = ["Bip001 " + s for s in bones]
    if any(hierarchy.count(k) != 1 for k in nodes):
        raise ValueError("Incomplete bind pose")
    curves = json.loads(
        (ROOT / "data/motions.js")
        .read_text(encoding="utf8")
        .split("=", 1)[1]
        .strip()[:-1]
    )
    by_pack = defaultdict(list)
    for key, values in curves.items():
        n, path_id, *_ = clips["Ani_F_" + key]
        by_pack[n].append((key, path_id, len(values)))
    tracks = []
    for n, entries in by_pack.items():
        bundle = get(n)
        paths = {v.path_id: k for k, v in bundle.container.items()}
        ids = {v.path_id: v for v in bundle.objects if v.type.name == "AnimationClip"}
        for key, path_id, frames in entries:
            obj = ids[path_id].read()
            if obj.m_Name != "Ani_F_" + key:
                raise ValueError(key)
            # Some clips are sub-assets of a model. Load only AnimationClip objects.
            tracks.append(
                dict(
                    key=key,
                    name=obj.m_Name,
                    asset=paths.get(path_id, ""),
                    file=source_file(n),
                    frames=frames,
                )
            )
    job = dict(
        session=uuid.uuid4().hex,
        version=VERSION,
        rig=target,
        nodes=nodes,
        parents=[-1, 0, 1, 2, 3, 4, 0, 6, 7, 3, 9, 10, 11, 0, 13, 14, 3, 16, 17, 18],
        clips=tracks,
    )
    JOB.write_text(json.dumps(job, ensure_ascii=False, indent=2), encoding="utf8")
    print(
        f"{target['avatar']}, {len(nodes)} nodes, {len(by_pack)} bundles, {len(tracks)} clips, {sum(x['frames'] for x in tracks)} frames"
    )
    return job


def validate(job, result):
    if result["session"] != job["session"] or result["version"] != job["version"]:
        raise ValueError("Wrong editor version or stale sampling result")
    expected = {x["key"]: x["frames"] for x in job["clips"]}
    out = {}
    for row in result["tracks"]:
        k = row["key"]
        v = np.array(row["values"], dtype=float).reshape(expected[k], 83)
        if not np.all(np.isfinite(v)) or np.abs(v[:, :3]).max() > 2.5:
            raise ValueError("Invalid root position " + k)
        q = v[:, 3:].reshape(-1, 20, 4)
        if np.max(np.abs(np.linalg.norm(q, axis=2) - 1)) > 0.002:
            raise ValueError("Invalid rotations " + k)
        if k in out:
            raise ValueError("Duplicate clip " + k)
        if (
            k in {"St_Run_Forward_1", "St_Walk_Forward_1"}
            and np.max(1 - np.abs(np.sum(q[:, [6, 13]] * q[0, [6, 13]], axis=-1)))
            < 0.001
        ):
            raise ValueError("Stationary legs " + k)
        out[k] = v.round(6).tolist()
    if set(out) != set(expected):
        raise ValueError("Incomplete samples")
    return out


def editor_path(given):
    candidates = [
        given,
        os.environ.get("UNITY_EDITOR"),
    ]
    for drive in "CDEFGHIJKLMNOPQRSTUVWXYZ":
        for parent in (
            "Program Files/Unity/Hub/Editor",
            "Unity/Hub/Editor",
            "Unity/Editor",
        ):
            candidates.append(
                Path(drive + ":/") / parent / VERSION / "Editor/Unity.exe"
            )
    return next(
        (
            Path(s)
            for s in candidates
            if s and Path(s).is_file() and Path(s).name.lower() == "unity.exe"
        ),
        None,
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--editor")
    parser.add_argument("--prepare", action="store_true")
    parser.add_argument("--install-result", action="store_true")
    args = parser.parse_args()
    if args.install_result:
        job = json.loads(JOB.read_text(encoding="utf8"))
    else:
        job = make_job()
        if args.prepare:
            return
        editor = editor_path(args.editor)
        if editor is None:
            sys.exit(
                f"未找到 Unity {VERSION} 编辑器。可把对应的 Unity.exe 拖到采样脚本上。当前网页回放保持不变。"
            )
        if editor.resolve().is_relative_to(g.resolve()):
            sys.exit("Use a standalone editor outside the game directory.")
        finished = subprocess.run(
            [
                str(editor),
                "-batchmode",
                "-nographics",
                "-quit",
                "-projectPath",
                str(ROOT / "UnitySampler"),
                "-executeMethod",
                "ReplaySampler.Run",
                "-logFile",
                str(WORK / "unity-sampler.log"),
            ],
            timeout=480,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        if finished.returncode != 0:
            log = WORK / "unity-sampler.log"
            messages = (
                log.read_text(encoding="utf-8", errors="replace").lower()
                if log.exists()
                else ""
            )
            if any(
                msg in messages
                for msg in (
                    "no valid unity editor license",
                    "no valid license",
                    "license is not active",
                    "failed to activate",
                    "license is not available",
                )
            ):
                sys.exit(
                    "Unity 尚未激活。请在 Unity Hub 中登录并激活适用的许可证，再运行 Unity动作采样.cmd。原回放可继续使用。"
                )
            sys.exit(f"Unity 采样失败，退出码 {finished.returncode}，详见 {log}")
        if not RESULT.exists():
            sys.exit(
                "Unity 没有生成采样结果，原回放可继续使用。请查看 work/unity-sampler.log。"
            )
    result = json.loads(RESULT.read_text(encoding="utf-8-sig"))
    checked = validate(job, result)
    write_js("unityPose", "UNITY_POSES", {"version": VERSION, "clips": checked})
    print("Unity 动作已就绪，刷新回放页面即可使用。")


if __name__ == "__main__":
    main()
