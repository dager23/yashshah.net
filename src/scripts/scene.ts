/**
 * Stratosphere WebGL scene: Earth limb + atmosphere, stars, the flight plan
 * curve, the aircraft rig and its contrail. Loaded lazily after the hero paints.
 *
 * The aircraft is a HUD flight-path-marker stand-in until the sourced Concorde
 * GLB is placed in public/models/ — set MODEL_URL to wire it in.
 */
import {
  AdditiveBlending, BackSide, Box3, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, DirectionalLight,
  Float32BufferAttribute, Group, Line, LineBasicMaterial, LineDashedMaterial, Mesh, MeshStandardMaterial,
  PerspectiveCamera, PMREMGenerator, Points, Scene, ShaderMaterial, SphereGeometry, Sprite,
  SpriteMaterial, SRGBColorSpace, Texture, Vector3, WebGLRenderer, ACESFilmicToneMapping,
  Matrix4, EdgesGeometry, LineSegments, Plane, ImageBitmapLoader,
} from 'three';
import { DESKTOP, MOBILE, isNarrow } from './path';
import { getState, subscribe } from './store';

const MODEL_URL: string | null = '/models/concorde.glb';
/** how hard the city lights burn through ACES tone mapping — tuned by eye at cruise */
const NIGHT_GAIN = 1.5;
/** pointer parallax, in world units at the camera: enough to feel, too little to notice */
const PAR_X = 1.1, PAR_Y = 0.5;

const INSTR = new Color('#7fd3ff');
const WARM = new Color('#f2a36b');
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** sine ease-in-out over 0..1 — gentler at both ends than smoothstep */
const ease = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** The aircraft: a Concorde-style delta, top-down, nose up — a cyan HUD rendering drawn once to a texture. */
function markerTexture(): CanvasTexture {
  const s = 160, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const cx = s / 2;
  // nose → fuselage flank → ogival leading edge → wingtip → straight trailing edge → tail, then mirrored
  g.beginPath();
  g.moveTo(cx, 8);
  g.lineTo(cx + 3, 28); g.lineTo(cx + 4.5, 58);
  g.quadraticCurveTo(cx + 18, 92, cx + 52, 128);
  g.lineTo(cx + 50, 134); g.lineTo(cx + 12, 133); g.lineTo(cx + 6, 146); g.lineTo(cx + 2.5, 152);
  g.lineTo(cx, 154);
  g.lineTo(cx - 2.5, 152); g.lineTo(cx - 6, 146); g.lineTo(cx - 12, 133); g.lineTo(cx - 50, 134); g.lineTo(cx - 52, 128);
  g.quadraticCurveTo(cx - 18, 92, cx - 4.5, 58);
  g.lineTo(cx - 3, 28);
  g.closePath();
  g.fillStyle = 'rgba(127,211,255,.3)';
  g.strokeStyle = '#7fd3ff';
  g.lineWidth = 3;
  g.lineJoin = 'round';
  g.shadowColor = 'rgba(127,211,255,.85)';
  g.shadowBlur = 12;
  g.fill();
  g.stroke();
  // engine nacelles under each wing, the fin as a spine along the tail
  g.shadowBlur = 0;
  g.fillStyle = 'rgba(232,237,245,.8)';
  g.fillRect(cx + 14, 108, 20, 24);
  g.fillRect(cx - 34, 108, 20, 24);
  g.fillRect(cx - 1, 96, 2, 50);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function ringTexture(): CanvasTexture {
  const s = 256, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(s / 2, s / 2, s * 0.3, s / 2, s / 2, s * 0.5);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.72, 'rgba(232,237,245,.85)');
  grad.addColorStop(0.8, 'rgba(127,211,255,.5)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  return new CanvasTexture(c);
}

/** the sun: a white-hot core in a wide, warm falloff */
function sunTexture(): CanvasTexture {
  const s = 256, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(255,252,245,1)');
  grad.addColorStop(0.1, 'rgba(255,246,228,1)');
  grad.addColorStop(0.14, 'rgba(255,214,160,.7)');
  grad.addColorStop(0.36, 'rgba(242,163,107,.18)');
  grad.addColorStop(1, 'rgba(242,163,107,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** one soft puff of contrail */
function puffTexture(): CanvasTexture {
  const s = 64, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(232,237,245,.9)');
  grad.addColorStop(0.5, 'rgba(232,237,245,.35)');
  grad.addColorStop(1, 'rgba(232,237,245,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  return new CanvasTexture(c);
}

/** Returns false when WebGL is unavailable so the caller can use the 2D fallback. */
/**
 * Resolves once the scene's shader programs are linked and the first frame can be
 * drawn. Linking is synchronous inside the GL driver — traced at 1,877 ms of
 * GetProgramiv across a cold load, which is what made the first scroll stutter — so
 * the 2D poster keeps flying until this settles rather than handing over to a canvas
 * that is about to block.
 */
let markReady: () => void = () => {};
export const sceneReady: Promise<void> = new Promise((r) => {
  markReady = r;
});

export function startScene(canvas: HTMLCanvasElement): boolean {
  if (!hasWebGL()) return false;
  const mobile = isNarrow();
  const reduced = getState().reduced;

  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: !mobile, powerPreference: 'high-performance' });
  // phones were capped at 1.5 and the Earth read as mush; the scene is one sphere and a few sprites
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;

  const scene = new Scene();
  const camera = new PerspectiveCamera(35, 1, 0.1, 4000);
  camera.position.set(0, 0, 30);
  // environment map is built only when the model loads — nothing else needs it

  const sun = new DirectionalLight(0xffffff, 2.2);
  /* Placed per frame from the sun sprite's own direction (see the frame loop): the sun
     rises out of the limb on the climb and sinks on the approach, so the Earth is lit by
     the thing the visitor can see lighting it, and the terminator sweeps the globe as they
     scroll. This is also what makes the night-side city lights appear at all — with a
     fixed light the camera only ever saw a fully lit crescent. */
  sun.position.set(-20, 30, 25);
  const rim = new DirectionalLight(INSTR, 1.2); // horizon rim light (for the model)
  rim.position.set(10, -6, -20);
  scene.add(sun, rim);

  /* The Earth textures are 4096x2048. TextureLoader decodes them on the main thread,
     and that decode lands in the middle of the visitor's first scroll — traced at close
     to a second of blocking. ImageBitmapLoader hands the decode to the browser's own
     thread; the GPU upload still happens on first use, but that is the cheap half. */
  const bitmaps = new ImageBitmapLoader();
  bitmaps.setOptions({ imageOrientation: 'flipY' });

  /* ── Earth + atmosphere ── */
  const earth = new Group();
  const atmoColor = INSTR.clone(); // the limb's glow warms while the sun sits low on it
  const earthMat = new MeshStandardMaterial({
    roughness: 0.95, metalness: 0, envMapIntensity: 0.15, color: 0x8a96a8,
    // the limb is a long, dark falloff — exactly where 8-bit output bands
    dithering: true,
  });
  bitmaps.load(mobile ? '/textures/earth-3k.webp' : '/textures/earth-4k.webp', (bmp) => {
    const t = new CanvasTexture(bmp);
    t.colorSpace = SRGBColorSpace;
    // the limb is always seen at a grazing angle; without anisotropy it blurs to mush
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    earthMat.map = t;
    earthMat.color.set(0xffffff);
    earthMat.needsUpdate = true;
    dirty = true;
  });
  /* Night side: NASA's Black Marble, added as emissive and masked to the dark half of the
     terminator. An emissiveMap alone would glow in daylight too, so the mask is computed
     per fragment from the world normal against the sun direction the scroll already moves. */
  const night = {
    uNight: { value: null as Texture | null },
    uSunW: { value: new Vector3(0, 0, 1) },
    uNightOn: { value: 0 }, // stays 0 until the texture lands, so there is nothing to pop
  };
  earthMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, night);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vNrmW; varying vec2 vNightUv;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vNrmW = normalize(mat3(modelMatrix) * normal);
        vNightUv = uv;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uNight; uniform vec3 uSunW; uniform float uNightOn;
        varying vec3 vNrmW; varying vec2 vNightUv;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uNightOn > 0.001) {
          // cities fade up through the terminator instead of switching on at it
          float ndl = dot(normalize(vNrmW), normalize(uSunW));
          totalEmissiveRadiance += texture2D(uNight, vNightUv).rgb * smoothstep(0.10, -0.18, ndl) * uNightOn;
        }`
      );
  };
  earthMat.customProgramCacheKey = () => 'earth-night';
  /* The mask tracks the same direction that shades the globe, so cities can never glow on
     ground the renderer is drawing in daylight. Updated in the frame loop with the light. */
  bitmaps.load(mobile ? '/textures/earth-night-3k.webp' : '/textures/earth-night-4k.webp', (bmp) => {
    const t = new CanvasTexture(bmp);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    night.uNight.value = t;
    night.uNightOn.value = NIGHT_GAIN;
    dirty = true;
  });

  const globe = new Mesh(new SphereGeometry(1, mobile ? 48 : 96, mobile ? 32 : 64), earthMat);
  globe.rotation.set(0.35, -1.75, 0); // Indian Ocean under the limb
  earth.add(globe);
  // fresnel atmosphere: the cyan rim that makes the limb read as a planet (lighter mesh on phones)
  const atmo = new Mesh(
    new SphereGeometry(1.035, mobile ? 48 : 96, mobile ? 32 : 64),
    new ShaderMaterial({
      uniforms: { uColor: { value: atmoColor }, uStrength: { value: 1 } },
      vertexShader: `varying vec3 vN; varying vec3 vV;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform vec3 uColor; uniform float uStrength; varying vec3 vN; varying vec3 vV;
        void main(){
          float f = pow(1. - abs(dot(vN, vV)), 2.6);
          vec3 c = uColor * f * uStrength;
          // a raw ShaderMaterial gets no dithering_fragment chunk, so dither by hand:
          // the fresnel ramp is the longest gradient on screen and bands without it
          float d = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          c += (d - 0.5) / 255.0;
          gl_FragColor = vec4(c, f * uStrength);
        }`,
      side: BackSide, transparent: true, blending: AdditiveBlending, depthWrite: false,
    })
  );
  earth.add(atmo);
  const EARTH_R = 100;
  earth.scale.setScalar(EARTH_R);
  scene.add(earth);

  /* ── the sun: far behind the Earth, so the globe occludes it until it clears the limb ── */
  const SUN_D = 3000;
  const sunTex = sunTexture();
  const sunDisc = new Sprite(new SpriteMaterial({ map: sunTex, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending }));
  const corona = new Sprite(new SpriteMaterial({ map: sunTex, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending }));
  sunDisc.scale.setScalar(340);
  corona.scale.setScalar(1200);
  scene.add(corona, sunDisc);
  const sunDir = new Vector3();
  const lightDir = new Vector3(); // the key light's direction — see the frame loop

  /* ── stars: a dome behind the Earth; each one twinkles on its own phase, the dome drifts with scroll ── */
  const STAR_N = mobile ? 500 : 1400;
  const pos: number[] = [], phase: number[] = [];
  for (let i = 0; i < STAR_N; i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1), r = 900;
    pos.push(r * Math.sin(ph) * Math.cos(th), Math.abs(r * Math.cos(ph)) * 0.8 + 40, -Math.abs(r * Math.sin(ph) * Math.sin(th)) - 200);
    phase.push(Math.random());
  }
  const starGeo = new BufferGeometry();
  starGeo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  starGeo.setAttribute('aPhase', new Float32BufferAttribute(phase, 1));
  const starMat = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uOpacity: { value: 0 }, uPR: { value: renderer.getPixelRatio() },
      uColor: { value: new Color('#e8edf5') },
    },
    vertexShader: `attribute float aPhase; uniform float uTime; uniform float uOpacity; uniform float uPR; varying float vA;
      void main(){
        vA = uOpacity * (0.55 + 0.45 * sin(uTime * (1.2 + aPhase * 1.6) + aPhase * 6.2832));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        gl_PointSize = (1.3 + 1.1 * step(0.85, aPhase)) * uPR;
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vA;
      void main(){ vec2 c = gl_PointCoord - 0.5; if (dot(c, c) > 0.25) discard; gl_FragColor = vec4(uColor, vA); }`,
    transparent: true, depthWrite: false,
  });
  const stars = new Points(starGeo, starMat);
  scene.add(stars);

  /* ── flight plan curve (screen-normalised control points) ── */
  let curve = new CatmullRomCurve3([new Vector3(), new Vector3(0, 1, 0)]);
  const planLine = new Line(new BufferGeometry(), new LineDashedMaterial({ color: INSTR, dashSize: 0.35, gapSize: 0.3, transparent: true, opacity: 0.35 }));
  const flownLine = new Line(new BufferGeometry(), new LineBasicMaterial({ color: INSTR, transparent: true, opacity: 0.55 }));
  if (!mobile) scene.add(planLine, flownLine);

  function layout(): void {
    const w = innerWidth, h = innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); // re-read: zoom and display moves change it
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const halfH = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
    const halfW = halfH * camera.aspect;
    const pts = (mobile ? MOBILE : DESKTOP).map(([x, y]) => new Vector3(x * halfW, y * halfH, 0));
    curve = new CatmullRomCurve3(pts, false, 'centripetal');
    const spaced = curve.getSpacedPoints(240);
    planLine.geometry.setFromPoints(spaced);
    planLine.computeLineDistances();
    flownLine.geometry.setFromPoints(spaced); // drawn up to the plane via setDrawRange
    dirty = true;
  }

  /* ── aircraft rig ── */
  const rig = new Group();
  const marker = new Sprite(new SpriteMaterial({ map: markerTexture(), transparent: true, depthWrite: false }));
  marker.scale.setScalar(mobile ? 1.6 : 2.1);
  rig.add(marker);
  const ring = new Sprite(new SpriteMaterial({ map: ringTexture(), transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending }));
  rig.add(ring);
  scene.add(rig);
  // HUD layer: route + aircraft draw over the globe, never clipped by it
  for (const o of [marker, ring, planLine, flownLine]) {
    (o.material as { depthTest: boolean }).depthTest = false;
    o.renderOrder = 10;
  }
  /* ── contrail: soft puffs sampled behind the aircraft, widening and fading with distance ── */
  const PUFFS = mobile ? 14 : 26;
  const puffTex = puffTexture();
  const puffs = Array.from({ length: PUFFS }, () => {
    const s = new Sprite(new SpriteMaterial({ map: puffTex, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: AdditiveBlending }));
    s.renderOrder = 9;
    scene.add(s);
    return s;
  });
  // Sourced Concorde (see CREDITS.md). Loaded on demand so GLTFLoader costs nothing until the file exists.
  let model: Group | null = null;
  /* The build-up: construction lines first, the painted surface resolving along the
     fuselage behind them. Runs once, when the model first appears, then every part of
     it is torn down — the edges are disposed, the clipping planes dropped and local
     clipping switched back off, so the steady state costs exactly what it did before. */
  let buildT = -1; // -1 idle, 0..1 running
  const solidClip = new Plane(new Vector3(1, 0, 0), 0);
  const wireClip = new Plane(new Vector3(-1, 0, 0), 0);
  let edges: LineSegments[] = [];
  let solidMats: MeshStandardMaterial[] = [];
  const BUILD_LEN = 3.2; // the model is scaled to ~2.6 units nose to tail, plus margin
  const buildDir = new Vector3();
  /* Deferred to idle. Parsing the GLB, decoding meshopt and building the edge geometry
     for 33 meshes all landed inside the first second of scrolling; none of it is needed
     until the aircraft is worth looking at, and the 2D marker flies until it arrives. */
  function loadModel(url: string): void {
    Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/libs/meshopt_decoder.module.js'),
      import('three/addons/environments/RoomEnvironment.js'),
    ])
      .then(([{ GLTFLoader }, { MeshoptDecoder }, { RoomEnvironment }]) => {
        // lights the satin white paint (stand-in for the declined Poly Haven HDRI)
        scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
        return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
      })
      .then((gltf) => {
        const m = gltf.scene;
        const box = new Box3().setFromObject(m);
        const size = box.getSize(new Vector3());
        m.scale.setScalar(2.6 / Math.max(size.x, size.y, size.z)); // wingtip-to-nose fits ~2.6 units
        box.setFromObject(m);
        m.position.sub(box.getCenter(new Vector3()));
        /* The rig yaws the holder about Z and rolls it about X, so the model has to sit
           nose along +X with its top facing the camera — the same plan view the marker
           sprite presented. Set as an explicit basis rather than Euler angles: the source
           is nose +Z / up +Y, and makeBasis states exactly where each local axis lands,
           with no rotation-order ambiguity to get wrong.
           This model's nose is along -Z (the fin sits at the +Z end), so -Z maps to +X:
             local +X (wing)  → world -Y
             local +Y (up)    → world +Z  (towards the camera)
             local +Z (tail)  → world -X  (so the nose leads along the route) */
        m.quaternion.setFromRotationMatrix(
          new Matrix4().makeBasis(new Vector3(0, -1, 0), new Vector3(0, 0, 1), new Vector3(-1, 0, 0))
        );
        const holder = new Group();
        holder.add(m);
        rig.add(holder);
        model = holder;
        marker.visible = false;

        // its materials would otherwise link on first draw, which is another stall
        void renderer.compileAsync(holder, camera, scene).catch(() => {});

        if (!reduced) {
          // EdgesGeometry, not wireframe: a wireframe of a 32k-triangle model is three
          // line segments per face, where the edge pass keeps only the real creases
          const edgeMat = new LineBasicMaterial({
            color: INSTR, transparent: true, opacity: 0.85, depthWrite: false, clippingPlanes: [wireClip],
          });
          m.traverse((o) => {
            const mesh = o as Mesh;
            if (!mesh.isMesh) return;
            const mat = mesh.material as MeshStandardMaterial;
            mat.clippingPlanes = [solidClip];
            solidMats.push(mat);
            const line = new LineSegments(new EdgesGeometry(mesh.geometry, 24), edgeMat);
            mesh.add(line); // a child, so it inherits the mesh's own transform exactly
            edges.push(line);
          });
          /* Start fully unresolved. Without this the planes keep their constructed values
             for one render — a plane through the origin — and the painted surface flashes
             on before the build has begun. */
          solidClip.set(new Vector3(1, 0, 0), -1e6); // nothing painted yet
          wireClip.set(new Vector3(-1, 0, 0), 1e6); // every construction line showing
          renderer.localClippingEnabled = true;
          buildT = 0;
        }

        dirty = true;
        kick();
      })
      .catch((e) => console.warn('Concorde model unavailable — keeping the flight-path marker', e));
  }
  if (MODEL_URL) {
    const url = MODEL_URL;
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void })
      .requestIdleCallback;
    if (idle) idle(() => loadModel(url), { timeout: 2500 });
    else setTimeout(() => loadModel(url), 1200);
  }

  /* ── state → scene ── */
  // declared before subscribe(): it fires immediately and kicks the loop
  let uTarget = getState().u, uNow = uTarget, bank = 0, ringT = -1, dirty = true, running = false, spin = 0;
  let compiled = false; // nothing renders until the programs are linked (see below)
  let parTX = 0, parTY = 0, parX = 0, parY = 0; // pointer parallax: target and eased position
  let last = performance.now();
  const tmpA = new Vector3(), tmpB = new Vector3();

  subscribe((s) => {
    uTarget = s.u;
    if (s.machBurst && ringT < 0 && !reduced) ringT = 0;
    kick();
  });

  function frame(dt: number): boolean {
    let busy = false;
    // Parallax first: the Earth and the sun are both placed against camera.position below,
    // so moving the camera afterwards would slide them with it and cancel the effect.
    const pk = reduced ? 1 : 1 - Math.exp(-dt * 4);
    parX += (parTX - parX) * pk;
    parY += (parTY - parY) * pk;
    camera.position.x = parX * PAR_X;
    camera.position.y = -parY * PAR_Y;
    if (Math.abs(parTX - parX) > 1e-3 || Math.abs(parTY - parY) > 1e-3) busy = true;

    const k = reduced ? 1 : 1 - Math.exp(-dt * 2.6); // inertia: heavy and sure
    const du = uTarget - uNow;
    uNow += du * k;
    if (Math.abs(du) > 1e-4) busy = true;

    const u = Math.min(1, Math.max(0, uNow));
    curve.getPointAt(u, tmpA);
    curve.getPointAt(Math.min(1, u + 0.02), tmpB); // look-ahead
    rig.position.copy(tmpA);
    const heading = Math.atan2(tmpB.y - tmpA.y, tmpB.x - tmpA.x);
    const prev = rig.userData.heading ?? heading;
    let turn = heading - prev;
    if (turn > Math.PI) turn -= Math.PI * 2;
    if (turn < -Math.PI) turn += Math.PI * 2;
    rig.userData.heading = heading;
    const bankTarget = Math.max(-0.5, Math.min(0.5, (turn / Math.max(dt, 1e-3)) * 0.35));
    bank += (bankTarget - bank) * (1 - Math.exp(-dt * 3));
    // the silhouette's nose follows the route; a sprite can't roll, so the wingspan foreshortens into the turn
    marker.material.rotation = heading - Math.PI / 2;
    const span = mobile ? 2.1 : 2.8;
    marker.scale.set(span * Math.cos(bank * 0.9), span, 1);
    if (model) model.rotation.set(bank, 0, heading); // nose along the route, rolled into the turn

    // the surface resolves from the nose back, the construction lines leading it
    if (buildT >= 0 && model) {
      buildT = Math.min(1, buildT + dt / 1.5);
      buildDir.set(Math.cos(heading), Math.sin(heading), 0); // nose direction, in world
      const front = (0.5 - buildT) * BUILD_LEN; // sweeps from ahead of the nose to behind the tail
      const along = buildDir.dot(rig.position);
      /* A plane shows what satisfies normal·p + constant >= 0. Writing d for the distance
         along the nose axis from the aircraft's centre, the painted surface should show
         where d >= front, which needs constant = -(front + along); the construction lines
         take the complement. Getting this the other way round starts the model fully
         painted and ends it invisible. */
      solidClip.normal.copy(buildDir);
      solidClip.constant = -(front + along);
      wireClip.normal.copy(buildDir).negate();
      wireClip.constant = front + along;
      busy = true;
      if (buildT >= 1) {
        buildT = -1;
        for (const l of edges) {
          l.removeFromParent();
          l.geometry.dispose();
        }
        (edges[0]?.material as LineBasicMaterial | undefined)?.dispose();
        edges = [];
        for (const mat of solidMats) mat.clippingPlanes = null;
        solidMats = [];
        renderer.localClippingEnabled = false;
      }
    }

    // flown leg behind the plane; only the next stretch of the plan ahead of it
    const idx = Math.round(u * 240);
    flownLine.geometry.setDrawRange(0, Math.max(2, idx + 1));
    planLine.geometry.setDrawRange(idx, Math.min(241 - idx, 70));
    (flownLine.material as LineBasicMaterial).opacity = 0.55 * (1 - 0.75 * smooth(0.88, 1, u)); // fades on final approach

    // altitude 0..1 — a long, even climb over most of the page and a late descent, so the horizon
    // curves away gradually as you scroll instead of all at once near the top
    const alt = ease((u - 0.04) / 0.66) * (1 - ease((u - 0.82) / 0.18));

    // contrail: only at altitude; the puffs sit on the curve just flown, growing and thinning behind the plane
    for (let k = 0; k < PUFFS; k++) {
      const s = puffs[k], uk = u - (k + 1) * 0.004;
      if (uk <= 0.02 || alt < 0.05) { s.material.opacity = 0; continue; }
      curve.getPointAt(uk, tmpB);
      s.position.copy(tmpB);
      s.scale.setScalar((mobile ? 0.5 : 0.7) + k * (mobile ? 0.08 : 0.1));
      s.material.opacity = 0.32 * (1 - k / PUFFS) * alt;
    }

    // Earth limb, placed by angular radius: ~72° near the runway reads as a flat horizon,
    // ~25° at cruise shows the curvature. Its top edge sits on the runway line, rising at altitude.
    const rho = ((72 - 47 * alt) * Math.PI) / 180; // linear in altitude, so the curvature never lurches
    const thetaTop = Math.atan((-0.86 + 0.22 * alt) * Math.tan((camera.fov * Math.PI) / 360));
    const dist = EARTH_R / Math.sin(rho), thetaC = thetaTop - rho;
    earth.position.set(0, dist * Math.sin(thetaC), camera.position.z - dist * Math.cos(thetaC));

    // sunrise: the sun climbs out from behind the limb through the climb and sinks back on the approach
    const rise = ease((u - 0.08) / 0.55) * (1 - ease((u - 0.84) / 0.14));
    const el = thetaTop + ((-5 + 15 * rise) * Math.PI) / 180;
    const az = ((mobile ? 4 : 8) * Math.PI) / 180; // right of the text column, left of the fixed readout
    sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(SUN_D).add(camera.position);
    sunDisc.position.copy(sunDir);
    corona.position.copy(sunDir);
    // the key light is the sun the visitor can see: parallel light, so only its direction
    // matters, and the night mask reads the same vector
    /* The light leads the sprite. The sprite's elevation is composed — it clears the limb
       and sits clear of the readout — and lighting the globe from that angle alone leaves
       the Earth in twilight for most of the flight, which throws away the Blue Marble
       detail. So the light climbs further than the disc does: the ground below is still
       night on the climb (cities lit, dawn on the limb) and is in full daylight by cruise.
       Nobody can see the discrepancy; a parallel light shows only its direction. */
    const lightEl = el + ((44 * Math.PI) / 180) * rise;
    lightDir.set(Math.sin(az) * Math.cos(lightEl), Math.sin(lightEl), -Math.cos(az) * Math.cos(lightEl));
    sun.position.copy(lightDir).multiplyScalar(SUN_D).add(camera.position);
    night.uSunW.value.copy(lightDir);
    const sunOn = smooth(0.03, 0.1, u);
    sunDisc.material.opacity = sunOn;
    corona.material.opacity = 0.5 * sunOn;
    atmoColor.copy(INSTR).lerp(WARM, 0.5 * sunOn * Math.max(0, 1 - Math.abs(rise - 0.2) / 0.3));
    // desktop, tab visible, Earth in view: the globe keeps turning (one turn ≈ 10 min) and the stars breathe
    const live = !mobile && !reduced && !document.hidden && u > 0.2 && u < 0.95;
    if (live) {
      spin += dt * 0.01;
      starMat.uniforms.uTime.value += dt;
      busy = true;
    }
    globe.rotation.y = -1.75 - u * 0.5 - spin;
    (atmo.material as ShaderMaterial).uniforms.uStrength.value = 0.35 + alt * 0.9;
    starMat.uniforms.uOpacity.value = smooth(0.25, 0.5, u) * (1 - smooth(0.86, 0.97, u));
    stars.rotation.set(0.04 * u, -0.12 * u, 0); // parallax: the dome slides slowly against the scroll

    if (ringT >= 0) {
      ringT += dt;
      const t = ringT / 1.2;
      ring.scale.setScalar(1 + t * 5);
      ring.material.opacity = Math.max(0, 0.9 * (1 - t));
      if (t >= 1) { ringT = -2; ring.material.opacity = 0; } else busy = true;
    }
    return busy || dirty;
  }

  function loop(now: number): void {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const busy = frame(dt);
    renderer.render(scene, camera);
    dirty = false;
    if (busy) requestAnimationFrame(loop);
    else running = false;
  }
  function kick(): void {
    if (running || !compiled) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(loop);
  }

  // pointer parallax is a desktop affection: phones have no pointer to follow, and it
  // would fight the scroll on touch
  if (!mobile && !reduced && matchMedia('(hover: hover)').matches) {
    addEventListener(
      'pointermove',
      (e) => {
        parTX = (e.clientX / innerWidth - 0.5) * 2;
        parTY = (e.clientY / innerHeight - 0.5) * 2;
        kick();
      },
      { passive: true }
    );
  }
  addEventListener('resize', () => { layout(); kick(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
  layout();
  /* compileAsync uses KHR_parallel_shader_compile where the driver has it, so the link
     happens off the main thread instead of blocking it mid-scroll. If it is missing or
     rejects, carry on regardless — a stutter is better than a blank canvas. */
  const begin = () => {
    compiled = true;
    canvas.classList.add('is-live');
    markReady();
    kick();
  };
  renderer.compileAsync(scene, camera).then(begin, begin);
  return true;
}
