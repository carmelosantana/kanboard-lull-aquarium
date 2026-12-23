export default {
  id: 'aquarium',
  async create(canvas, ctx) {
    const { THREE } = ctx;
    const rng = ctx.rng;
    const reduced = !!ctx.reducedMotion;
    const quality = ctx.quality || 'medium';
    const timeU = { value: 0 };
    const speedScale = reduced ? 0.10 : 1;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    renderer.setPixelRatio(ctx.pixelRatio || 1);
    renderer.setClearColor(0x07293d, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x07293d);
    scene.fog = new THREE.FogExp2(0x0a354d, 0.032);

    const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 120);
    camera.position.set(0, 2.5, 13);

    scene.add(new THREE.AmbientLight(0x8fc8e8, 0.75));
    const dir = new THREE.DirectionalLight(0xbfeaff, 1.6);
    dir.position.set(4, 12, 6);
    scene.add(dir);
    const fill = new THREE.DirectionalLight(0x2a7aaa, 0.5);
    fill.position.set(-6, 4, -4);
    scene.add(fill);

    const BOUNDS = { x: 11, yMin: -0.6, yMax: 8.5, z: 5.5 };
    const obstacles = [
      { x: -6.5, y: -1.4, z: -2.5, r: 2.0 },
      { x: 5.5, y: -1.6, z: -3.0, r: 2.4 },
      { x: 0.5, y: -1.7, z: 2.5, r: 1.5 },
    ];

    const disposables = [];
    const track = (o) => { disposables.push(o); return o; };

    // ---------- background gradient wall ----------
    {
      const geo = track(new THREE.PlaneGeometry(60, 30));
      const mat = track(new THREE.ShaderMaterial({
        fog: false, depthWrite: false,
        uniforms: { uTime: timeU },
        vertexShader: `varying vec2 vUv; varying vec3 vWp; void main(){ vUv=uv; vec4 wp=modelMatrix*vec4(position,1.0); vWp=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }`,
        fragmentShader: `varying vec2 vUv; varying vec3 vWp; uniform float uTime;
          void main(){
            vec3 top=vec3(0.10,0.38,0.52); vec3 mid=vec3(0.04,0.22,0.36); vec3 bot=vec3(0.015,0.09,0.16);
            vec3 c = vUv.y>0.45 ? mix(mid,top,smoothstep(0.45,1.0,vUv.y)) : mix(bot,mid,smoothstep(0.0,0.45,vUv.y));
            float glow = exp(-pow((vUv.x-0.5)*2.2,2.0)) * exp(-pow((vUv.y-0.85)*2.5,2.0));
            c += glow*vec3(0.12,0.18,0.16)*(0.85+0.15*sin(uTime*0.2));
            gl_FragColor=vec4(c,1.0);
          }`,
      }));
      const m = new THREE.Mesh(geo, mat);
      m.position.set(0, 4, -11);
      m.renderOrder = -2;
      scene.add(m);
    }

    // ---------- sand floor with caustics ----------
    {
      const geo = track(new THREE.PlaneGeometry(42, 26, 48, 28));
      geo.rotateX(-Math.PI / 2);
      // gentle dunes
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i);
        pos.setY(i, Math.sin(x * 0.35) * 0.18 + Math.cos(z * 0.5) * 0.14 + Math.sin(x * 0.12 + z * 0.2) * 0.22);
      }
      geo.computeVertexNormals();
      const mat = track(new THREE.ShaderMaterial({
        fog: true,
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 } }]),
        vertexShader: `#include <fog_pars_vertex>
          varying vec3 vWp; varying vec3 vN;
          void main(){ vN = normalize(normalMatrix*normal); vec4 wp=modelMatrix*vec4(position,1.0); vWp=wp.xyz; vec4 mvPosition=viewMatrix*wp; gl_Position=projectionMatrix*mvPosition;
          #include <fog_vertex>
          }`,
        fragmentShader: `#include <fog_pars_fragment>
          varying vec3 vWp; varying vec3 vN; uniform float uTime;
          float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
          float noise(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
          float caust(vec2 p, float t){
            vec2 q=p; float c=0.0; float amp=0.55;
            for(int i=0;i<3;i++){
              float fi=float(i);
              q += vec2(sin(q.y*1.4+t*0.7+fi*1.7), cos(q.x*1.3-t*0.6+fi)) * 0.35;
              c += amp * pow(abs(sin(q.x*1.2+t*0.5)*sin(q.y*1.1-t*0.4)), 3.0);
              amp*=0.55; q*=1.35;
            }
            return c;
          }
          void main(){
            float n = noise(vWp.xz*1.8)*0.5 + noise(vWp.xz*5.0)*0.3;
            vec3 sand = mix(vec3(0.62,0.53,0.35), vec3(0.82,0.71,0.48), n);
            sand *= 0.75 + 0.25*vN.y;
            float ca = caust(vWp.xz*0.55, uTime*0.6);
            vec3 col = sand*vec3(0.42,0.62,0.70) + ca*vec3(0.40,0.60,0.58)*1.05;
            // second finer caustic layer
            col += caust(vWp.xz*1.4+7.0, uTime*0.45+3.0)*vec3(0.10,0.18,0.18);
            gl_FragColor=vec4(col,1.0);
            #include <fog_fragment>
          }`,
      }));
      // share time uniform
      mat.uniforms.uTime = timeU;
      const m = new THREE.Mesh(geo, mat);
      m.position.y = -2.3;
      scene.add(m);
    }

    // ---------- rocks (obstacles) ----------
    {
      const geo = track(new THREE.DodecahedronGeometry(1, 0));
      const mat = track(new THREE.MeshLambertMaterial({ color: 0x767c6e, roughness: 0.95, flatShading: true }));
      const count = obstacles.length + 4;
      const im = new THREE.InstancedMesh(geo, mat, count);
      const d = new THREE.Object3D();
      const allObs = [...obstacles,
        { x: -9, y: -2.0, z: 3, r: 1.1 }, { x: 9, y: -2.0, z: 1, r: 1.3 },
        { x: -3, y: -2.1, z: -5, r: 0.9 }, { x: 8, y: -2.1, z: -5.5, r: 0.8 }];
      allObs.forEach((o, i) => {
        d.position.set(o.x, o.y, o.z);
        d.scale.set(o.r, o.r * 0.75, o.r * 0.9);
        d.rotation.set(rng() * 3, rng() * 3, rng() * 3);
        d.updateMatrix();
        im.setMatrixAt(i, d.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
      disposables.push(geo, mat);
    }

    // coral fans (small cones/spheres cluster) as one instanced mesh
    {
      const geo = track(new THREE.ConeGeometry(0.28, 1.1, 6));
      geo.translate(0, 0.55, 0);
      const mat = track(new THREE.MeshLambertMaterial({ color: 0xd96a4a, roughness: 0.7, flatShading: true }));
      const n = quality === 'low' ? 10 : 20;
      const im = new THREE.InstancedMesh(geo, mat, n);
      const d = new THREE.Object3D();
      for (let i = 0; i < n; i++) {
        const o = obstacles[i % obstacles.length];
        d.position.set(o.x + (rng() - 0.5) * 2.2, -1.9, o.z + (rng() - 0.5) * 2.0);
        d.scale.setScalar(0.6 + rng() * 1.1);
        d.rotation.set((rng() - 0.5) * 0.5, rng() * 6.28, (rng() - 0.5) * 0.5);
        d.updateMatrix(); im.setMatrixAt(i, d.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
    }

    // ---------- kelp / plants ----------
    let plantMatShader = null;
    {
      const geo = track(new THREE.PlaneGeometry(0.55, 3.4, 1, 8));
      geo.translate(0, 1.7, 0);
      {
        const pp = geo.attributes.position, pu = geo.attributes.uv;
        for (let vi = 0; vi < pp.count; vi++) {
          const vv = pu.getY(vi);
          pp.setX(vi, pp.getX(vi) * (1.0 - vv * 0.62) + Math.sin(vv * 2.2) * 0.06);
        }
        geo.computeVertexNormals();
      }
      const n = quality === 'low' ? 18 : quality === 'high' ? 42 : 30;
      const phases = new Float32Array(n);
      for (let i = 0; i < n; i++) phases[i] = rng() * Math.PI * 2;
      geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
      const mat = track(new THREE.MeshLambertMaterial({ color: 0x2fa653, roughness: 0.8, side: THREE.DoubleSide }));
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = timeU;
        sh.vertexShader = 'attribute float aPhase;\nuniform float uTime;\nvarying float vShade;\n' + sh.vertexShader.replace('#include <begin_vertex>',
          `#include <begin_vertex>
           float swayW = pow(uv.y, 1.6);
           transformed.x += sin(uTime*0.9 + aPhase + position.y*0.55) * 0.38 * swayW * ${reduced ? '0.4' : '1.0'};
           transformed.z += cos(uTime*0.7 + aPhase*1.3 + position.y*0.4) * 0.22 * swayW;
           vShade = uv.y;`);
        sh.fragmentShader = 'varying float vShade;\n' + sh.fragmentShader.replace('#include <color_fragment>',
          `#include <color_fragment>
           diffuseColor.rgb = mix(diffuseColor.rgb*0.55, diffuseColor.rgb*1.25 + vec3(0.04,0.10,0.02), vShade);`);
        plantMatShader = sh;
      };
      const im = new THREE.InstancedMesh(geo, mat, n);
      const d = new THREE.Object3D();
      for (let i = 0; i < n; i++) {
        // cluster near rocks and edges
        const edge = rng();
        let x, z;
        if (edge < 0.5) { x = -10 + rng() * 20; z = -5 + rng() * 3; }
        else { x = (rng() < 0.5 ? -1 : 1) * (8 + rng() * 3); z = -4 + rng() * 8; }
        d.position.set(x, -2.25, z);
        d.rotation.y = rng() * Math.PI;
        d.scale.set(0.7 + rng() * 0.8, 0.7 + rng() * 1.1, 1);
        d.updateMatrix(); im.setMatrixAt(i, d.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      scene.add(im);
    }

    // ---------- god rays ----------
    {
      const rayCount = quality === 'low' ? 3 : 5;
      const geo = track(new THREE.PlaneGeometry(2.2, 22));
      const mat = track(new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
        uniforms: { uTime: timeU },
        vertexShader: `varying vec2 vUv; varying float vInst;
          void main(){ vUv=uv;
            #ifdef USE_INSTANCING
              vInst = float(gl_InstanceID);
              vec4 wp = modelMatrix * instanceMatrix * vec4(position,1.0);
            #else
              vInst=0.0; vec4 wp=modelMatrix*vec4(position,1.0);
            #endif
            gl_Position=projectionMatrix*viewMatrix*wp; }`,
        fragmentShader: `varying vec2 vUv; varying float vInst; uniform float uTime;
          void main(){
            float edge = sin(vUv.x*3.14159);
            float vert = pow(vUv.y, 1.6);
            float flick = 0.75 + 0.25*sin(uTime*0.35 + vInst*2.1);
            float a = edge*edge * vert * 0.14 * flick;
            gl_FragColor=vec4(vec3(0.55,0.80,0.90), a);
          }`,
      }));
      const im = new THREE.InstancedMesh(geo, mat, rayCount);
      const d = new THREE.Object3D();
      for (let i = 0; i < rayCount; i++) {
        d.position.set(-7 + i * 3.2 + (rng() - 0.5), 5, -4 + rng() * 2);
        d.rotation.set(0.12, 0, 0.28);
        d.scale.set(0.8 + rng() * 0.9, 1, 1);
        d.updateMatrix(); im.setMatrixAt(i, d.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      im.renderOrder = 5;
      scene.add(im);
    }

    // ---------- plankton particles ----------
    if (quality !== 'low') {
      const n = quality === 'high' ? 220 : 130;
      const positions = new Float32Array(n * 3);
      const seeds = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        positions[i * 3] = (rng() - 0.5) * 24;
        positions[i * 3 + 1] = -1 + rng() * 10;
        positions[i * 3 + 2] = (rng() - 0.5) * 12;
        seeds[i] = rng() * 100;
      }
      const geo = track(new THREE.BufferGeometry());
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
      const mat = track(new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uTime: timeU },
        vertexShader: `attribute float aSeed; uniform float uTime; varying float vA;
          void main(){ vec3 p=position; p.x+=sin(uTime*0.15+aSeed)*0.6; p.y+=sin(uTime*0.1+aSeed*1.7)*0.4;
            vA=0.35+0.65*fract(aSeed*0.37);
            vec4 mv=modelViewMatrix*vec4(p,1.0); gl_PointSize = 90.0/max(1.0,-mv.z*18.0); gl_PointSize=clamp(gl_PointSize,1.0,3.5); gl_Position=projectionMatrix*mv; }`,
        fragmentShader: `varying float vA; void main(){ vec2 c=gl_PointCoord-0.5; float d=length(c); float a=smoothstep(0.5,0.1,d)*0.35*vA; gl_FragColor=vec4(vec3(0.7,0.9,1.0),a); }`,
      }));
      const pts = new THREE.Points(geo, mat);
      pts.renderOrder = 4;
      scene.add(pts);
    }

    // ---------- fish geometry builder ----------
    function buildFishGeometry(len, hgt, wid, tailH) {
      const NX = 13, NR = 10;
      const positions = [], uvs = [], indices = [];
      for (let i = 0; i < NX; i++) {
        const t = i / (NX - 1); // 0 tail, 1 head
        const x = (t - 0.5) * len;
        let f;
        if (t < 0.45) f = 0.22 + 0.78 * Math.pow(t / 0.45, 0.65);
        else f = 1 - 0.68 * Math.pow((t - 0.45) / 0.55, 1.4);
        f = Math.max(0.12, f);
        for (let j = 0; j <= NR; j++) {
          const th = (j / NR) * Math.PI * 2;
          const y = Math.cos(th) * hgt * 0.5 * f;
          const z = Math.sin(th) * wid * 0.5 * f;
          positions.push(x, y, z);
          uvs.push(t, j / NR);
        }
      }
      for (let i = 0; i < NX - 1; i++) for (let j = 0; j < NR; j++) {
        const a = i * (NR + 1) + j, b = a + NR + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
      // tail fin (flat, XY plane)
      const base = positions.length / 3;
      const tx = -len * 0.5;
      positions.push(tx, 0, 0, -len * 0.82, tailH, 0, -len * 0.74, 0, 0, -len * 0.82, -tailH, 0);
      uvs.push(0, 0.5, 0, 1, 0, 0.5, 0, 0);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      // dorsal fin
      const b2 = positions.length / 3;
      positions.push(len * 0.05, hgt * 0.42, 0, -len * 0.18, hgt * 0.40, 0, len * 0.02, hgt * 0.72, 0);
      uvs.push(0.55, 0.5, 0.32, 0.5, 0.52, 0.5);
      indices.push(b2, b2 + 1, b2 + 2);
      // pectoral fins (small, sides)
      const b3 = positions.length / 3;
      positions.push(len * 0.18, -hgt * 0.15, wid * 0.4, len * 0.02, -hgt * 0.38, wid * 0.85, len * 0.22, -hgt * 0.30, wid * 0.55);
      positions.push(len * 0.18, -hgt * 0.15, -wid * 0.4, len * 0.22, -hgt * 0.30, -wid * 0.55, len * 0.02, -hgt * 0.38, -wid * 0.85);
      uvs.push(0.68, 0.3, 0.52, 0.3, 0.72, 0.3, 0.68, 0.7, 0.72, 0.7, 0.52, 0.7);
      indices.push(b3, b3 + 1, b3 + 2, b3 + 3, b3 + 4, b3 + 5);

      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(indices);
      g.computeVertexNormals();
      return g;
    }

    const speciesDefs = [
      { len: 1.05, h: 0.38, w: 0.20, tail: 0.30, pattern: 0, colA: [1.0, 0.40, 0.04], colB: [1.0, 0.97, 0.92], colC: [0.15, 0.08, 0.05], speed: 1.15, scale: 1.0 },
      { len: 0.95, h: 0.62, w: 0.11, tail: 0.34, pattern: 1, colA: [0.82, 0.85, 0.88], colB: [0.10, 0.12, 0.22], colC: [0.95, 0.75, 0.25], speed: 0.85, scale: 1.0 },
      { len: 1.10, h: 0.46, w: 0.16, tail: 0.28, pattern: 2, colA: [0.12, 0.32, 0.85], colB: [0.98, 0.82, 0.15], colC: [0.05, 0.08, 0.25], speed: 1.35, scale: 1.05 },
      { len: 0.58, h: 0.24, w: 0.10, tail: 0.16, pattern: 3, colA: [0.75, 0.80, 0.85], colB: [0.10, 0.65, 0.95], colC: [0.95, 0.25, 0.20], speed: 1.6, scale: 1.2 },
    ];

    const totalFish = quality === 'low' ? 36 : quality === 'high' ? 96 : 64;
    const fractions = [0.34, 0.22, 0.22, 0.22];
    const species = [];

    speciesDefs.forEach((def, si) => {
      const count = Math.max(4, Math.round(totalFish * fractions[si]));
      const geo = track(buildFishGeometry(def.len, def.h, def.w, def.tail));
      const phases = new Float32Array(count);
      for (let i = 0; i < count; i++) phases[i] = rng() * Math.PI * 2;
      geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
      const mat = track(new THREE.MeshLambertMaterial({ roughness: 0.55, metalness: 0.08 }));
      if (def.pattern === 3) mat.emissive.setRGB(0.03, 0.22, 0.32);
      else mat.emissive.setRGB(def.colA[0] * 0.16, def.colA[1] * 0.16, def.colA[2] * 0.16);
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = timeU;
        sh.uniforms.uPattern = { value: def.pattern };
        sh.uniforms.uColA = { value: new THREE.Vector3(...def.colA) };
        sh.uniforms.uColB = { value: new THREE.Vector3(...def.colB) };
        sh.uniforms.uColC = { value: new THREE.Vector3(...def.colC) };
        sh.vertexShader = 'attribute float aPhase;\nuniform float uTime;\nvarying vec2 vFUv;\nvarying vec3 vLocal;\n' + sh.vertexShader.replace('#include <begin_vertex>',
          `#include <begin_vertex>
           vFUv = uv; vLocal = position;
           float tailW = pow(clamp(1.0 - uv.x, 0.0, 1.0), 1.7);
           float swimFreq = ${ (5.5 * def.speed).toFixed(2) };
           transformed.z += sin(uTime * swimFreq * ${reduced ? '0.35' : '1.0'} + aPhase + position.x * 2.6) * 0.14 * tailW;
           transformed.y += sin(uTime * swimFreq * 0.5 + aPhase) * 0.012;`);
        sh.fragmentShader = 'uniform float uPattern;\nuniform vec3 uColA;\nuniform vec3 uColB;\nuniform vec3 uColC;\nvarying vec2 vFUv;\nvarying vec3 vLocal;\n' + sh.fragmentShader.replace('#include <color_fragment>',
          `#include <color_fragment>
           {
             vec3 base = uColA; vec3 mark = uColB;
             float u = vFUv.x;
             if (uPattern < 0.5) {
               // clown: white bands
               float band = 0.0;
               band += smoothstep(0.055,0.035,abs(u-0.80));
               band += smoothstep(0.045,0.025,abs(u-0.58));
               band += smoothstep(0.035,0.018,abs(u-0.28));
               band = clamp(band,0.0,1.0);
               // black edge around bands approximated by slightly wider dark band
               float edge = clamp(smoothstep(0.075,0.055,abs(u-0.80))+smoothstep(0.065,0.045,abs(u-0.58)),0.0,1.0);
               base = mix(base, uColC, edge*0.7);
               base = mix(base, mark, band);
               if (u < 0.16) base = mix(base, vec3(0.95,0.55,0.15), 0.4);
             } else if (uPattern < 1.5) {
               // angel: dark vertical bars on silver + yellow face tint
               float bar = 0.0;
               bar += smoothstep(0.06,0.03,abs(u-0.72));
               bar += smoothstep(0.05,0.025,abs(u-0.50));
               bar += smoothstep(0.045,0.02,abs(u-0.30));
               base = mix(base, mark, clamp(bar,0.0,1.0)*0.9);
               if (u>0.88) base = mix(base, uColC, 0.55);
               float eyeBar = smoothstep(0.03,0.012,abs(u-0.86));
               base = mix(base, vec3(0.05), eyeBar*0.8);
             } else if (uPattern < 2.5) {
               // tang: royal blue, yellow tail, dark palette patch
               if (u < 0.20) base = uColB;
               float patchF = smoothstep(0.22,0.10,abs(u-0.52)) * step(0.0, vLocal.y);
               base = mix(base, uColC, patchF*0.55);
               base = mix(base, vec3(0.55,0.75,1.0), smoothstep(0.15,0.0,abs(vLocal.y+0.02))*0.25);
             } else {
               // tetra: silver, neon blue horizontal stripe, red lower rear
               float side = min(abs(vFUv.y-0.25), abs(vFUv.y-0.75));
               float stripe = smoothstep(0.07,0.03,side) * step(0.15,u);
               base = mix(base, uColB, stripe*0.95);
               if (u<0.38 && vLocal.y<0.0) base = mix(base, uColC, 0.65*(0.38-u));
               if (u<0.14) base = mix(base, vec3(1.0,0.45,0.35), 0.5);
             }
             // belly shading
             base *= 0.82 + 0.36 * clamp(vLocal.y*2.2+0.5, 0.0, 1.0);
             // eye dot
             float eyeSide = min(abs(vFUv.y-0.25), abs(vFUv.y-0.75));
             float eye = step(abs(u-0.88),0.035) * step(eyeSide,0.045) * step(0.02, vLocal.y);
             base = mix(base, vec3(0.02,0.02,0.03), eye);
             diffuseColor.rgb = base;
           }`);
      };
      const im = new THREE.InstancedMesh(geo, mat, count);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(im);

      // boids state
      const cx = (rng() - 0.5) * 10, cy = 2 + rng() * 4, cz = (rng() - 0.5) * 5;
      const fish = [];
      for (let i = 0; i < count; i++) {
        fish.push({
          x: cx + (rng() - 0.5) * 3, y: cy + (rng() - 0.5) * 1.6, z: cz + (rng() - 0.5) * 2,
          vx: (rng() - 0.5) * 0.6 + (si % 2 === 0 ? 0.7 : -0.7), vy: (rng() - 0.5) * 0.2, vz: (rng() - 0.5) * 0.4,
          phase: phases[i],
        });
      }
      species.push({ def, mesh: im, fish, count });
    });

    // ---------- bubbles ----------
    let bubbleMesh, bubbleData = [];
    {
      const n = quality === 'low' ? 28 : quality === 'high' ? 85 : 55;
      const geo = track(new THREE.SphereGeometry(0.09, 8, 6));
      const mat = track(new THREE.MeshLambertMaterial({ color: 0xcfefff, transparent: true, opacity: 0.32, roughness: 0.1, metalness: 0.2 }));
      bubbleMesh = new THREE.InstancedMesh(geo, mat, n);
      bubbleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < n; i++) {
        bubbleData.push({
          x: (rng() - 0.5) * 20, y: -2 + rng() * 11, z: (rng() - 0.5) * 9,
          s: 0.5 + rng() * 1.3, speed: 0.7 + rng() * 0.9, wob: rng() * Math.PI * 2,
        });
      }
      scene.add(bubbleMesh);
    }

    // dummy for matrix composition
    const dummy = new THREE.Object3D();
    const fwd = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), m4 = new THREE.Matrix4();
    const bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

    let lastNow = null;
    let elapsed = 0;

    function updateFish(dt, t) {
      if (dt <= 0) dt = 0.016;
      const dtC = Math.min(dt, 0.05);
      for (const sp of species) {
        const { fish, def } = sp;
        const maxSpeed = def.speed * 1.35 * speedScale;
        const minSpeed = def.speed * 0.55 * speedScale;
        // school centre
        let cx = 0, cy = 0, cz = 0;
        for (const f of fish) { cx += f.x; cy += f.y; cz += f.z; }
        cx /= fish.length; cy /= fish.length; cz /= fish.length;
        for (let i = 0; i < fish.length; i++) {
          const f = fish[i];
          let ax = 0, ay = 0, az = 0;
          let nCount = 0, avx = 0, avy = 0, avz = 0, apx = 0, apy = 0, apz = 0;
          for (let j = 0; j < fish.length; j++) {
            if (j === i) continue;
            const o = fish[j];
            const dx = f.x - o.x, dy = f.y - o.y, dz = f.z - o.z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < 9 && d2 > 0.0001) {
              nCount++; avx += o.vx; avy += o.vy; avz += o.vz; apx += o.x; apy += o.y; apz += o.z;
              if (d2 < 1.1) { const inv = 1 / Math.max(d2, 0.08); ax += dx * inv * 0.55; ay += dy * inv * 0.55; az += dz * inv * 0.55; }
            }
          }
          if (nCount > 0) {
            // alignment
            ax += ((avx / nCount) - f.vx) * 0.55;
            ay += ((avy / nCount) - f.vy) * 0.55;
            az += ((avz / nCount) - f.vz) * 0.55;
            // cohesion local
            ax += ((apx / nCount) - f.x) * 0.12;
            ay += ((apy / nCount) - f.y) * 0.12;
            az += ((apz / nCount) - f.z) * 0.12;
          }
          // school centre gentle pull + wander (deterministic sin)
          ax += (cx - f.x) * 0.03 + Math.sin(t * 0.31 + f.phase) * 0.06;
          ay += (cy - f.y) * 0.03 + Math.sin(t * 0.23 + f.phase * 1.7) * 0.03;
          az += (cz - f.z) * 0.03 + Math.cos(t * 0.27 + f.phase) * 0.06;
          // wandering target drifts slowly
          const wx = Math.sin(t * 0.07 * speedScale + sp.def.pattern * 2.1) * 6;
          const wy = 3.2 + Math.sin(t * 0.09 * speedScale + sp.def.pattern) * 1.6;
          const wz = Math.cos(t * 0.06 * speedScale + sp.def.pattern * 1.3) * 1.7;
          ax += (wx - f.x) * 0.025; ay += (wy - f.y) * 0.04; az += (wz - f.z) * 0.025 - f.vz * 0.18;
          // wall avoidance (soft steering, margin 2)
          const M = 2.2;
          if (f.x > BOUNDS.x - M) ax -= (f.x - (BOUNDS.x - M)) * 1.4;
          if (f.x < -BOUNDS.x + M) ax += ((-BOUNDS.x + M) - f.x) * 1.4;
          if (f.y > BOUNDS.yMax - M) ay -= (f.y - (BOUNDS.yMax - M)) * 1.2;
          if (f.y < BOUNDS.yMin + M) ay += ((BOUNDS.yMin + M) - f.y) * 1.2;
          if (f.z > BOUNDS.z - M) az -= (f.z - (BOUNDS.z - M)) * 1.4;
          if (f.z < -BOUNDS.z + M) az += ((-BOUNDS.z + M) - f.z) * 1.4;
          // obstacle avoidance
          for (const o of obstacles) {
            const dx = f.x - o.x, dy = f.y - (o.y + 0.6), dz = f.z - o.z;
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const safe = o.r + 1.3;
            if (d < safe && d > 0.001) { const s = (safe - d) / safe * 3.2; ax += (dx / d) * s; ay += (dy / d) * s + 0.35 * s; az += (dz / d) * s; }
          }
          f.vx += ax * dtC; f.vy += ay * dtC; f.vz += az * dtC;
          // clamp vertical
          f.vy = Math.max(-0.55, Math.min(0.55, f.vy));
          const sp2 = Math.sqrt(f.vx * f.vx + f.vy * f.vy + f.vz * f.vz) || 0.001;
          const clamped = Math.max(minSpeed, Math.min(maxSpeed, sp2));
          const k = clamped / sp2;
          f.vx *= k; f.vy *= k; f.vz *= k;
          f.x += f.vx * dtC; f.y += f.vy * dtC; f.z += f.vz * dtC;
          // hard clamp inside bounds
          f.x = Math.max(-BOUNDS.x, Math.min(BOUNDS.x, f.x));
          f.y = Math.max(BOUNDS.yMin, Math.min(BOUNDS.yMax, f.y));
          f.z = Math.max(-BOUNDS.z, Math.min(BOUNDS.z, f.z));
        }
        // write matrices
        for (let i = 0; i < fish.length; i++) {
          const f = fish[i];
          dummy.position.set(f.x, f.y, f.z);
          fwd.set(f.vx, f.vy, f.vz).normalize();
          bx.copy(fwd);
          bz.crossVectors(bx, UP);
          if (bz.lengthSq() < 0.001) bz.set(0, 0, 1); else bz.normalize();
          by.crossVectors(bz, bx).normalize();
          m4.makeBasis(bx, by, bz);
          tmpQ.setFromRotationMatrix(m4);
          dummy.quaternion.copy(tmpQ);
          const sc = sp.def.scale * (0.9 + 0.18 * Math.sin(f.phase));
          dummy.scale.set(sc, sc, sc);
          dummy.updateMatrix();
          sp.mesh.setMatrixAt(i, dummy.matrix);
        }
        sp.mesh.instanceMatrix.needsUpdate = true;
      }
    }

    function updateBubbles(dt, t) {
      for (let i = 0; i < bubbleData.length; i++) {
        const b = bubbleData[i];
        b.y += b.speed * speedScale * dt * 1.1;
        if (b.y > 9.5) b.y = -2.1;
        const x = b.x + Math.sin(t * 1.1 + b.wob) * 0.18 * (reduced ? 0.3 : 1);
        dummy.position.set(x, b.y, b.z);
        dummy.quaternion.identity();
        dummy.scale.setScalar(b.s * (0.8 + 0.25 * Math.sin(t * 2 + b.wob)));
        dummy.updateMatrix();
        bubbleMesh.setMatrixAt(i, dummy.matrix);
      }
      bubbleMesh.instanceMatrix.needsUpdate = true;
    }

    function applyTime(tSec, dt) {
      timeU.value = reduced ? tSec * 0.15 : tSec;
      updateFish(dt, tSec);
      updateBubbles(dt, tSec);
      const camT = tSec * (reduced ? 0.35 : 1);
      camera.position.x = Math.sin(camT * 0.075) * (reduced ? 0.7 : 1.7);
      camera.position.y = 2.6 + Math.sin(camT * 0.055) * (reduced ? 0.25 : 0.65);
      camera.position.z = 13 + Math.cos(camT * 0.045) * 0.7;
      camera.lookAt(Math.sin(camT * 0.05) * 0.8, 2.6, -1.5);
      renderer.render(scene, camera);
    }

    // initial placement
    applyTime(0, 0.016);

    if (renderer.compileAsync) { try { await renderer.compileAsync(scene, camera); } catch (e) { /* ignore */ } }
    // re-render after compile so first stepped frame is correct
    lastNow = null;

    let handle = 0;
    let running = false;
    const frame = (now) => {
      if (!running) return;
      handle = ctx.clock.requestFrame(frame);
      const dt = lastNow === null ? 1 / 60 : (now - lastNow) / 1000;
      lastNow = now;
      elapsed += Math.min(dt, 0.1) * 1; // dt already real seconds
      // elapsed derived from now for determinism: use now directly
      const tSec = now / 1000;
      // use stepped dt (clamped) but time from now ensures same seed+time = same shader time
      applyTime(tSec, dt);
    };

    return {
      start() { if (!running) { running = true; lastNow = null; handle = ctx.clock.requestFrame(frame); } },
      stop() { running = false; if (handle) ctx.clock.cancelFrame(handle); handle = 0; },
      resize(w, h) {
        renderer.setPixelRatio(ctx.pixelRatio || 1);
        renderer.setSize(w, h, false);
        camera.aspect = w / h; camera.updateProjectionMatrix();
      },
      dispose() {
        running = false; if (handle) ctx.clock.cancelFrame(handle); handle = 0;
        scene.traverse((obj) => {
          if (obj.isInstancedMesh && obj.dispose) obj.dispose();
          if (obj.geometry) obj.geometry.dispose();
          if (obj.material) { (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach(m => { for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); } m.dispose(); }); }
        });
        // ensure tracked items disposed (traverse covers meshes; points too)
        for (const d of disposables) { try { if (d && d.dispose && !d._disposed) d.dispose(); } catch (e) {} }
        renderer.dispose();
      },
      renderAt(seconds) { applyTime(seconds, 1 / 60); },
      stats() { return { quality, fish: species.reduce((a, s) => a + s.count, 0), species: species.length, bubbles: bubbleData.length, reduced }; },
    };
  },
};
