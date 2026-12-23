// Sun garden
export default {
    id: 'aquarium',
    async create(canvas, ctx) {
        const { THREE: T, clock, rng } = ctx;
        const tier = { low: 0, medium: 1, high: 2 }[ctx.quality];
        const renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: false });
        renderer.setPixelRatio(ctx.pixelRatio);
        const scene = new T.Scene();
        const camera = new T.PerspectiveCamera(40, 1, .1, 85);
        const time = { value: 0 };
        const world = { T, scene, camera, time, rng, tier };
        const atlas = waterTexture(T, rng);
        const uniforms = { span: {value:1}, atlas: {value:atlas}, time, sun: {value: -.25 + .17*rng()} };
        world.uniforms = uniforms;
        const systems = [{dispose: () => atlas.dispose()}];
        world.rocks = [];
        function render() {
            const t = time.value;
            camera.position.set(.55 * Math.sin(.113*t), 6 + .13*Math.sin(.16*t), 15 + .27*Math.sin(.08*t));
            camera.lookAt(.18*Math.sin(.13*t), 4 + .1*Math.sin(.14*t), 0);
            for (const system of systems) system.update?.(t);
            renderer.render(scene, camera);
        }
        let handle = null, previous;
        function frame(now) {
            time.value += Math.min(100, Math.max(0, now-previous)) * (ctx.reducedMotion ? .000019 : .001);
            previous = now;
            render();
            handle = clock.requestFrame(frame);
        }
        function stop() {
            if (handle !== null) clock.cancelFrame(handle);
            handle = null;
        }
        function dispose() {
            stop();
            scene.traverse(obj => {
                if (obj.isInstancedMesh) obj.dispose();
                obj.geometry?.dispose();
                obj.material?.dispose();
            });
            for (const system of systems) system.dispose?.();
            scene.clear();
            systems.length = 0;
            renderer.dispose();
        }
        try {
            lagoon(world);
            systems.push(reef(world));
            systems.push(shoals(world));
            plankton(world);
            await renderer.compileAsync(scene, camera);
        } catch (error) {
            dispose();
            throw error;
        }
        return {
            start() {
                if (handle !== null) return;
                previous = clock.now();
                handle = clock.requestFrame(frame);
            },
            stop, dispose,
            resize(w, h) {
                renderer.setSize(w, h, false);
                camera.aspect = w / h;
                camera.fov = 40 + 7 * Math.max(0, 1 - camera.aspect / 1.5);
                camera.updateProjectionMatrix();
                for (const system of systems) system.resize?.(camera.aspect);
            },
        };
    },
};

// A periodic atlas. The first channel holds a caustic web, the others
// contain two bands of interpolated noise and grains for the sandy bottom.
function waterTexture(T, rng) {
    const n = 256;
    const data = new Uint8Array(n*n*4);
    const pts = Float32Array.from({length:128}, () => .12 + .76*rng());
    function field(size) {
        const values = Float32Array.from({length:size*size}, rng);
        const f = (x,y) => values[(x%size)+(y%size)*size];
        return (u,v) => {
            const x = Math.floor(u*size), y = Math.floor(v*size);
            let a = u*size-x, b = v*size-y;
            a *= a*(3-2*a);
            b *= b*(3-2*b);
            return ((1-a)*f(x,y) + a*f(x+1,y))*(1-b) + ((1-a)*f(x,y+1) + a*f(x+1,y+1))*b;
        };
    }
    const soft = field(8), fine = field(32);
    for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
        const u = x/n, v = y/n, idx = (x+y*n)*4;
        const px = u*8, py = v*8;
        let first=10, second=10;
        for (let j=Math.floor(py)-1; j<=Math.floor(py)+1; j++) {
            for (let i=Math.floor(px)-1; i<=Math.floor(px)+1; i++) {
                const k = 2*((i&7)+8*(j&7));
                const d = (px-i-pts[k])**2 + (py-j-pts[k+1])**2;
                if (d<first) { second=first; first=d; }
                else if (d<second) second=d;
            }
        }
        const diff = Math.sqrt(second)-Math.sqrt(first);
        data[idx] = 255 / (1+190*diff*diff);
        data[idx+1] = soft(u,v)*255;
        data[idx+2] = fine(u,v)*255;
        data[idx+3] = rng()*255;
    }
    const tex = new T.DataTexture(data,n,n);
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.magFilter = T.LinearFilter;
    tex.minFilter = T.LinearMipMapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
}

function mesh(world, geometry, vertexShader, fragmentShader, options = {}, count) {
    const {T, uniforms, scene} = world;
    const mat = new T.ShaderMaterial({
        uniforms, vertexShader: 'uniform float time;\n' + vertexShader,
        fragmentShader: waterGLSL + fragmentShader,
        side:T.DoubleSide, ...options,
    });
    const obj = count ? new T.InstancedMesh(geometry,mat,count) : new T.Mesh(geometry,mat);
    obj.frustumCulled = false;
    scene.add(obj);
    return obj;
}

const waterGLSL = `
uniform float time, sun, span;
uniform sampler2D atlas;
uniform sampler2D occlusion;
float sq(float x){ return x*x; }
float web(vec3 p){
    vec2 q = p.xz*.135 + p.y * vec2(.057,.066);
    vec2 w = texture2D(atlas, q*.57 + time*vec2(-.016,.011)).gb;
    q += .065*w + .024*sin(q.yx*22.0 + time*.75);
    float a = texture2D(atlas,q + time*vec2(.015,.007)).r;
    float b = texture2D(atlas,q.yx*.81 + time*vec2(-.012,.011)).r;
    return (.56*a + .44*b)*(w.x+.3);
}
vec3 water(vec2 d) {
    float glow = exp(-2.9*sq(d.x-sun));
    float high = smoothstep(-.51,.42,d.y);
    vec3 deep = mix(vec3(.014,.058,.161),vec3(.018,.17,.32),glow);
    vec3 lit = mix(vec3(.016,.29,.54),vec3(.062,.71,.81),glow);
    return mix(deep,lit,high) + vec3(.52,.3,.19)*exp(-6.*sq(d.x-sun)-13.*sq(d.y-.39));
}
// A sheet of slanting light, split into soft, drifting shafts by the surface.
float shafts(vec2 d) {
    float x = (d.x + (d.y-.34)*.39) / (1.08-d.y*.48);
    vec2 q = vec2(x*.83 + time*.003, .68 + time*.009);
    vec4 a = texture2D(atlas,q);
    vec4 b = texture2D(atlas,q*vec2(1.78,.77)-time*.005);
    float beam = .4*a.g + .36*b.g + .16*a.b + .08*b.b;
    return (smoothstep(.37,.76,beam)*.91 + .19*beam + .12*b.b)*exp(-2.65*sq(x-sun)) *
        smoothstep(-.65,.52,d.y);
}
vec3 sea(vec3 c, vec3 p) {
    vec3 v = p-cameraPosition;
    vec2 d = v.xy / max(.1,-v.z);
    float depth = max(0.,-v.z-9.);
    float fog = 1.-exp(-.0038*depth*depth-.004*depth);
    c *= exp(-vec3(.034,.013,.004)*depth);
    c = mix(c,water(d),fog);
    c += vec3(.42,.52,.43) * shafts(d)*smoothstep(7.,26.,-v.z);
    return c*(1.-.34*smoothstep(.28,.83,length(d+vec2(0.,.12))));
}
`;

function bed(x,z) {
    return .1*Math.sin(.93*x+.63*z) + .09*Math.cos(1.4*z-.51*x)
        + .04*Math.cos(2.2*x+1.5*z) + .24*Math.sin(.36*x-.46*z);
}

function lagoon(world) {
    const {T} = world;
    mesh(world, new T.PlaneGeometry(2,2), `
        varying vec3 ray;
        void main(){
            vec3 r = vec3(position.x/projectionMatrix[0][0],position.y/projectionMatrix[1][1],-1.);
            ray = r * mat3(viewMatrix);
            gl_Position = vec4(position.xy,1.,1.);
        }`,`
        varying vec3 ray;
        void main(){
            vec2 d = ray.xy / -ray.z;
            vec3 c = water(d);
            float up = smoothstep(.071,.27,d.y);
            if (d.y>.07) {
                vec2 q = (cameraPosition.xz + ray.xz * (10.8-cameraPosition.y)/ray.y)*.054;
                q.x += time*.012;
                vec4 n = texture2D(atlas,q*.85 + .019*time);
                vec4 f = texture2D(atlas,q*1.9+.09*n.gb-.013*time);
                float crest = smoothstep(.19,.86,.54*f.g+.32*n.b+.14*f.b);
                c = mix(c, vec3(.012,.31,.45)+.58*vec3(.16,.64,.72)*n.g, up*.7);
                c += up*vec3(.67,.79,.68)*(.12+exp(-5.*sq(d.x-sun))) *
                    (.53*crest + .42*sq(crest)+.27*f.r);
            }
            c += shafts(d)*vec3(.43,.54,.47);
            gl_FragColor = vec4(c,1.);
        }`, {depthWrite:false}).renderOrder = -10;

    const floor = new T.PlaneGeometry(90,48,150,105);
    floor.rotateX(-Math.PI/2);
    floor.translate(0,0,-18);
    const pos = floor.attributes.position;
    for (let i=0;i<pos.count;i++) pos.setY(i, bed(pos.getX(i),pos.getZ(i)));
    floor.computeVertexNormals();
    mesh(world, floor, `
        varying vec3 p, n;
        void main(){
            p=position;
            n=normal;
            gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        }`,`
        varying vec3 p, n;
        void main(){
            vec4 pattern = texture2D(atlas,p.xz*.13);
            float ripples = sin(16.*p.z + 3.*sin(.84*p.x + .37*p.z) + 4.*pattern.g);
            float grain = texture2D(atlas,p.xz*.48).a;
            float s = .74 + .18*pattern.g + .08*pattern.b + .21*(grain-.5) +
                .037*ripples + dot(n,vec3(-.32,0.,-.37));
            float sunlit = exp(-.024*sq(p.x+1.3)-.025*sq(p.z+1.));
            vec3 sand = mix(vec3(.22,.54,.55),vec3(1.09,.96,.71),sunlit)*s;
            sand += vec3(.54,.59,.43)*web(p)*(.35+.65*sunlit);
            float shore = length(vec2(abs(p.x)-8.0*span, .77*(p.z-.7)));
            float shade = .36+.64*smoothstep(1.3,4.6,shore);
            shade *= .6+.4*smoothstep(-7.,1.,p.z+1.65*pattern.g);
            shade *= texture2D(occlusion, p.xz/vec2(32.,16.)+vec2(.5,.625)).r;
            gl_FragColor=vec4(sea(sand*shade,p),1.);
        }`);
}

// Rings describe the changing body section from tail stock to snout.
// Each fin is a ruled surface between a root and a curved outer edge.
function fishGeometry(T, kind) {
    const positions=[], attrs=[], indices=[];
    const profiles = [
        // x, centre, half-height, half-width
        [[-.37,.015,.042,.018],[-.30,.017,.067,.038],[-.23,.024,.145,.064],
         [-.14,.033,.234,.097],[-.03,.036,.291,.118],[.08,.032,.293,.126],
         [.17,.018,.251,.122],[.25,-.006,.183,.104],[.31,-.024,.123,.079],
         [.36,-.048,.07,.052],[.416,-.071,.031,.028],[.437,-.073,0,0]],
        [[-.36,0,.031,.019],[-.28,.004,.05,.032],[-.19,.012,.094,.061],
         [-.08,.018,.137,.087],[.05,.022,.157,.103],[.16,.021,.149,.1],
         [.26,.013,.113,.086],[.33,0,.077,.06],[.387,-.013,.036,.034],[.414,-.012,0,0]],
        [[-.38,0,.026,.017],[-.29,.004,.042,.028],[-.18,.008,.077,.053],
         [-.02,.009,.106,.071],[.12,.009,.11,.077],[.24,.005,.093,.065],
         [.33,.003,.058,.045],[.393,.003,.026,.019],[.412,.002,0,0]]
    ];
    const body=profiles[kind];
    const rings=kind===0 ? 16:12;
    function vertex(x,y,z,id,u,v){
        positions.push(x,y,z);
        attrs.push(id,u,v);
    }
    function quad(a,b,c,d) { indices.push(a,b,c,c,b,d); }
    for (let i=0;i<body.length;i++){
        const [x,y,h,w]=body[i];
        for(let j=0;j<rings;j++){
            const a=j*Math.PI*2/rings;
            vertex(x,y+h*Math.cos(a),w*Math.sin(a),0,i/body.length,j/rings);
            const k=i*rings+j, next=i*rings+(j+1)%rings;
            if(i) quad(k-rings,next-rings,k,next);
        }
    }
    // Cap the stock
    for(let j=1;j<rings-1;j++) indices.push(0,j+1,j);
    function fin(id,steps,root,edge,bow=0){
        for(let j=0;j<=steps;j++) {
            const u=j/steps, a=root(u),b=edge(u);
            const base=positions.length/3;
            for(let k=0;k<3;k++){
                const t=k*.5;
                vertex(a[0]*(1-t)+b[0]*t+bow*4*t*(1-t),a[1]*(1-t)+b[1]*t,
                    (a[2]||0)*(1-t)+(b[2]||0)*t,id,u,t);
                if(j && k) quad(base+k-4,base+k-1,base+k-3,base+k);
            }
        }
    }
    const h=[.184,.178,.135][kind];
    fin(1,16, u=>[-.321,(u-.5)*.069],u=>{
        const a=2*u-1;
        return [-.48 - (.068+.055*kind)*a*a,h*a*(1.2-.2*a*a)];
    },.024);
    // Dorsal and ventral sails
    if(kind===0) {
        fin(2,22,u=>u<.48 ? [.174-.82*u,.23-.25*u] :
            [-.22-(u-.48)*1.22,.11+.231*Math.pow((u-.48)/.52,.37)+.062*Math.sin(Math.PI*(u-.48)/.52)],
            u=>[.174-1.028*u*u,.23+.314*Math.sin(u*Math.PI)+.14*u+.024*Math.sin(u*7)],.037);
        fin(3,10,u=>[.13-.414*u,-.163+.117*u],
            u=>[.13-.457*u,-.185-.257*Math.sin(2.51*u)],.032);
        fin(5,8,u=>[.14-.29*u,-.18-.295*u],u=>[.103-.253*u,-.18-.311*u],.021);
    } else {
        const m=kind===1?1:.69;
        fin(2,10,u=>[.13-.407*u,(.146-.116*u)*m],
            u=>[.13-.427*u,m*(.146+.105*Math.sin(3.87*u)-.022*u)],.015);
        fin(3,8,u=>[-.005-.28*u,(-.11+.079*u)*m],
            u=>[-.005-.285*u,(-.11-.08*Math.sin(u*3.17)+.043*u)*m]);
        fin(5,4,u=>[.145-.085*u,-.078*m],u=>[.145-.165*u,(-.078-.127*u)*m]);
    }
    for (const s of [-1,1]) {
        const z=[.119,.091,.067][kind]*s;
        const y=kind===0?-.067:-.02;
        fin(4,9,u=>[.134-.047*u,y+.055*u,z*.85],
            u=>[.035-.141*Math.sin(u*2.24),y-.11+.17*u,z*1.68],.019);
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    g.setAttribute('mark',new T.Float32BufferAttribute(attrs,3));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
}

const fishVertex = `
attribute vec3 mark;
attribute vec2 variation;
varying vec3 p, n, local, part;
varying float dye;
uniform float species;
void main() {
    vec3 b = position;
    float tail = max(0.,.21-b.x);
    float beat = variation.x + time * (4.35 + 1.48*species + variation.y*.9);
    float a = beat+5.8*b.x;
    b.z += sin(a)*(.011 + .32*tail*tail);
    if(mark.x==4.) b.z *= 1. + mark.z*.23*sin(beat+.7);
    if(mark.x==2.) {
        b.z += .074*sin(beat*.52+6.*b.x)*mark.z*mark.y;
        b.y += .064*(sin(beat*.43+5.5*b.x)+variation.y-.5)*mark.y*mark.y;
    }
    b.y += .016*tail*sin(beat*.57+3.*b.x);
    vec3 normalBent = normal;
    normalBent.x -= normal.z*.76*tail*cos(a);
    n=normalize(mat3(instanceMatrix)*normalBent);
    p=(instanceMatrix*vec4(b,1.)).xyz;
    local=position;
    part=mark;
    dye=variation.y;
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;

const fishFrag = `
varying vec3 p, n, local, part;
varying float dye;
uniform float species;
float band(float x,float r,float w){w=max(w,.52*fwidth(x));return 1.-smoothstep(r-w,r+w,abs(x));}
void main(){
    vec2 q = local.xy;
    float x=q.x, y=q.y;
    float fin=floor(part.x+.5);
    vec3 ink=vec3(.026,.049,.122);
    vec3 cream=vec3(1.05,1.045,.87);
    vec3 gold=vec3(1.24,.72+.17*dye,.075);
    vec3 col;
    vec2 eye;
    float radius;
    if(species<.5) {
        // Porcelain pennant. Bowed indigo bars continue up the sail.
        float u=x+.53*y*y-.075*y;
        col=mix(cream,gold,smoothstep(.12,.205,y-x*.14));
        col=mix(col,gold,smoothstep(.275,.395,x));
        col=mix(col,ink,band(u-.23,.052,.009));
        col=mix(col,ink,band(u-.021,.070,.009));
        col=mix(col,ink,band(u+.247,.087,.009));
        if(fin==1.) col=mix(gold,ink,smoothstep(.65,.71,part.z));
        if(fin==2.) {
            col=mix(col,cream,smoothstep(.29,.435,y));
            col=mix(col,gold,.57*smoothstep(.86,.995,part.z));
        }
        if(fin==3.) col=mix(ink,gold,band(part.z-.81,.125,.03));
        if(fin==4.) col=mix(gold,cream,.49*part.z);
        if(fin==5.) col=gold;
        eye=vec2(.244,.028); radius=.041;
    } else if(species<1.5) {
        // Flame anthias
        vec3 orange=vec3(1.57,.35+.37*dye,.06);
        vec3 ruby=vec3(1.34,.081,.215+.15*dye);
        col=mix(orange,ruby,smoothstep(.016,.164,y+.13*x));
        col=mix(col,vec3(1.17,.85,.55),smoothstep(.032,.125,-y));
        col+=vec3(.02,.28,.32)*band(y-.056-.062*x,.008,.005);
        if(fin>0.) col=mix(ruby,orange,.28+.62*part.y);
        if(fin==1.) col=mix(col,cream,smoothstep(.31,.49,abs(part.y-.5)));
        if(fin==4.) col=vec3(1.,.26,.11);
        eye=vec2(.266,.039); radius=.036;
    } else {
        // Electric blue fusilier
        col=mix(vec3(.047,.124,.46),vec3(.24,.65,.96),smoothstep(.033,.102,y));
        col=mix(col,vec3(.71,.98,1.),smoothstep(.02,.085,-y));
        col=mix(col,vec3(.043,1.24,1.32),band(y-.024-.034*x,.017,.006));
        if(fin>0.) col=vec3(.063,.44,.82);
        if(fin==1.||fin==5.||x<-.29) col=gold;
        if(species>2.5) {
            col=mix(vec3(.08,.21,.34),vec3(.57,.93,.97),1.-smoothstep(-.047,.031,y));
            if(fin>.5) col=vec3(.17,.44,.51);
        }
        eye=vec2(.287,.019); radius=.03;
    }
    vec3 V=normalize(cameraPosition-p);
    vec3 N=normalize(n);
    vec3 L=normalize(vec3(-.37,.83,.42));
    float light=dot(N,L);
    float gleam=pow(max(dot(N,normalize(L+V)),0.),18.);
    if(fin>.5) {
        float veins = .5+.5*cos(part.y*89.)*(1.-smoothstep(.012,.035,fwidth(part.y)));
        col *= .905 + .095*veins;
        col += vec3(.25,.28,.23)*smoothstep(.88,.994,part.z);
        light=.51+.3*abs(light);
        gleam=0.;
    } else {
        float gill=band(x-eye.x+.09+1.43*sq(y-eye.y),.003,.004);
        col*=1.-.26*gill*band(y,.081,.015);
        col*=1.-.62*smoothstep(.35,.387,x)*band(y+(species<.5?.079:.013),.004,.003);
        // Broken scale glints on the flank
        vec2 scale=vec2(x-y*.38,y)*vec2(29.,40.);
        scale.x+=.5*mod(floor(scale.y),2.);
        col+=.057*band(length(fract(scale)-.5)-.39,.09,.04)*(1.-smoothstep(-.05,.16,x));
    }
    col *= vec3(.93,.98,1.)*(.78+.34*light);
    col += vec3(.24,.43,.54)*gleam + vec3(.14,.26,.27)*web(p);
    col += vec3(.08,.13,.14)*pow(1.-abs(dot(N,V)),3.);
    if(fin<.5) {
        vec2 e=(q-eye)/radius;
        float r=length(e);
        col=mix(col,ink,1.-smoothstep(1.07,1.23,r));
        col=mix(col,vec3(1.,.84,.44),1.-smoothstep(.83,.96,r));
        col=mix(col,vec3(.012,.029,.069),1.-smoothstep(.59,.71,r));
        col+=vec3(1.)*(1.-smoothstep(.12,.29,length(e-vec2(.18,.32))));
    }
    if(species>2.5) col*=.74;
    gl_FragColor=vec4(sea(col,p),1.);
}`;

// Each shoal follows a broad current, with a different phase and depth.
// Steering toward the local flow keeps the fish swimming through the turns.
// Neighbour forces adjust the spacing and heading within that flow.
function shoals(world) {
    const { T, tier, rng, rocks } = world;
    const Vec=T.Vector3, tau=Math.PI*2, {sin,cos}=Math;
    const schools=[], all=[];
    let width=1, elapsed=0, ready=false;
    const configs=[
        // counts, size, mid height, depth, orbit radii, angular speed, phase
        [[5,7,9],1.48,4.54,-.18,5.38,1.82,.177,-.66],
        [[10,15,20],1.28,6.79,-1.42,5.79,2.25,.234,2.22],
        [[13,19,25],.97,2.23,.39,4.62,1.57,.288,3.25],
        [[15,22,29],.67,4.69,-7.43,7.88,1.21,.189,-1.74],
    ];
    for (let k=0;k<configs.length;k++) {
        const [counts,size,height,z0,rx,rz,speed,angle]=configs[k];
        const count=counts[tier];
        const g=fishGeometry(T,Math.min(k,2)), colors=[];
        const obj=mesh(world,g,fishVertex,fishFrag,{
            uniforms:{ ...world.uniforms, species:{value:k} }
        },count);
        obj.instanceMatrix.setUsage(T.DynamicDrawUsage);
        const school={obj,fish:[],far:k===3,height,z0,rx,rz,speed,phase:angle+(rng()-.5)*.52};
        schools.push(school);
        for(let i=0;i<count;i++) {
            const r=Math.sqrt(i/count);
            const a=i*2.4+rng()*.26;
            const scale=size*(.82+.32*rng())*(i===0?1.14:1.);
            colors.push(rng()*tau,rng());
            const f={
                pos:new Vec(), vel:new Vec(), acc:new Vec(), target:new Vec(), flow:new Vec(),
                prev:new Vec(), prevAngles:new Vec(), visiblePos:new Vec(), heading:0,
                size:scale, scale, seed:rng()*tau, bank:0, yaw:0, pitch:0, school,
                offset: r*cos(a)*(k===3?.47:.75+.057*tier),
                lift: r*sin(a)*(k===0?1.45:k===3?.78:1.02),
                depth: (rng()-.5)*1.57,
            };
            school.fish.push(f);
            all.push(f);
        }
        g.setAttribute('variation',new T.InstancedBufferAttribute(new Float32Array(colors),2));
    }

    const drawShadows=sandShadows(world,all.length-schools[3].fish.length);
    function flow(f,t){
        const s=f.school, a=t*s.speed+s.phase+f.offset+.079*sin(f.seed+.51*t);
        const w=s.speed+.0403*cos(f.seed+.51*t);
        const h=.42*t+f.seed, wave=.32*t+s.phase;
        const R=s.rx*width;
        f.target.set(R*sin(a),s.height+f.lift+.41*sin(wave)+.29*sin(h)+.21*cos(a*2.),s.z0+s.rz*cos(a)+f.depth);
        f.flow.set(R*w*cos(a),.131*cos(wave)+.122*cos(h)-.42*w*sin(2*a),-s.rz*w*sin(a));
    }

    const delta=new Vec(), sum=new Vec(), avg=new Vec(), ahead=new Vec();
    function steer(f) {
        const {pos,vel,acc,scale}=f;
        flow(f,elapsed);
        acc.subVectors(f.target,pos).multiplyScalar(.95);
        acc.addScaledVector(f.flow,1.85).addScaledVector(vel,-1.85);
        sum.setScalar(0);
        avg.setScalar(0);
        let count=0;
        for (const other of all) {
            if (f===other) continue;
            delta.subVectors(pos,other.pos);
            const d2=delta.lengthSq();
            if(d2>9) continue;
            if(f.school===other.school) {
                sum.add(other.vel);
                avg.add(other.pos);
                count++;
            }
            const spacing=.555*(scale+other.scale);
            if(d2<spacing*spacing) {
                const d=Math.sqrt(d2)+.001;
                acc.addScaledVector(delta,3.25*(spacing-d)/d);
            }
        }
        if(count) {
            acc.addScaledVector(sum.multiplyScalar(1/count).sub(vel),.41);
            acc.addScaledVector(avg.multiplyScalar(1/count).sub(pos),.115);
        }
        // Soft limits act on predicted position, before reaching the glass.
        ahead.copy(pos).addScaledVector(vel,.72);
        const edge=width*8.36-scale*.55;
        acc.x-=Math.sign(ahead.x)*Math.max(0,Math.abs(ahead.x)-edge)*3;
        acc.y+=Math.max(0,1.65-ahead.y)*4-Math.max(0,ahead.y-8.55)*4;
        const dz=ahead.z-(f.school.far?f.school.z0:0);
        acc.z-=Math.sign(dz)*Math.max(0,Math.abs(dz)-(f.school.far?2.1:4.4))*3;
        for(const rock of rocks) {
            delta.subVectors(ahead,rock.center);
            const gap=rock.radius+.79*scale;
            if(delta.lengthSq()>=gap*gap) continue;
            const d=delta.length()+.001;
            acc.addScaledVector(delta,6*(gap-d)/d);
        }
        acc.clampLength(0,1.62);
    }

    function step(dt){
        elapsed+=dt;
        for(const f of all) steer(f);
        for(const f of all) {
            const {vel,acc,pos}=f;
            f.prev.copy(pos);
            f.prevAngles.set(f.yaw,f.pitch,f.bank);
            const bank=(vel.x*acc.z-vel.z*acc.x)*.42;
            f.bank+=(Math.max(-.29,Math.min(.29,bank))-f.bank)*dt*2;
            vel.addScaledVector(acc,dt).clampLength(0,2.13);
            pos.addScaledVector(vel,dt);
            // A fish can briefly hover while its neighbours pass. In that
            // case keep turning gradually even if velocity reverses.
            const angle=Math.atan2(vel.z,vel.x)-f.yaw;
            const error=Math.atan2(sin(angle),cos(angle));
            const turn=1.55*Math.tanh(error*4);
            f.yaw+=turn*dt;
            const pitch=Math.atan2(vel.y,Math.max(.38,Math.hypot(vel.x,vel.z)));
            f.pitch+=(Math.max(-.39,Math.min(.39,pitch))-f.pitch)*(1-Math.exp(-4*dt));
        }
    }

    const m=new T.Matrix4(), right=new Vec(), up=new Vec(), forward=new Vec(), vertical=new Vec(0,1,0);
    return {
        resize(aspect) {
            const next=Math.max(.43,Math.min(1.47,aspect/1.78));
            if(ready) for (const f of all) {
                f.pos.x*=next/width;
                f.prev.x*=next/width;
                f.vel.x*=next/width;
            }
            width=next;
            for(const f of all) f.scale = f.size * Math.min(1, .56+.5*width);
            if(!ready) {
                elapsed=-3;
                for (const f of all) {
                    flow(f,elapsed);
                    f.pos.copy(f.target);
                    f.vel.copy(f.flow);
                    f.yaw=Math.atan2(f.vel.z,f.vel.x);
                }
                // Let the school establish its spacing before the first frame.
                for(let i=0;i<180;i++) step(1/60);
                elapsed=0;
                ready=true;
            }
        },
        update(t) {
            while(elapsed+1/60<=t+1e-9) step(1/60);
            // Blend the last two poses. Even on a high refresh display or
            // at very low playback speeds, attitude changes continuously.
            const blend=Math.max(0,60*(t-elapsed));
            for (const s of schools) {
                s.fish.forEach((f,i)=>{
                    const old=f.prevAngles;
                    const yaw=old.x+(f.yaw-old.x)*blend;
                    const pitch=old.y+(f.pitch-old.y)*blend;
                    const bank=old.z+(f.bank-old.z)*blend;
                    f.heading=yaw;
                    f.visiblePos.lerpVectors(f.prev,f.pos,blend);
                    forward.set(cos(yaw)*cos(pitch),sin(pitch),sin(yaw)*cos(pitch));
                    right.crossVectors(forward,vertical).normalize();
                    up.crossVectors(right,forward);
                    right.applyAxisAngle(forward,bank);
                    up.applyAxisAngle(forward,bank);
                    m.makeBasis(forward,up,right).scale(delta.setScalar(f.scale));
                    m.setPosition(f.visiblePos);
                    s.obj.setMatrixAt(i,m);
                });
                s.obj.instanceMatrix.needsUpdate=true;
            }
            drawShadows(all);
        },
    };
}

// All static reef geometry and flexible fronds share a single indexed mesh.
// The anchor moves the planted banks out to the edges on wider displays.
function reef(world) {
    const { T,rng,tier,rocks }=world;
    const {PI,cos,sin}=Math;
    const tau=PI*2;
    const xyz=[], rgb=[], motion=[], index=[];
    const shadows=[];
    const data=new Uint8Array(512*256);
    const occlusion=new T.DataTexture(data,512,256,T.RedFormat);
    occlusion.magFilter=occlusion.minFilter=T.LinearFilter;
    world.uniforms.occlusion={value:occlusion};
    function bake(span) {
        data.fill(255);
        for(const s of shadows) {
            const x=(s.x+s.anchor*(span-1)+16+s.h*.15)*16, y=(s.z+10+s.h*.14)*16;
            const w=16*s.w*1.46+1.3, d=16*s.d*1.45+1.1;
            for(let j=Math.max(1,Math.floor(y-d));j<Math.min(y+d,255);j++) {
                for(let i=Math.max(1,Math.floor(x-w));i<Math.min(x+w,511);i++) {
                    const r2=((i+.5-x)/w)**2+((j+.5-y)/d)**2;
                    if(r2<1) {
                        const falloff=(1-r2)**2;
                        const k=i+j*512;
                        data[k]=Math.max(48,data[k]*(1-Math.min(.78,s.w*1.94+.09)*falloff));
                    }
                }
            }
        }
        occlusion.needsUpdate=true;
    }
    const range=(a,b)=>a+(b-a)*rng();
    const tint=(c,k)=>c.map(v=>v*k);
    let anchor=0;
    function point(x,y,z,c,bend=0,phase=0,kind=0){
        xyz.push(x,y,z);
        rgb.push(...c);
        motion.push(anchor,bend,phase,kind);
        return xyz.length/3-1;
    }
    function strip(i,n) {
        const base=i-n+1;
        for(let j=0;j<n;j++) {
            const k=base+j, l=base+(j+1)%n;
            index.push(k-n,k,l,l,l-n,k-n);
        }
    }
    function obstacle(x,y,z,radius) {
        rocks.push({center:new T.Vector3(x,y,z),x,anchor,radius});
    }
    function rock(x,y,z,w,h,d,detail=1) {
        const steps=detail?9:6, angle=rng()*tau;
        const radial=Array.from({length:steps},()=>range(.77,1.19));
        const hue=rng(), drift=range(-.25,.25);
        const color=w<.26 ? [.37+.38*hue,.48+.24*hue,.51+.19*hue] :
                        [.08+.145*hue,.15+.112*hue,.245+.083*hue];
        const moss=[.095+.25*hue,.415+.17*hue,.36+.06*hue];
        const profile=detail ? [[-.22,.77],[.18,1],[.66,.86],[.9,.7],[1,.4],[1.01,0]]
                             : [[-.33,.85],[.48,1],[.96,.58],[1,0]];
        for(let r=0;r<profile.length;r++){
            const [f,rad]=profile[r];
            let end;
            for(let j=0;j<steps;j++){
                const a=angle+(j+r*.095)*tau/steps;
                const dist=rad*radial[j]*range(.89,1.1);
                const v=f+range(-.099,.099)*rad;
                const c=detail && r>2 ? moss:color;
                end=point(x+w*(dist*cos(a)+drift*f),y+v*h,z+d*dist*sin(a),
                    tint(c,range(.78,1.13)*(.71+.38*f)));
            }
            if(r) strip(end,steps);
        }
        if(z>-10 && y<.45) shadows.push({x,z,w,d,h,anchor});
        if(z>-5 && h>.47) {
            obstacle(x,y+h*.48,z,Math.max(w*.96,d,h*.66));
        }
    }
    function tuft(x,y,z,h,num,palette) {
        const a0=tau*rng();
        for(let i=0;i<num;i++) {
            const a=i*2.4+a0;
            const reach=.17+.8*i/num;
            const height=h*range(.77,1.21)*(1-.48*reach);
            const broad=height>1.6;
            const segments=broad?22:7;
            const width=(broad?.038:.092)*height*range(.63,1.34);
            const hue=rng();
            const color=palette===0?[.035+.19*hue,.46+.27*hue,.39-.14*hue]:
                        palette===1?[.18+.47*hue,.68+.16*hue,.32+.035*hue]:
                        [.045,.38+.25*hue,.46+.21*hue];
            const twist=range(-2.6,2.6);
            const phase=rng()*tau;
            for(let j=0;j<=segments;j++){
                const t=j/segments;
                const lean=height*reach*(broad?.36:.81)*Math.pow(t,1.45);
                const s=sin(phase+t*7)*height*.088*t;
                const px=x+cos(a)*lean+s;
                const pz=z+sin(a)*lean+.05*height*t*cos(phase+6*t);
                const py=y+height*(t-.2*reach*t*t*t);
                const blade=width*(.021+Math.pow(sin(t*PI),.67))*(1+.12*cos(18*t));
                const dir=a+twist*t;
                const value=.27+t*1.13;
                for(let k=-1;k<=1;k++){
                    const r=blade*k;
                    const v=point(px+r*cos(dir),py-.15*Math.abs(r),pz+r*sin(dir)+(k?0:blade*.26),
                        tint(color,value*(k<0?.58:k>0?.85:1.17)),height*t*t,phase,1);
                    if(j && k>-1) index.push(v-4,v-3,v,v,v-1,v-4);
                }
            }
        }
    }
    function branch(x,y,z,h,angle,level,coral) {
        const tx=x+h*sin(angle),ty=y+h*cos(angle),tz=z+range(-.38,.38)*h;
        const r=h*(level?.136:.184);
        const n=5;
        for(let i=0;i<3;i++){
            const t=[-.23,.81,1.07][i],radius=r*[1,.77,.27][i];
            let end;
            for(let j=0;j<n;j++){
                const u=tau*j/n;
                const l=radius*cos(u);
                end=point(x+(tx-x)*t+l*cos(angle),y+(ty-y)*t-l*sin(angle),
                    z+(tz-z)*t+radius*sin(u),tint(coral,level?.87:1.14+.24*i),0,0,2);
            }
            if(i) strip(end,n);
        }
        if(level>0) {
            const sign=angle>0?-1:1;
            branch(tx,ty,tz,h*range(.63,.87),angle*.72+range(-.28,.28),level-1,coral);
            branch(tx,ty,tz,h*range(.6,.9),angle+sign*range(.5,1.16),level-1,coral);
            if(level===2) branch(tx,ty,tz,h*.71,angle-sign*.59,1,coral);
        }
    }
    function fan(x,y,z,h,type) {
        obstacle(x,y+.57*h,z,1.06*h);
        const coral=type===0?[1.13,.27,.215]:type===1?[1.12,.56,.19]:[.69,.31,.76];
        for(let i=-2;i<=2;i++)
            branch(x+i*h*.05,y,z+range(-.24,.24)*h,h*range(.32,.51),i*.53,3,coral);
    }
    function tubes(x,y,z,h) {
        obstacle(x,y+.65*h,z,.86*h);
        const num=7, n=10;
        for(let i=0;i<num;i++){
            const u=tau*i/num;
            const length=h*range(.55,1.24);
            const r=h*range(.086,.148);
            const tint1=[.87,.27+.28*rng(),.12];
            const profile=[[0,.97,.42],[.58,.88,.91],[.95,1.17,1.08],[1,1.04,1.29],[.96,.75,.74],[.7,.57,.18],[.65,0,.07]];
            for(let k=0;k<profile.length;k++){
                const [f,rad,val]=profile[k];
                let end;
                for(let j=0;j<n;j++) {
                    const a=tau*j/n;
                    const spread=h*(.17+.29*f);
                    end=point(x+spread*cos(u)+r*rad*cos(a),y+f*length,
                        z+spread*sin(u)+r*rad*sin(a),tint(tint1,val),0,0,2);
                }
                if(k) strip(end,n);
            }
        }
    }

    // Tiered, fluted lettuce corals. Each whorl cups toward the light.
    function plates(x,y,z,r,sign) {
        obstacle(x,y+.41*r,z,1.19*r);
        const n=36;
        const coral=sign<0?[1.22,.41,.19]:[1.,.28,.46];
        for(let k=0;k<8;k++) {
            const a=k*2.399;
            const px=x+r*.43*cos(a), pz=z+r*.38*sin(a);
            const py=y+r*.106*k;
            const w=r*range(.45,.85)*(1-.036*k);
            const profile=[[.01,-.17,.31],[.46,-.045,.63],[.981,.07,.75],
                           [1,.115,1.25],[.93,.105,1.06],[.69,.033,.91],[.039,-.014,.62]];
            for (let row=0;row<profile.length;row++) {
                const [s,h,light]=profile[row];
                let end;
                for(let j=0;j<n;j++){
                    const u=j/n*tau;
                    const radius=w*s*(1+.11*sin(4*u+a)+.054*cos(9*u+a));
                    const bump=s*(.05*sin(5*u-a)+.16*cos(u-a)+.034*sin(u*9));
                    const color=tint(coral,light*(1+.087*cos(u*15)));
                    if(row===3) {color[1]+=.4;color[2]+=.32;}
                    end=point(px+radius*cos(u),py+w*(h+bump),pz+radius*sin(u),color,0,0,3);
                }
                if(row) strip(end,n);
            }
        }
    }
    function star(x,z,r,a) {
        const n=60;
        const profile=[[0,.26],[.34,.22],[.57,.154],[.83,.098],[1,.049],[1,-.04]];
        for(let k=0;k<profile.length;k++) {
            const [fraction,height]=profile[k];
            let end;
            for(let i=0;i<n;i++) {
                const u=tau*i/n;
                const tip=(.5+.5*cos(5*u))**3;
                const d=r*fraction*(.388+.612*tip);
                const v=u+a+fraction*.13;
                const xx=x+d*cos(v), zz=z+d*sin(v);
                const edge=.033*cos(5*u)*fraction;
                const ridge=i%12===0 && k>0 && k<4;
                const c=ridge?[1.55,.89,.41]:[1.26,.213+.13*tip,.115];
                end=point(xx,bed(xx,zz)+r*(height+edge),zz,c,0,0,4);
                if(k===3 && i%12===0) shadows.push({x:xx,z:zz,w:.21*r,d:.19*r,h:0,anchor});
            }
            if(k) strip(end,n);
        }
        shadows.push({x,z,w:r*.59,d:r*.6,h:0,anchor});
    }

    // Receding ledges and shadowy forests beyond the bright sand channel.
    for(let i=-13;i<=13;i++){
        const x=i*2.9, z=range(-22,-15);
        const h=range(1.2,4.1)+4.3*Math.abs(sin(.16*x));
        rock(x,-1,z,range(2,5),h,3);
        tuft(x,h*.65-1,z,range(2,6),5,2);
    }
    for(let i=-11;i<=11;i++){
        const x=i*1.67,z=range(-12,-8);
        const h=range(.71,1.84)+Math.min(3.3,.026*x*x);
        rock(x,-.41,z,range(1.3,2.66),h,1.62);
        if(i%3!==0) tuft(x,h*.63-.44,z+.71,range(1.2,4.92),6,0);
        if(i%2===0) tuft(x,-.15,z+2.16,range(.81,1.9),8,2);
    }
    for(let i=0;i<36;i++){
        const x=range(-16,16),z=range(-7,-5.2);
        const w=range(.32,1.26);
        rock(x,bed(x,z)-.21,z,w,w*range(.55,1.15),w*.68,0);
    }
    for(const sign of [-1,1]){
        anchor=sign*8;
        const at=(x)=>sign*x;
        // Large side outcrops, with ribbons growing up their backs
        rock(at(9.5),-.42,-1.25,2.69,sign<0?4.27:3.67,2.17);
        rock(at(7.84),-.32,-2.5,1.62,2.21,1.35);
        rock(at(8.45),-.52,1.43,2.05,2.12,1.51);
        rock(at(6.42),-.37,1.02,1.49,1.23,1.01);
        tuft(at(8.67),1.34,-2.21,sign<0?8.18:6.95,14,0);
        tuft(at(7.44),.86,-3.28,sign<0?5.25:6.87,10,2);
        tuft(at(6.45),.04,-2.4,3.85,10,0);
        tuft(at(8.39),.67,.47,sign<0?4.72:5.6,10,1);
        tuft(at(7.17),.46,1.36,2.43,8,0);
        rock(at(7.16),-.4,-1.46,1.09,2.28,1.01);
        fan(at(7.24),1.28,-1.45,1.58,sign<0?1:0);
        fan(at(6.35),.55,1.24,sign<0?1.33:1.03,0);
        if(sign<0) {
            plates(at(6.32),.76,1.77,.95,sign);
            tubes(at(7.39),1.09,1.65,.88);
        } else {
            tubes(at(6.94),.63,2.11,1.49);
            plates(at(6.46),1.16,-.8,.83,sign);
        }
        for(let i=0;i<19;i++){
            const x=at(range(4.97,9.25)),z=range(-3.6,3.58);
            const w=range(.36,.96);
            rock(x,-.23,z,w,w*range(.53,1.31),w*.77,0);
            tuft(x,.05,z+.37,range(.61,1.93),6,i%3);
        }
        // Foreground island
        anchor=sign*6.4;
        rock(at(6.1),-.47,3.79,1.79,1.36,1.04);
        tuft(at(6.32),.31,3.93,3.68,11,2);
        tuft(at(5.24),.11,4.13,1.64,8,1);
        fan(at(5.36),.24,3.45,sign<0?1.29:.94,2);
        if(sign>0) plates(at(4.74),.29,3.37,.68,1);
        for(let i=0;i<11+tier*3;i++) {
            const x=at(range(3.82,6.51)),z=range(1.94,4.43);
            tuft(x,-.35,z,range(.85,1.65),8,i%2);
        }
        anchor=0;
        for(let i=0;i<56+tier*22;i++) {
            const x=at(range(3.23,7.66)),z=range(-4.7,4.35);
            const w=range(.046,.45)*Math.min(1,(Math.abs(x)-3.)*.7);
            rock(x,bed(x,z)-w*.14,z,w,w*range(.6,1.6),w*.69,0);
        }
    }
    anchor=0;
    for(let i=0;i<70+tier*42;i++) {
        const x=range(-6.4,6.4), z=range(-4.6,4.4);
        const w=range(.023,.10);
        rock(x,bed(x,z)-.015,z,w,w*range(.4,.85),w*.65,0);
    }
    star(-2.57,1.64,.61,.34);
    star(3.18,.68,.31,.51);
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    g.setAttribute('pigment',new T.Float32BufferAttribute(rgb,3));
    g.setAttribute('sway',new T.Float32BufferAttribute(motion,4));
    g.setIndex(index);
    xyz.length = rgb.length = motion.length = index.length = 0;
    mesh(world,g,`
        attribute vec3 pigment;
        attribute vec4 sway;
        uniform float span;
        varying vec3 p, dye;
        varying float kind;
        void main() {
            p=position;
            p.x+=sway.x*(span-1.);
            float a=.81*time-.93*p.y+.29*p.z;
            p.x+=sway.y*(.13*sin(a)+.066*sin(a*1.54+sway.z));
            p.z+=sway.y*.059*cos(a+sway.z);
            dye=pigment;
            kind=sway.w;
            gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        }`,`
        varying vec3 p, dye;
        varying float kind;
        void main() {
            vec3 N = normalize(cross(dFdx(p),dFdy(p)));
            vec3 L=normalize(vec3(-.39,.83,.43));
            float d=dot(N,L);
            float light = .48+.57*max(0.,d)+.15*N.y;
            vec3 base=dye;
            if(kind<.5){
                vec4 n=texture2D(atlas,vec2(p.x+.39*p.z,p.y+p.z*.65)*.25);
                base *= .69+.36*n.b+.19*n.g+.084*n.a;
            } else if(kind<1.5) {
                light=.72+.26*d;
            } else {
                light=.81+.46*d;
                if(kind>2.5){
                    float dots=texture2D(atlas,p.xz*.113).a;
                    base+=vec3(.24,.22,.17)*smoothstep(.71,.93,dots);
                }
                if(kind>3.5) light*=1.24;
            }
            float beams=web(p)*(.04+.38*max(0.,d));
            vec3 c=base*light + vec3(.53,.88,.71)*beams;
            c*=.76+.24*smoothstep(-.07,1.07,p.y);
            gl_FragColor=vec4(sea(c,p),1.);
        }`);
    return {
        dispose() {occlusion.dispose();},
        resize(aspect) {
            const span=Math.max(.52,Math.min(1.68,aspect/1.78));
            world.uniforms.span.value=span;
            bake(span);
            for(const r of rocks) r.center.x=r.x+r.anchor*(span-1);
        }
    };
}

// The same camera-facing quads carry sunlit silt and little air bells.
// Only the bubbles follow vents. Fine suspended particles move with the flow.
function plankton(world) {
    const {T, rng, tier}=world;
    const g=new T.PlaneGeometry(2,2);
    const drift=[], params=[];
    for(let i=0;i<400+380*tier;i++) {
        drift.push((rng()-.5)*29, rng(), rng()*15-9, .009+.035*rng()**3);
        params.push(rng()*6.28, .004+.008*rng(), .2+.55*rng(), 0);
    }
    const vents=[[-5.66,-.23],[5.49,1.46],[-1.87,-6.87],[7.18,-3.41]];
    for(const [x,z] of vents) {
        for(let i=0;i<11+5*tier;i++){
            const size=.036+.083*rng()**2;
            drift.push(x+.35*(rng()-.5), rng(), z+rng()*.34, size);
            params.push(rng()*6.28,.044+.3*size+.026*rng(),z<-3?.49:.85,1);
        }
    }
    g.setAttribute('drift',new T.InstancedBufferAttribute(new Float32Array(drift),4));
    g.setAttribute('params',new T.InstancedBufferAttribute(new Float32Array(params),4));
    const obj=mesh(world,g,`
        uniform float span;
        attribute vec4 drift, params;
        varying vec2 uv0;
        varying float alpha, bubble;
        void main(){
            uv0=position.xy;
            float t=fract(drift.y+params.y*time);
            bubble=params.w;
            vec3 p=vec3(drift.x*span,t*10.7-.15,drift.z);
            float phase=params.x+time;
            float r=drift.w;
            if(bubble>.5){
                p.x+=.16*sin(phase*1.47)+(.05+.42*t)*sin(.71*phase+t*3.);
                p.z+=.24*cos(phase*.87);
                r*=.84+.38*t+.055*cos(3.*phase);
            }else{
                p.x+=.47*sin(.34*phase+.7*p.y)+.45*sin(.21*time+drift.z);
                p.z+=.43*cos(phase*.17+p.x);
            }
            alpha=params.z*smoothstep(.025,.134,t)*(1.-smoothstep(.91,1.,t));
            vec4 eye=viewMatrix*vec4(p,1.);
            eye.xy+=r*position.xy;
            gl_Position=projectionMatrix*eye;
        }`,`
        varying vec2 uv0;
        varying float alpha,bubble;
        void main(){
            float r=length(uv0);
            if(bubble>.5){
                float edge=1.-smoothstep(.81,1.,r);
                float light=1.-smoothstep(.06,.32,length(uv0-vec2(-.32,.51)));
                float rim=smoothstep(.51,.86,r);
                float sheen=rim*(.56+.3*uv0.y-.33*uv0.x)+light;
                sheen+=.57*smoothstep(.25,.74,-uv0.y);
                vec3 c=mix(vec3(.025,.23,.38),vec3(.83,1.,1.),min(1.,sheen*1.72));
                gl_FragColor=vec4(c,edge*alpha*(.16+.48*rim+.56*sheen));
            } else {
                gl_FragColor=vec4(.76,1.,.94,alpha*pow(max(0.,1.-r*r),2.));
            }
        }`,{transparent:true,depthWrite:false,side:T.FrontSide},drift.length/4);
    obj.renderOrder=2;
}
// Filtered silhouettes projected onto the same ripples as the bottom mesh.
// Higher fish cast broader, much fainter shadows.
function sandShadows(world, count) {
    const {T}=world;
    const g=new T.PlaneGeometry(2,2,10,6);
    const shade=new T.InstancedBufferAttribute(new Float32Array(4*count),4);
    const axes=new T.InstancedBufferAttribute(new Float32Array(3*count),3);
    g.setAttribute('shade',shade.setUsage(T.DynamicDrawUsage));
    g.setAttribute('axes',axes.setUsage(T.DynamicDrawUsage));
    const obj=mesh(world,g,`
        attribute vec4 shade;
        attribute vec3 axes;
        varying vec2 v;
        varying float opacity;
        void main(){
            v=position.xy;
            float h=shade.y;
            float width=shade.w*.48+.26*h;
            vec2 offset=vec2(v.x*(shade.w+.22*h),width*v.y);
            vec2 u=shade.xz+mat2(axes.x,axes.y,-axes.y,axes.x)*offset+vec2(.23,.12)*h;
            float y=.1*sin(.93*u.x+.63*u.y)+.09*cos(1.4*u.y-.51*u.x)
                  +.04*cos(2.2*u.x+1.5*u.y)+.24*sin(.36*u.x-.46*u.y);
            opacity=axes.z*shade.w/(1.+.44*h*h);
            gl_Position=projectionMatrix*viewMatrix*vec4(u.x,y+.043,u.y,1.);
        }`,`
        varying vec2 v;
        varying float opacity;
        void main(){
            float r=max(0.,1.-dot(v,v));
            gl_FragColor=vec4(.012,.125,.22,r*r*r*opacity);
        }`,{transparent:true,depthWrite:false,side:T.FrontSide},count);
    obj.renderOrder=1;
    return (fish)=>{
        for(let i=0;i<count;i++) {
            const f=fish[i];
            shade.setXYZW(i,f.visiblePos.x,f.visiblePos.y,f.visiblePos.z,f.scale);
            axes.setXYZ(i,Math.cos(f.heading),Math.sin(f.heading),.44);
        }
        shade.needsUpdate=axes.needsUpdate=true;
    };
}

