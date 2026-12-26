import gc
import json
from pathlib import Path

from assets import get, pathof, rows

clips = {}
for n in rows:
    if n.startswith(("1602bc", "d06bef", "8d0288", "55674", "8aba62")) and pathof(n):
        e = get(n)
        for o in e.objects:
            if o.type.name == "AnimationClip":
                try:
                    a = o.read()
                    clips[a.m_Name] = [
                        n,
                        o.path_id,
                        len(a.m_ClipBindingConstant.genericBindings),
                        round(a.m_MuscleClip.m_StopTime, 3),
                    ]
                except:
                    pass
        del e
        gc.collect()
print(len(clips))
Path("work/clips.json").write_text(json.dumps(clips))
