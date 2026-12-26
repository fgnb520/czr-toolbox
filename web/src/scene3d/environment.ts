// 经典脚本（非模块）：顶层声明与其它 assets/3d/*.js 共享全局词法作用域，禁止 bundle/IIFE。
"use strict";
// Keep lighting, sky and water deterministic when scrubbing the replay.
const atmosphere: Record<string, any> = {
  clock: { value: 0 },
  night: { value: 0 },
  horizon: { value: new T.Color() },
  zenith: { value: new T.Color() },
  sunDir: { value: new T.Vector3(-0.47, 0.71, -0.52).normalize() },
  lamps: [],
  vehicles: [],
  nodes: [],
  point: new T.Vector3(),
  indoor: false,
  cabin: false,
  clear: false,
};

function softenShadowEdge(shader: any): void {
  const code = T.ShaderChunk.shadowmap_pars_fragment.replace(
    "return shadow;",
    `
    vec2 boundary = abs(shadowCoord.xy-.5);
    return mix(shadow,1.,smoothstep(.3,.49,max(boundary.x,boundary.y)));
  `,
  );
  shader.fragmentShader = shader.fragmentShader.replace("#include <shadowmap_pars_fragment>", code);
}
function sceneMaterial(id: string): any {
  if (id === "WATER") return waterMaterial();
  const special = id === "SPLAT";
  const normals = WORLD.normals || {};
  const normalKey = normals[special ? "land0" : id];
  const m = new T.MeshLambertMaterial({
    color: id ? 0xffffff : 0x68656a,
    map: id ? texOf(id) : null,
    normalMap: normalKey ? texOf(normalKey) : null,
    normalScale: new T.Vector2(special ? 0.52 : 0.46, special ? 0.52 : 0.46),
    side: T.DoubleSide,
    alphaTest: /leaf/i.test(id) ? 0.39 : 0,
  });
  m.onBeforeCompile = softenShadowEdge;
  if (special) {
    const layers = [0, 1, 2].map((i) => texOf("land" + i));
    const useRelief = [0, 1, 2].every((i) => normals["land" + i]);
    const scales = (
      WORLD.terrainUV || [
        [126, 126, 0, 0],
        [144, 144, 0, 0],
        [44, 36, 0, 0],
      ]
    ).map((v: any[]) => new T.Vector4(...v));
    m.onBeforeCompile = (shader: any) => {
      softenShadowEdge(shader);
      layers.forEach((v, i) => {
        shader.uniforms["land" + i] = { value: v };
        shader.uniforms["repeat" + i] = { value: scales[i] };
        if (useRelief && i) shader.uniforms["relief" + i] = { value: texOf(normals["land" + i]) };
      });
      shader.fragmentShader =
        "uniform sampler2D land0,land1,land2,relief1,relief2; uniform vec4 repeat0,repeat1,repeat2;\n" +
        shader.fragmentShader.replace(
          "#include <map_fragment>",
          `
          vec3 layers=texture2D(map,vMapUv).rgb;
          layers/=max(.001,dot(layers,vec3(1.)));
          vec2 uv0=vMapUv*repeat0.xy+repeat0.zw;
          vec2 uv1=vMapUv*repeat1.xy+repeat1.zw;
          vec2 uv2=vMapUv*repeat2.xy+repeat2.zw;
          diffuseColor.rgb*=texture2D(land0,uv0).rgb*layers.r+texture2D(land1,uv1).rgb*layers.g+texture2D(land2,uv2).rgb*layers.b;
        `,
        );
      if (useRelief)
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <normal_fragment_maps>",
          `
          vec3 relief=texture2D(normalMap,uv0).xyz*layers.r+texture2D(relief1,uv1).xyz*layers.g+texture2D(relief2,uv2).xyz*layers.b;
          relief=relief*2.-1.;
          relief.xy*=normalScale;
          normal=normalize(tbn*normalize(relief));
        `,
        );
    };
  }
  return m;
}
function waterMaterial(): any {
  const water = WORLD.water || {};
  const mapKey = WORLD.normals?.Water;
  const depth = (water._DepthColor || [0.24, 0.27, 0.28]).slice(0, 3);
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: {
      uTime: atmosphere.clock,
      uNight: atmosphere.night,
      horizon: atmosphere.horizon,
      deep: { value: new T.Color(...depth).convertSRGBToLinear() },
      tex: { value: texOf(mapKey || "land1") },
      sunDir: atmosphere.sunDir,
    },
    vertexShader: `varying vec3 positionWS;
      void main(){vec4 world=modelMatrix*vec4(position,1.);positionWS=world.xyz;
      gl_Position=projectionMatrix*viewMatrix*world;}`,
    fragmentShader: `varying vec3 positionWS;
      uniform vec3 horizon,deep,sunDir; uniform sampler2D tex; uniform float uTime,uNight;
      void main(){
        vec2 uv=positionWS.xz;
        vec2 d=texture2D(tex,uv*.055+uTime*vec2(.013,.008)).xy+
               texture2D(tex,uv.yx*.11+uTime*vec2(-.01,.007)).xy-1.;
        vec3 n=normalize(vec3(d.x*.31,1.,d.y*.31));
        vec3 v=normalize(cameraPosition-positionWS);
        float f=pow(1.-clamp(dot(v,n),.0,1.),3.);
        float sun=pow(max(0.,dot(reflect(-v,n),sunDir)),135.);
        vec3 color=mix(deep*vec3(.55,1.25,1.48)*(1.-.73*uNight),horizon,.08+f*.67);
        color+=vec3(.98,.82,.62)*sun*(1.-uNight*.94);
        color=mix(color,horizon,smoothstep(55.,280.,distance(cameraPosition,positionWS)));
        gl_FragColor=vec4(color,.89+.10*f);
        #include <colorspace_fragment>
      }`,
  });
}
function makeSky(): any {
  const sky = new T.Mesh(
    new T.SphereGeometry(485, 44, 22),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        horizon: atmosphere.horizon,
        zenith: atmosphere.zenith,
        uNight: atmosphere.night,
        sunDir: atmosphere.sunDir,
        star: { value: texOf(WORLD.textures.PVP_SkyStar01_D ? "PVP_SkyStar01_D" : "land0") },
      },
      vertexShader: `varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 d;uniform vec3 horizon,zenith,sunDir; uniform float uNight;uniform sampler2D star;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
      }
      void main(){
        vec3 view=normalize(d);float altitude=clamp(view.y,0.,1.);
        vec3 color=mix(horizon,zenith,pow(smoothstep(.008,1.,altitude),.42));
        vec2 uv=view.xz/max(.14,altitude+.09)*vec2(1.4,2.4);
        float cloud=noise(uv)*.53+noise(uv*2.31)*.27+noise(uv*5.68)*.13+noise(uv*11.3)*.07;
        color=mix(color,mix(vec3(1.,.95,.88),vec3(.045,.079,.16),uNight),
            smoothstep(.41,.77,cloud)*.6*smoothstep(.01,.27,altitude));
        float facing=max(dot(view,sunDir),0.);
        color+=mix(vec3(1.,.74,.43),vec3(.19,.29,.63),uNight)*(pow(facing,11.)*.29+pow(facing,380.)*.54+smoothstep(.99959,.99984,facing));
        if(uNight>.5)color+=texture2D(star,view.xz/(altitude+1.)*3.).rgb*smoothstep(.02,.25,altitude)*.53;
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  return sky;
}

function installEnvironment(sun: any): void {
  const a = atmosphere;
  a.dome = makeSky();
  scene.add(a.dome, sun.target);
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = T.PCFSoftShadowMap;
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 144 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.00017;
  sun.shadow.normalBias = 0.034;
  for (let j = 0; j < 5; j++) {
    const lamp = new T.PointLight(0xffffff, 0, 10, 1.55);
    scene.add(lamp);
    a.lamps.push(lamp);
  }
  a.cone = new T.SpotLight(0xf2f5ff, 0, 24, 0.58, 0.83, 1.35);
  scene.add(a.cone, a.cone.target);
}
// The recording supplies prefab transforms. Light positions are relative to those prefabs.
function prepareLighting(): void {
  const a = atmosphere;
  a.vehicles = [];
  a.nodes = [];
  for (const tr of tracks) {
    if (tr.id === 10023) a.vehicles.push({ inv: tr.obj.matrixWorld.clone().invert(), tr });
    const lamps = WORLD.models[tr.id].lights || [];
    for (const [x, y, z, type, power, range, r, g, b] of lamps) {
      if (range < 1 || power < 0.09) continue;
      const pos = new T.Vector3(x, y, -z).applyMatrix4(tr.obj.matrixWorld);
      const strength = Math.min(power, 14) * (type === 3 ? 2.4 : type === 0 ? 2.2 : 1.48);
      a.nodes.push({
        pos,
        inside: tr.inside,
        vehicle: tr.id === 10023,
        tr,
        color: new T.Color(r, g, b).convertSRGBToLinear(),
        range: Math.min(19, range),
        strength,
      });
    }
  }
}
function updateLighting(s: any, here: any, dir: any): void {
  const a = atmosphere,
    { sun, sky } = scene.userData;
  const preset = $("lighting").value,
    inside = s.inside;
  const clear = preset === "clear",
    night = preset === "night";
  let cab = null;
  if (!inside)
    for (const v of a.vehicles) {
      const p = a.point.copy(here).applyMatrix4(v.inv);
      if (Math.abs(p.x) < 3.5 && p.z > -0.65 && p.z < 18.9 && p.y > 1.4 && p.y < 7.85) {
        cab = v.tr;
        break;
      }
    }
  const sheltered = inside || !!cab;
  a.cabin = !!cab;
  a.indoor = inside;
  a.clear = clear;
  a.clock.value = time * 0.001;
  a.night.value = night ? 1 : 0;
  const view = $("view");
  view.classList.toggle("indoors", sheltered || night);
  view.classList.toggle("review-light", clear);
  const haze = night ? 0x223451 : clear ? 0xb7cedb : 0xe2d6c2;
  a.horizon.value.setHex(haze);
  if (night && WORLD.sky?._SkyNoiseColor)
    a.zenith.value.fromArray(WORLD.sky._SkyNoiseColor).convertSRGBToLinear();
  else a.zenith.value.setHex(0x5881ad);
  scene.background.setHex(inside ? 0x11141e : haze);
  scene.fog.color.setHex(inside ? (clear ? 0x223340 : 0x0c101b) : haze);
  scene.fog.density = inside ? (clear ? 0.033 : 0.059) : night ? 0.0085 : clear ? 0.0048 : 0.0076;
  a.dome.visible = !inside;
  a.dome.position.copy(cam.position);
  const dim = night || sheltered;
  sky.color.setHex(dim ? 0xc1d3fa : 0xd6e8ff);
  sky.groundColor.setHex(dim ? 0x786d79 : 0xb89e85);
  sky.intensity = clear ? (inside ? 1.67 : 1.88) : inside ? 0.35 : cab ? 0.52 : night ? 0.61 : 1.52;
  sun.color.setHex(dim ? 0xb8ccff : 0xffe6c5);
  sun.intensity = clear ? (inside ? 0.65 : 1.9) : inside ? 0.08 : cab ? 0.31 : night ? 0.68 : 2.16;
  sun.shadow.autoUpdate = !inside;
  if (inside) sun.intensity = clear ? 0.52 : 0;
  const target = sun.target.position;
  target.copy(here).multiplyScalar(8).round().multiplyScalar(0.125);
  sun.position.copy(target).addScaledVector(a.sunDir.value, 72);
  const torchPower = clear ? 18 : inside ? 5.7 : cab ? 4.2 : night ? 4 : 1.2;
  torch.position.copy(here).addScaledVector(dir, mode === "third" ? -1.05 : -0.15);
  torch.position.y += 0.65;
  torch.intensity = torchPower;
  torch.distance = dim ? 7 : 4;
  torch.color.setHex(dim ? 0xd5dcff : 0xffeddb);
  a.cone.intensity = dim && !clear ? (inside ? 27 : cab ? 14 : 19) : 0;
  a.cone.position.copy(here).addScaledVector(dir, 0.32);
  a.cone.target.position.copy(here).addScaledVector(dir, 12);
  const near: any[] = [];
  for (const n of a.nodes) {
    if (n.inside !== inside || (n.vehicle && n.tr !== cab)) continue;
    const d = n.pos.distanceToSquared(here);
    if (d > (n.range + 7) ** 2) continue;
    n.score = (n.strength / (d + 3)) * Math.max(0, 1 - d / (n.range + 7) ** 2);
    near.push(n);
  }
  near.sort((x, y) => y.score - x.score);
  const cutoff = near[a.lamps.length]?.score || 0;
  for (let j = 0; j < a.lamps.length; j++) {
    const lamp = a.lamps[j],
      n = near[j];
    lamp.intensity = 0;
    if (!n) continue;
    lamp.color.copy(n.color);
    lamp.position.copy(n.pos);
    lamp.distance = n.range;
    const fade = smoothRange(n.score - cutoff, 0, 0.042);
    lamp.intensity = n.strength * fade * (clear ? 0.17 : cab ? 0.7 : inside ? 0.72 : 1);
  }
}

function lightCharacter(material: any): void {
  material.onBeforeCompile = (shader: any) => {
    softenShadowEdge(shader);
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
      // Retain albedo detail when the viewing light is close to the player's head.
      vec3 gain=outgoingLight/max(vec3(.006), diffuseColor.rgb);
      outgoingLight=diffuseColor.rgb*(1.34*gain/(.92+gain));
      float edge=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.4);
      outgoingLight+=vec3(.12,.18,.27)*edge*(.4+.6*max(0.,normal.y));
      #include <opaque_fragment>
    `,
    );
  };
}

// A soft contact patch on the actual floor, never attached to a wall or to an airborne actor.
let contactDisc: any, contactMaterial: any;
const down: any = new T.Vector3(0, -1, 0),
  normalAxis: any = new T.Vector3(0, 0, 1);
function updateContact(body: any, q: any, near: any[], tracked: boolean): void {
  let patch = body.userData.contact;
  if (patch) patch.visible = false;
  if (!tracked || q.motion?.airborne || !body.visible) return;
  ray.set(new T.Vector3(q.x, q.y + 0.4, -q.z), down);
  ray.near = 0;
  ray.far = 0.88;
  const hit = collisions(near);
  if (!hit || !hit.face || hit.point.y > q.y + 0.2) return;
  const n = hit.face.normal
    .clone()
    .applyNormalMatrix(new T.Matrix3().getNormalMatrix(hit.object.matrixWorld));
  if (n.y < 0) n.negate();
  if (n.y < 0.46) return;
  if (!patch) {
    contactDisc ??= new T.PlaneGeometry(1.15, 1.15);
    contactMaterial ??= new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
      vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 v;void main(){
        float r=length((v-.5)*2.);
        gl_FragColor=vec4(.018,.02,.038,.49*(1.-smoothstep(0.,1.,r)));
        #include <colorspace_fragment>
      }`,
    });
    patch = body.userData.contact = new T.Mesh(contactDisc, contactMaterial);
    body.add(patch);
  }
  patch.visible = true;
  patch.position.copy(hit.point).addScaledVector(n, 0.008);
  body.worldToLocal(patch.position);
  n.applyQuaternion(body.quaternion.clone().invert());
  patch.quaternion.setFromUnitVectors(normalAxis, n);
  patch.scale.setScalar(clamp(1.1 - Math.abs(q.y - hit.point.y), 0.55, 1));
}
