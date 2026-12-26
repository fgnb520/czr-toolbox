"use strict";
(() => {
  // web/src/audio-util.ts
  function normalizeVolume(vol) {
    if (typeof vol !== "number" || !isFinite(vol)) return 0.8;
    return Math.max(0, Math.min(1, vol));
  }
  function clampPlaybackRate(speed2) {
    if (typeof speed2 !== "number" || !isFinite(speed2)) return 1;
    return Math.max(0.3, Math.min(2, speed2));
  }
  function isSoundMuted(soundOn) {
    return soundOn !== true;
  }
  function normalizeMuted(v) {
    return !!v;
  }
  function isGunId(id) {
    return id === 10205 || id === 10282 || id === 400005;
  }
  function gunKind(id) {
    return id === 400005 ? "shotgun" : "nagan";
  }
  function meleeSoundKey(id) {
    if (id === 10217) return "spear";
    if (id === 10248) return "umbrella";
    if (id === 10281) return "pipa";
    if (id === 10215) return "whip";
    if (id === 10214) return "woodsword";
    return null;
  }
  function blockSoundKey(heldId) {
    if (heldId === 10248) return "umbrella_defense";
    if (heldId === 10217) return "spear_defense";
    return null;
  }
  function impactSound(weaponId, isAct) {
    const wid = weaponId | 0;
    if (wid === 10281 || wid === 10283) return { key: "pipa_wave", volume: isAct ? 0.65 : 0.4 };
    return { key: "impact", volume: isAct ? 0.6 : 0.4 };
  }
  function recentShotTimes(rounds, t, pointFn, windowMs = 600) {
    if (!rounds || !rounds.length) return [];
    const out = [];
    let i = pointFn(rounds, t);
    for (let k = i; k > 0; k--) {
      if (rounds[k][0] < t - windowMs) break;
      if (rounds[k][1] < rounds[k - 1][1]) out.push(rounds[k][0]);
    }
    return out.reverse();
  }
  function stepCue(spd) {
    const v = typeof spd === "number" ? spd : 0;
    if (v <= 0.8) return null;
    if (v > 6) return { key: "step_run", gap: 280, volume: 0.35 };
    return { key: "step_walk", gap: 460, volume: 0.28 };
  }

  // web/src/audio.ts
  (function() {
    "use strict";
    const W = window;
    const S = W.CZR_SOUNDS || {};
    const last = {};
    let lastStep = -1e9;
    let prevTick = -1e9;
    let muted = isSoundMuted(W.CZR_SOUND_ON);
    W.CZR_AUDIO_SET_MUTED = function(v) {
      muted = normalizeMuted(v);
      if (muted) stopAllJets();
    };
    const jet = {};
    function stopJet(key) {
      const st = jet[key];
      if (!st) return;
      st.fly = false;
      if (st.audio) {
        try {
          st.audio.pause();
          st.audio.currentTime = 0;
        } catch (e) {
        }
        st.audio = null;
      }
    }
    function stopAllJets() {
      for (const k in jet) stopJet(k);
    }
    function jetSet(p, flying) {
      const key = "j" + p.e;
      const st = jet[key] || (jet[key] = { fly: false, audio: null });
      const isAct = p === active;
      if (flying && !st.fly) {
        st.fly = true;
        play("jetpack_start", isAct ? 0.75 : 0.45);
        const arr = S["jetpack_loop"];
        if (arr && arr.length) {
          try {
            const a = new Audio(arr[Math.floor(Math.random() * arr.length)]);
            a.loop = true;
            a.volume = isAct ? 0.55 : 0.32;
            if (typeof speed === "number") a.playbackRate = clampPlaybackRate(speed);
            const pr = a.play();
            if (pr && pr.catch) pr.catch(function() {
            });
            st.audio = a;
          } catch (e) {
          }
        }
      } else if (flying && st.fly) {
        if (st.audio && typeof speed === "number") {
          try {
            st.audio.playbackRate = clampPlaybackRate(speed);
          } catch (e) {
          }
        }
      } else if (!flying && st.fly) stopJet(key);
    }
    W.CZR_AUDIO_MUTED = function() {
      return muted;
    };
    function play(key, vol) {
      if (muted) return;
      const arr = S[key];
      if (!arr || !arr.length) return;
      try {
        const a = new Audio(arr[Math.floor(Math.random() * arr.length)]);
        a.volume = normalizeVolume(vol);
        if (typeof speed === "number") a.playbackRate = clampPlaybackRate(speed);
        const p = a.play();
        if (p && p.catch) p.catch(function() {
        });
      } catch (e) {
      }
    }
    function once(key, tag) {
      if (last[key] === tag) return false;
      last[key] = tag;
      return true;
    }
    function recentShots(e, t) {
      const rounds = game.equipment && game.equipment[e] && game.equipment[e][3] || [];
      return recentShotTimes(rounds, t, currentPoint, 600);
    }
    W.CZR_AUDIO_TICK = function(s) {
      if (muted) {
        stopAllJets();
        return;
      }
      if (typeof game === "undefined" || !game || typeof bagNow !== "function") return;
      if (Math.abs(time - prevTick) > 800) {
        for (const k in last) delete last[k];
        stopAllJets();
      }
      prevTick = time;
      for (const p of game.players) {
        let bag;
        try {
          bag = bagNow(p);
        } catch (e) {
          continue;
        }
        const held = bag.held;
        const gun = bag.gun ? held && held.id === 400005 ? "shotgun" : "nagan" : null;
        let jetFly = false;
        if (bag.jetpack) {
          const jump = atTime(p.jump);
          const gi = currentPoint(p.ground || [], time);
          const gr = p.ground ? p.ground[gi] : null;
          const launch = jump && jump[1] === 1 && time - jump[0] < 1300 && !(gr && gr[1] === 1 && gr[0] > jump[0]);
          jetFly = !!(launch || gr && gr[1] === 0 && time - gr[0] < 8e3);
        }
        jetSet(p, jetFly);
        const key = "p" + p.e;
        for (const it of bag.items || []) {
          if (!it || !isGunId(it.id)) continue;
          const g = gunKind(it.id);
          for (const ts of recentShots(it.e, time)) {
            if (once("shot" + key + ":" + it.e, ts)) play("shot_" + g, p === active ? 0.85 : 0.55);
          }
        }
        if (bag.reload && gun && bag.reloadAge < 220 && once("reload" + key, Math.round(time - bag.reloadAge))) play("reload_" + gun, 0.6);
        if (bag.strike) {
          const id = held ? held.id : 0;
          const mk = meleeSoundKey(id);
          if (mk && bag.dt < 320 && once("melee" + key, Math.round(time - bag.dt))) play(mk, 0.7);
        }
        if (held && held.id === 10248 && bag.floatAge < 300 && once("ub" + key, Math.round(time - bag.floatAge)))
          play(bag.floating ? "umbrella_open" : "umbrella_close", 0.55);
        if (held && (held.id === 10217 || held.id === 10214) && bag.lastStrikeV === 2 && bag.lastStrikeDt < 220 && once("chg" + key, Math.round(time - bag.lastStrikeDt)))
          play(held.id === 10217 ? "spear_charge" : "woodsword_charge", 0.55);
        if (held && held.id === 10281 && bag.pipaChargeOn && bag.chargeAge < 180 && once("pipacharge" + key, Math.round(time - bag.chargeAge))) play("pipa_charge", 0.55);
      }
      const A = W.CZR_ANALYSIS && W.CZR_ANALYSIS.data;
      if (A && A.shots && A.shots.length) {
        let lo = 0, hi = A.shots.length;
        while (lo < hi) {
          const m = lo + hi >> 1;
          if (A.shots[m].t < time - 260) lo = m + 1;
          else hi = m;
        }
        for (let i = lo; i < A.shots.length && A.shots[i].t <= time; i++) {
          const sh = A.shots[i];
          if (!sh.hit) continue;
          const isAct = active && sh.shooter === active.e;
          if (sh.hpLoss === 0 && sh.victim) {
            const vp2 = game.players.find((p) => p.e === sh.victim);
            const vb2 = vp2 ? bagNow(vp2) : null;
            const vid2 = vb2 && vb2.held ? vb2.held.id : 0;
            const blockKey = blockSoundKey(vid2);
            if (blockKey) {
              if (once("block" + sh.victim, Math.round(sh.t))) play(blockKey, 0.6);
              continue;
            }
          }
          const wid = sh.weaponId | 0;
          if (once("impact" + sh.shooter, Math.round(sh.t))) {
            const hit = impactSound(wid, isAct);
            play(hit.key, hit.volume);
          }
        }
      }
      const cue = stepCue(s && typeof s.vel === "number" ? s.vel : 0);
      if (cue && time - lastStep >= cue.gap) {
        lastStep = time;
        play(cue.key, cue.volume);
      }
    };
  })();
})();
