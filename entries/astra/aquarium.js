// The sun garden
const TAU = 2 * Math.PI;
const { sin, cos, sqrt, abs, min, max, exp, floor, pow } = Math;
const clamp = (v, lo, hi) => min(hi, max(lo, v));

// A seamless atlas: warped cell edges, filtered current noise, sand grain,
// and a long horizontal slice through the light field.
function waterMap(T, rng) {
    const n = 256, data = new Uint8Array(n*n*4);
    const lattice = Float32Array.from({ length: 128*128 }, rng);
    function noise(x,y,k) {
        x *= k; y *= k;
        let i = floor(x), j = floor(y), a=x-i, b=y-j;
        a *= a*(3-2*a); b *= b*(3-2*b);
        const s = k-1, l = (j&s)*128, m = ((j+1)&s)*128, r = (i+1)&s;
        i &= s;
        return (1-b)*((1-a)*lattice[l+i]+a*lattice[l+r]) + b*((1-a)*lattice[m+i]+a*lattice[m+r]);
    }
    for (let i=0; i<n; i++) {
        const u = i/n;
        const sun = pow(.47*noise(u,0,8)+.35*noise(u,0,32)+.18*noise(u,0,128), 2);
        for (let j=0; j<n; j++) {
            const v=j/n, p=(j*n+i)*4;
            const a=noise(u,v,4), b=noise(u+.44,v-.23,8), c=noise(u,v,16);
            const x=u*7+a*.83+.23*c, y=v*7+.86*noise(u+.6,v,4)+.23*b;
            let d1=10, d2=10;
            for(let h=floor(y)-1;h<=floor(y)+1;h++) {
                for(let k=floor(x)-1;k<=floor(x)+1;k++) {
                    const q=2*((h+7)%7*7+(k+7)%7);
                    const dx=x-k-.13-.74*lattice[q], dy=y-h-.13-.74*lattice[q+1];
                    const d=dx*dx+dy*dy;
                    d2=min(d2,max(d,d1)); d1=min(d1,d);
                }
            }
            const line = sqrt(d2)-sqrt(d1);
            data[p]=255*(.52*exp(-line*line*310)+.48*exp(-line*line*32));
            data[p+1]=255*(.49*a+.27*b+.14*c+.07*noise(u,v,32)+.03*noise(u,v,64));
            data[p+2]=rng()*256;
            data[p+3]=255*sun;
        }
    }
    const t = new T.DataTexture(data,n,n);
    t.wrapS=t.wrapT=T.RepeatWrapping;
    t.magFilter=T.LinearFilter;
    t.minFilter=T.LinearMipmapLinearFilter;
    t.generateMipmaps=true;
    t.needsUpdate=true;
    return t;
}

const water = `
    uniform sampler2D atlas;
    uniform float t, aspect;
    float haze(vec3 p) {
        float z = max(0., 3.5-p.z);
        return 1.-exp(-.049*z-.0022*z*z);
    }
    float wave(vec2 p) { return texture2D(atlas,p).g; }
    float lace(vec2 p) {
        vec2 d = vec2(t*.013,t*-.009);
        p += .095*vec2(wave(p*.66+d), wave(p*.61-d.yx));
        float a=texture2D(atlas,p+d*.47).r;
        float b=texture2D(atlas,p.yx-d*.72+vec2(.39,.7)).r;
        return .38*(a+b)+a*b*.85;
    }
    vec3 ocean(vec2 uv) {
        float y = clamp(uv.y*.5+.5,0.,1.);
        float sun = exp(-1.9*pow(abs(uv.x+.32-.24*uv.y),2.));
        vec3 col = mix(vec3(.028,.077,.21),vec3(.025,.53,.63),y*y);
        col += sun * vec3(.085,.35,.29)*pow(y,1.65);
        col += vec3(.16,.16,.11)*smoothstep(.68,1.1,y)*sun;
        return col*(1.-.19*uv.x*uv.x);
    }
    vec3 mist(vec3 p, vec3 col) {
        vec2 uv=(p.xy-cameraPosition.xy)/((cameraPosition.z-p.z)*.45);
        uv.x/=aspect;
        float d=haze(p);
        vec3 fog=ocean(uv)+vec3(.0,.11,.126)*smoothstep(4.,14.,-p.z);
        float f=(uv.x+.16+.045*cameraPosition.x)/(1.52-uv.y*.77);
        float shaft=texture2D(atlas,vec2(f*.49+t*.002,.5)).a;
        float glow=exp(-3.5*pow(abs(uv.x+.12),2.));
        vec3 light=vec3(.03,.18,.147)*glow*(.35+shaft*1.64);
        return mix(col,fog+light,d)+vec3(.03,.085,.107)*shaft;
    }
    float sandLevel(vec2 p) {
        return .12 + .17*sin(.63*p.x+.32*p.y)+.16*sin(.9*p.y-.13*p.x)
                    +.08*sin(1.31*p.x-.41*p.y)+.024*sin(2.7*p.y+1.8*p.x);
    }
`;

function sea(env) {
    const { T, mesh, material } = env;
    mesh(new T.PlaneGeometry(2,2),material(`
        varying vec2 screen;
        void main(){
            screen=position.xy;
            gl_Position=vec4(position.xy,.99999,1.);
        }`, water+`
        varying vec2 screen;
        void main(){
            vec2 u=screen;
            u.x += cameraPosition.x*.045;
            u.y += (cameraPosition.y-4.35)*.07;
            vec3 col=ocean(u);
            float y = u.y*.5+.5;
            float glow=exp(-2.6*(u.x+.13)*(u.x+.13));
            float f=(u.x+.16)/(1.52-u.y*.77);
            float a = texture2D(atlas,vec2(f*.49+t*.002,.5)).a;
            float b = texture2D(atlas,vec2(f*1.12-t*.003,.5)).a;
            float c = texture2D(atlas,vec2(f*2.52+t*.004,.5)).a;
            float rays=(a*.54+b*.31+c*.15);
            col+=vec3(.44,.65,.54)*(rays-.155)*(.28+.72*glow)*smoothstep(.03,.93,y);
            col+=vec3(.01,.092,.097)*glow*(1.-smoothstep(.36,.88,y));
            float h=max(.1,u.y);
            vec2 p=vec2(u.x*aspect,1.)/h;
            p.y*=2.35;
            p+=.23*vec2(wave(.63*p+t*.013),wave(.87*p-t*.014));
            float l=lace(p*.63);
            float sw=wave(p*.83-t*.008);
            vec3 top=vec3(.07,.54,.65) + (.25+.75*glow)*(vec3(.52,.45,.32)*(sw+l*.86)+vec3(.1,.12,.07));
            col=mix(col,top,smoothstep(.54,1.09,u.y)*.91);
            col+=vec3(.24,.18,.08)*glow*smoothstep(.82,1.01,u.y);
            gl_FragColor=vec4(col,1.);
        }`, {depthWrite:false})).renderOrder=100;

    const floorGeo=new T.PlaneGeometry(70,37,150,95);
    floorGeo.rotateX(-Math.PI/2);
    floorGeo.translate(0,0,-11);
    mesh(floorGeo,material(water+`
        varying vec3 wp;
        void main(){
            wp=position;
            wp.y=sandLevel(wp.xz);
            gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
        }`, water+`
        varying vec3 wp;
        void main(){
            vec2 p=wp.xz;
            float n=wave(p*.099);
            float ripple=p.y*12.+p.x*2.1+13.*n+1.35*sin(p.x*1.3+p.y);
            float r=sin(ripple)+.26*sin(ripple*2.);
            float slope=normalize(cross(dFdx(wp),dFdy(wp))).z;
            float grain=texture2D(atlas,p*.22).b-.5;
            float sun=clamp(.93-abs(p.x+1.)*.055+.28*(n-.48)+slope*.32,.13,1.);
            vec3 tint=mix(vec3(.07,.27,.39),vec3(.92,.81,.61),sun);
            tint+=(r*.036+grain*.214);
            tint+=vec3(.35,.39,.32)*lace(p*.164+vec2(.01*wp.y))*sun;
            float depth=max(0.,2.58-wp.z);
            tint=mix(tint,vec3(.025,.37,.49),1.-exp(-.079*depth));
            vec2 rel=(wp.xy-cameraPosition.xy)/((cameraPosition.z-wp.z)*.45);
            tint*=1.-.49*smoothstep(.39,.91,abs(rel.x/aspect)+.12*(n-.5));
            gl_FragColor=vec4(mist(wp,tint),1.);
        }`));
}

export default {
    id: 'aquarium',
    async create(canvas, ctx) {
        const { THREE:T, clock, rng }=ctx;
        const renderer = new T.WebGLRenderer({canvas,antialias:false,alpha:false});
        renderer.setPixelRatio(ctx.pixelRatio);
        const scene=new T.Scene();
        const camera=new T.PerspectiveCamera(360/Math.PI*Math.atan(.45),1,.15,75);
        camera.position.set(0,4.35,12);
        const atlas=waterMap(T,rng);
        const uniforms={atlas:{value:atlas},t:{value:0},aspect:{value:1}};
        const tier=({low:0,medium:1,high:2})[ctx.quality];
        const resources=new Set([atlas]);
        function material(vertexShader,fragmentShader,options={}) {
            const m=new T.ShaderMaterial({uniforms,vertexShader,fragmentShader,...options});
            resources.add(m);
            return m;
        }
        function mesh(g,m,count) {
            resources.add(g);
            const obj=count ? new T.InstancedMesh(g,m,count) : new T.Mesh(g,m);
            if(count) resources.add(obj);
            obj.frustumCulled=false;
            scene.add(obj);
            return obj;
        }
        const env={T,mesh,material,tier,rng,resize:[],update:[],obstacles:[]};
        sea(env);
        swimmers(env);
        reef(env);
        plants(env);
        coral(env);
        drift(env);
        await renderer.compileAsync(scene,camera);
        let handle=null, elapsed=0, last=0;
        function frame(now) {
            const dt=clamp((now-last)/1000,0,.125)*(ctx.reducedMotion?.045:1);
            last=now;
            elapsed+=dt;
            uniforms.t.value=elapsed;
            camera.position.set(.32*min(1,camera.aspect)*sin(elapsed*.092),4.35+.12*sin(elapsed*.154),12+.18*sin(elapsed*.116));
            for(const update of env.update) update(elapsed,dt);
            renderer.render(scene,camera);
            handle=clock.requestFrame(frame);
        }
        function stop() {
            if(handle!==null) clock.cancelFrame(handle);
            handle=null;
        }
        return {
            start(){
                if(handle===null) {
                    last=clock.now();
                    handle=clock.requestFrame(frame);
                }
            },
            stop,
            resize(w,h){
                renderer.setSize(w,h,false);
                camera.aspect=w/h;
                uniforms.aspect.value=camera.aspect;
                camera.updateProjectionMatrix();
                for(const f of env.resize) f(camera.aspect);
            },
            dispose(){
                stop();
                scene.clear();
                for(const item of resources) item.dispose();
                resources.clear();
                env.resize.length=env.update.length=env.obstacles.length=0;
                renderer.dispose();
            }
        };
    }
};

// Parametric patches. The same topology works for a body of revolution,
// a thin fin web, and curved reef leaves.
class Surface {
    constructor() {
        this.points=[];
        this.data=[];
        this.indices=[];
    }
    patch(nx, ny, point, reverse=false) {
        const start=this.points.length/3;
        for(let j=0;j<=ny;j++) for(let i=0;i<=nx;i++) {
            const [x,y,z,a,b,c,d]=point(i/nx,j/ny,i,j);
            this.points.push(x,y,z);
            this.data.push(a,b,c,d);
            if(i && j) {
                const v=start+j*(nx+1)+i, w=v-nx-2;
                if(reverse) this.indices.push(w,v,w+1,w,v-1,v);
                else this.indices.push(w,w+1,v,w,v,v-1);
            }
        }
    }
    build(T) {
        const geom=new T.BufferGeometry();
        geom.setAttribute('position',new T.Float32BufferAttribute(this.points,3));
        geom.setAttribute('detail',new T.Float32BufferAttribute(this.data,4));
        geom.setIndex(this.indices);
        this.points=this.data=this.indices=null;
        geom.computeVertexNormals();
        return geom;
    }
}

// Peduncle to lips: x, dorsal and ventral contours and half breadth.
const shapes=[
    [
        [-.5,.04,-.04,.014],[-.4,.078,-.083,.039],[-.31,.175,-.17,.068],
        [-.23,.257,-.239,.102],[-.13,.312,-.29,.127],[0,.328,-.313,.144],
        [.12,.294,-.286,.14],[.22,.229,-.241,.119],[.31,.15,-.174,.093],
        [.39,.054,-.107,.061],[.46,-.003,-.076,.037],[.505,-.023,-.058,.021],
        [.52,-.033,-.052,.004]
    ],[
        [-.5,.037,-.037,.016],[-.4,.057,-.049,.037],[-.31,.089,-.078,.058],
        [-.19,.14,-.116,.087],[-.04,.173,-.15,.11],[.09,.18,-.17,.119],
        [.21,.158,-.158,.107],[.33,.118,-.122,.084],[.42,.066,-.069,.051],
        [.49,.02,-.031,.024],[.51,.011,-.01,.004]
    ],[
        [-.5,.025,-.025,.009],[-.4,.038,-.043,.023],[-.22,.077,-.063,.043],
        [-.02,.109,-.096,.061],[.16,.117,-.111,.068],[.29,.095,-.092,.06],
        [.4,.062,-.051,.034],[.504,.006,-.006,.005]
    ]
];

function fishGeometry(T,kind,quality) {
    const s=new Surface(), profile=shapes[kind];
    const rings=[16,12,8][kind]+quality*2;
    s.patch(profile.length-1,rings,(u,v,i)=>{
        const [x,h,l,w]=profile[i];
        return [x,(h+l+(h-l)*cos(v*TAU))*.5,w*sin(v*TAU),0,u,v,0];
    });
    // Rays of the caudal fin join the caudal peduncle at the body.
    s.patch(5,kind===2?8:16,(u,v)=>{
        const a=2*v-1;
        const x=[-.815+.093*a*a,-.677-.245*pow(abs(a),3.4),-.627-.16*a*a][kind];
        return [-.426+(x+.426)*u, a*(.024+[.161,.247,.14][kind]*u),.008*sin(v*28)*u,1,u,v,0];
    });
    function web(part,top,bottom,n=10,m=3) {
        s.patch(n,m,(u,v)=>{
            const [x,y,z=0]=top(u), [a,b,c=0]=bottom(u);
            return [x+v*(a-x),y+v*(b-y),z+v*(c-z),part,u,v,0];
        });
    }
    if(kind===0) {
        const crown=[
            [.18,.22,.233],[.1,.231,.357],[.02,.226,.473],[-.076,.215,.569],
            [-.17,.19,.64],[-.27,.132,.677],[-.36,.298,.691],[-.43,.451,.692],
            [-.51,.532,.678],[-.57,.562,.661],[-.62,.569,.645],[-.72,.554,.615],
            [-.83,.51,.559],[-.94,.468,.5],[-1.08,.437,.451],[-1.22,.435,.437]
        ];
        s.patch(crown.length-1,4,(u,v,i)=>{
            const [x,l,h]=crown[i];
            return [x,l+v*(h-l),0,2,u,v,0];
        });
        web(3,u=>[.16-.55*u,-.23+.17*u-.053*sin(Math.PI*u)],
              u=>[.16-.72*u,-.235-.22*sin(3.14*u)+.092*u]);
    } else {
        const f=kind===1?1:.66;
        web(2,u=>[.18-.58*u,f*(.12+.039*sin(5*u)-.068*u)],
              u=>[.19-.67*u,f*(.138+.178*pow(max(0,sin(Math.PI*u)),.65)-.045*u+.011*sin(41*u))]);
        web(3,u=>[-.04-.32*u,f*(-.115+.065*u)],
              u=>[-.04-.39*u,f*(-.127-.092*sqrt(u)+.092*u)]);
    }
    for(const side of [-1,1]) {
        const w=[.138,.112,.065][kind],h=profile[floor(profile.length*.5)][2];
        web(5,u=>[.172+.018*u,h*(.11+.24*u),w*side*.86],
              u=>[-.122+.07*u-.06*sin(u*3.14),h*(-.13+.56*u),w*side*(1.53+.44*sin(u*3.14))],6,4);
        web(6,u=>[.13-.082*u,h*.86,side*w*.27],
              u=>[-.125-.074*u,h*(1.27+.28*u),side*w*.77],2,3);
    }
    return s.build(T);
}

const swimVertex=`
    uniform float t;
    attribute vec4 detail;
    attribute vec4 motion;
    varying vec3 local, wp, norm, part;
    varying float morph;
    void main(){
        part=detail.xyz;
        local=position;
        morph=motion.z;
        vec3 p=position;
        float behind=max(0.,.24-p.x);
        float beat=t*motion.y+motion.x+.23*sin(t*2.07+motion.x);
        float phase=beat+4.6*p.x;
        float flex=.174*behind*behind/(1.+.9*max(0.,behind-.84));
        p.z+=flex*(sin(phase)-motion.w*3.8)-.009*sin(beat+1.);
        if(detail.x==2.) {
            p.y*=1.+(motion.z-.5)*.34*smoothstep(.2,.6,p.y);
        }
        p.x+=flex*.16*sin(phase)*sin(phase);
        if(detail.x==5.) {
            p.z+=sign(position.z)*.05*detail.z*sin(beat*.77);
            p.y+=.04*detail.z*cos(beat*.77);
        }
        if(detail.x==2.) {
            float sway=mix(detail.z,1.,smoothstep(.29,.58,detail.y));
            p.y+=.056*detail.y*sway*sin(t*2.6+motion.x-5.*detail.y);
        }
        vec3 n=normal;
        n.x-=n.z*(flex*4.6*cos(phase)-.38*behind*sin(phase));
        norm=mat3(instanceMatrix)*n;
        wp=(instanceMatrix*vec4(p,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
    }
`;

const fishPaint=water+`
    varying vec3 local, wp, norm, part;
    varying float morph;
    float ink(float d,float w) {
        float aa=max(.001,fwidth(d)*.57);
        return 1.-smoothstep(w-aa,w+aa,abs(d));
    }
    void main(){
        vec3 n=normalize(norm);
        vec3 toEye=normalize(cameraPosition-wp);
        if(dot(n,toEye)<0.) n=-n;
        float x=local.x,y=local.y,u=part.y,v=part.z;
        float side=max(0.,dot(n,toEye));
        float light=dot(n,normalize(vec3(-.32,.88,.38)));
        vec3 cream=vec3(1.,.956,.80);
        vec3 blue=vec3(.035,.046,.135);
        vec3 sun=vec3(1.,.601+.152*morph,.043+.071*morph);
        vec3 sky=vec3(.14,.95,1.);
        vec3 color;
        float shine=0.;
        float fin=floor(part.x+.5);
        #if SPECIES == 0
            vec2 eye=vec2(.314,.025);
            float radius=.043;
            float arc=x-.216+.32*y+.68*y*y;
            float band=x+.119-.37*y+.87*y*y;
            color=mix(cream,sun,.93*(1.-smoothstep(-.18,-.09,band)));
            color=mix(color,blue,ink(band,.099+.048*y));
            color=mix(color,blue,ink(arc-.044,.088+y*.069));
            color=mix(color,vec3(.13,.42,.61),ink(arc+.048,.006)*.75);
            color=mix(color,vec3(.18,.51,.72),ink(band-.053,.005)*.52);
            if(fin==1.) {
                color=mix(sun,cream,smoothstep(.78,1.,u));
                color=mix(color,blue,ink(u-.842,.024)*.69);
            }
            if(fin==0.) color=mix(color,sun,smoothstep(.432,.503,x));
            if(fin==2.) {
                float curve=y+.87*max(0.,-x-.13)*max(0.,-x-.13);
                vec3 silk=mix(cream,vec3(.43,.91,1.),.55*v*v);
                color=mix(color,silk,smoothstep(.347,.438,curve+.25*abs(x+.07)));
                float plume=x+.066+1.16*(y-.34);
                float taper=1.-smoothstep(.32,.62,curve);
                color=mix(color,blue,ink(plume,.088*taper)*smoothstep(.326,.384,y)*min(1.,taper*4.));
                color=mix(color,sun,.69*smoothstep(.89,1.,v));
            }
            if(fin==5.) color=mix(vec3(.64,.31,.071),vec3(1.,.9,.44),v);
            if(fin==3.) color=mix(color,blue,smoothstep(.86,1.,v)*.81);
            if(fin==6.) color=blue;
        #elif SPECIES == 1
            vec2 eye=vec2(.338,.036);
            float radius=.038;
            vec3 coral=mix(vec3(1.,.28,.061),vec3(1.,.09,.265),morph*.87);
            color=mix(vec3(1.,.72,.45),coral,smoothstep(-.14,.03,y));
            color=mix(color,vec3(1.,.58,.035),smoothstep(.015,.15,y+.05*sin(7.*x)));
            color=mix(color,vec3(.95,.093,.29),smoothstep(.19,.46,-x));
            color=mix(color,vec3(.57,.54,1.),ink(y-(x-.34)*.54+.015,.011)*smoothstep(.14,.26,x));
            if(fin>.5){
                float edge=fin==1.?abs(2.*v-1.):v;
                color=mix(vec3(.94,.09,.32),vec3(1.,.64,.084),edge*edge);
                if(fin==5.) color=vec3(1.,.58,.22);
                color=mix(color,cream,smoothstep(.91,1.,edge)*.81);
            }
        #else
            vec2 eye=vec2(.348,.019);
            float radius=.03;
            float stripe=y-.02+.063*x*x;
            color=mix(vec3(.68,.85,.98),vec3(.044,.14,.43),smoothstep(-.089,-.012,y));
            color=mix(color,vec3(.99,.166,.18),smoothstep(.07,.18,-x)*smoothstep(-.002,.032,-y));
            color=mix(color,sky,ink(stripe,.018));
            shine=ink(stripe,.013)*.32;
            if(fin>.5) color=fin==1.?mix(vec3(.14,.46,.78),sun,smoothstep(.21,.5,abs(v-.5))):vec3(.11,.62,.82);
        #endif
        if(fin<.5){
            vec2 tile=vec2(x*26.+y*7.,y*35.);
            tile.x+=.5*floor(tile.y);
            float scales=1.-smoothstep(.28,.49,length(fract(tile)-.5));
            color+=.071*(scales-.45)*(1.-smoothstep(.14,.24,x))*(1.-smoothstep(.39,.9,fwidth(tile.y)));
            float gill=x-eye.x+.124-2.3*y*y+.27*y;
            color*=1.-.26*ink(gill,.006)*ink(y+.009,.108);
            color*=1.-.6*ink(y+.19*(x-.5)-eye.y+.067,.005)*smoothstep(.423,.49,x);
        } else {
            float rib=(fin==1.?v:u)*(fin==2.?192.:96.);
            color*=.91+.07*cos(rib);
            light=.34+.22*n.y;
        }
        vec3 lit=color*(vec3(.72,.79,.9)+vec3(.43,.385,.28)*light);
        lit+=vec3(.35,.67,.82)*pow(1.-side,3.)*.4;
        float spec=max(0.,dot(n,normalize(toEye+vec3(-.4,.94,.1))));
        lit+=vec3(.7,.93,1.)*(.37*pow(spec,28.)+shine);
        float spots=lace((wp.xz+.46*wp.y)*.22);
        lit+=max(.0,light)*vec3(.24,.32,.25)*spots;
        lit*=vec3(.903,.93,.955)+vec3(.173,.146,.098)*spots;
        if(fin==0.){
            vec2 e=(vec2(x,y)-eye)/radius;
            float r=length(e);
            lit=mix(lit,blue,ink(r,1.22));
            lit=mix(lit,mix(sun,cream,.46+.24*e.y),ink(r,1.02));
            lit=mix(lit,vec3(.016,.027,.07),ink(r,.741));
            lit=mix(lit,vec3(1.),ink(length(e-vec2(.19,.32)),.23));
        }
        #if SPECIES == 3
            float glitter=pow(max(0.,spec),4.);
            vec3 silver=mix(vec3(.015,.17,.265),vec3(.11,.35,.485),smoothstep(-.03,.076,-y));
            lit=silver+vec3(.53,.85,.94)*glitter*.76;
            if(fin>.5) lit*=.66;
        #endif
        gl_FragColor=vec4(mist(wp,lit),1.);
    }`;


// Each shoal follows a slow circuit. Its members stagger along that
// circuit, pursuing nearby neighbours with predictive separation.
function swimmers(env) {
    const {T,mesh,material,tier,rng}=env;
    const V=T.Vector3;
    const shoals=[], all=[];
    function shoal(kind,count,length,y,z,pace,start,spread) {
        const geo=fishGeometry(T,min(kind,2),kind===3?0:tier);
        const mat=material(swimVertex,fishPaint,{side:T.DoubleSide,defines:{SPECIES:kind}});
        const obj=mesh(geo,mat,count);
        obj.instanceMatrix.setUsage(T.DynamicDrawUsage);
        const school={kind,y,z,pace,start,spread,obj,members:[],length};
        const motion=[];
        for(let i=0;i<count;i++) {
            const angle=i*2.4+rng()*.72, radius=.45+.6*rng();
            const scale=length*(.83+rng()*.29);
            const fish={
                index:i,school,scale,phase:rng()*TAU,
                lastPosition:new V(), lastForward:new V(), lastBank:0,
                lag: (i/(count-1)-.5)*spread + (rng()-.5)*.43,
                height:sin(angle)*radius, depth:cos(angle)*radius,
                p:new V(), v:new V(), aim:new V(), forward:new V(), bank:0
            };
            motion.push(fish.phase,(5.3+1.5*rng())/sqrt(length),rng(),0);
            school.members.push(fish);
            all.push(fish);
        }
        school.motion=new T.InstancedBufferAttribute(new Float32Array(motion),4);
        school.motion.setUsage(T.DynamicDrawUsage);
        geo.setAttribute('motion',school.motion);
        shoals.push(school);
    }
    const sign=rng()<.5?1:-1;
    shoal(0,4+tier,1.18,4.46,.31,.94,-.57+rng()*.25,7.2);
    shoal(1,7+2*tier,.842,6.43,-.52,1.31,2.83+rng()*.29,7.25);
    shoal(2,12+4*tier,.532,2.49,.25,1.147,.05+rng()*.26,6.45);
    shoal(3,16+5*tier,.532,5.84,-6.04,.98,-2.19+rng()*.44,10.1);
    const up=new V(0,1,0), pos=new V(), course=new V(), gap=new V(), steer=new V();
    const axis=new V(), lift=new V(), transform=new T.Matrix4();
    let span, scale, tick=0;
    function guide(f,t,p) {
        const s=f.school;
        const r=s.reach;
        const cruise=t*s.pace+.48*sin(t*.43+s.kind);
        const phase=s.start+(cruise*sqrt(scale)+f.lag*scale*min(1,.56+.07*r))/r;
        const a=phase-.138*sin(2*phase);
        const turn=sin(a);
        const near=cos(a);
        const beat=t*.21+s.kind*1.42;
        const swell=sin(beat)*.7+.37*sin(a*2+beat*.58)-.28*sin(.45*t+f.lag*.46);
        const h=s.y+swell+f.height*(s.kind===2?.72:s.kind===3?.81:1.06);
        const deep=s.z+near*(s.kind===0?2.05:1.88)*scale+f.depth*.8*scale+.26*sin(beat*1.3);
        const x=turn*r*(1.-.076*deep)+.29*scale*sin(t*.31+s.kind+f.phase*.27);
        p.set(x*sign,h+.17*sin(t*.61+f.phase),deep+.18*sin(t*.51+f.phase));
    }
    env.resize.push(aspect=>{
        const previous=span, oldScale=scale;
        span=5.4*aspect;
        scale=clamp(sqrt(aspect/1.75),.56,1.15);
        for(const s of shoals) {
            s.reach=max(.45,span*[.626,.718,.582,.729][s.kind]);
            for(const f of s.members) {
                if(previous) {
                    f.p.x*=span/previous;
                    f.lastPosition.x*=span/previous;
                    f.v.x*=scale/oldScale;
                    continue;
                }
                guide(f,-1,f.p);
                guide(f,-.85,f.v);
                f.v.sub(f.p).multiplyScalar(1/.15);
                f.forward.copy(f.v);
                f.forward.y=clamp(f.v.y,-.35*f.v.length(),.35*f.v.length());
                f.forward.normalize();
            }
        }
        if(!previous) {
            for(let i=-59;i<=0;i++) simulate(i/60,1/60);
        }
    });
    function simulate(t,dt) {
        for(const f of all) {
            guide(f,t,pos);
            guide(f,t+.25,course);
            const s=f.school;
            course.sub(pos).multiplyScalar(4);
            steer.subVectors(pos,f.p).multiplyScalar(.88).add(course);
            let neighbours=0;
            const mean=axis.set(0,0,0), center=lift.set(0,0,0);
            for(const other of all) {
                if(f===other) continue;
                gap.subVectors(f.p,other.p);
                const d=gap.lengthSq();
                if(d>8*scale*scale) continue;
                if(s===other.school) {
                    center.add(other.p);
                    mean.add(other.v);
                    neighbours++;
                }
                const clearance=(f.scale+other.scale)*scale*(s.kind===0?.76:.664);
                gap.addScaledVector(f.v,.34).addScaledVector(other.v,-.34);
                // Flatten the separation zone slightly along the line of
                // sight. Leave room for spreading fins and turning tails.
                gap.x+=gap.z*f.p.x*.065;
                gap.y+=gap.z*(f.p.y-4.35)*.065;
                gap.z*=s.kind===0?.39:.65;
                const dist=gap.length();
                if(dist<clearance) {
                    gap.z*=.57;
                    steer.addScaledVector(gap,2.47*(clearance-dist)/max(.01,dist));
                }
            }
            if(neighbours>0) {
                center.multiplyScalar(1/neighbours).sub(f.p);
                mean.multiplyScalar(1/neighbours).sub(f.v);
                steer.addScaledVector(center,.079).addScaledVector(mean,.64);
            }
            // Look ahead before turning near the glass or a reef.
            pos.copy(f.p).addScaledVector(f.v,.69);
            const size=f.scale*scale;
            const edge=max(.6,span*(1-pos.z/12)-size*.83-.24);
            const ledge=span*(1-pos.z/12)*.47;
            const pressure=max(0,abs(pos.x)-ledge);
            if(s.kind===2) {
                const avoid=pressure*max(0,3.53-pos.y);
                steer.x-=Math.sign(pos.x)*.86*avoid;
            }
            steer.y+=min(1,pressure*1.2)*max(0.,3.13+.52*size-pos.y)*1.52;
            steer.x+=2.3*(clamp(pos.x,-edge,edge)-pos.x);
            steer.y+=2*(clamp(pos.y,.92+size*.62,8.24)-pos.y);
            steer.z+=2.3*(clamp(pos.z,s.kind===3?-9.34:-4.9,3.88-size*.5)-pos.z);
            for(const rock of env.obstacles) {
                gap.subVectors(pos,rock.p);
                const length=gap.length(), limit=rock.r+.8*size;
                if(length<limit) steer.addScaledVector(gap,3*(limit-length)/max(.01,length));
            }
            f.aim.copy(steer).clampLength(0,s.pace*1.53);
        }
        for(const f of all) {
            f.lastPosition.copy(f.p);
            f.lastForward.copy(f.forward);
            f.lastBank=f.bank;
            f.v.lerp(f.aim,1-exp(-dt*3.3));
            f.p.addScaledVector(f.v,dt);
            course.copy(f.v);
            course.y=clamp(course.y,-.42,.42);
            const speed=course.length();
            course.y=clamp(course.y,-speed*.41,speed*.41);
            course.normalize();
            const turn=f.forward.z*course.x-f.forward.x*course.z;
            f.bank+=(clamp(turn,-.26,.26)-f.bank)*(1-exp(-dt*3));
            if(speed>.045) {
                const yaw=Math.atan2(turn,f.forward.x*course.x+f.forward.z*course.z);
                const delta=clamp(yaw*(1-exp(-4.3*dt)),-1.57*dt,1.57*dt);
                const pitch=f.forward.y+(course.y-f.forward.y)*(1-exp(-3.5*dt));
                f.forward.applyAxisAngle(up,delta);
                f.forward.y=pitch;
                f.forward.normalize();
            }
        }
    }
    // Blurred silhouettes projected onto the rippled sand.
    const count=all.length-shoals[3].members.length;
    const shadows=mesh(new T.PlaneGeometry(2,2,9,6),material(water+`
        varying vec2 point;
        varying float intensity;
        void main(){
            vec3 p=instanceMatrix[3].xyz;
            float size=length(instanceMatrix[0].xyz);
            vec2 dir=normalize(instanceMatrix[0].xz);
            point=position.xy;
            float h=max(0.,p.y);
            p.xz+=h*vec2(.137,-.069);
            p.xz+=dir*point.x*(size+.117*h)+vec2(-dir.y,dir.x)*point.y*(size*.43+.13*h);
            intensity=(1.-haze(p))*(.048+.34*size/(h+.3));
            p.y=sandLevel(p.xz)+.048;
            gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        }`,`
        varying vec2 point;
        varying float intensity;
        void main(){
            float a=1.-smoothstep(.0,1.,dot(point,point));
            gl_FragColor=vec4(.012,.062,.16,a*a*intensity);
        }`,{transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true}),count);
    shadows.renderOrder=2;
    // Fixed simulation ticks keep the school on the same course at all
    // display rates. Interpolation also lets reduced motion glide smoothly.
    env.update.push(t=>{
        const target=t*60;
        while(tick<target-1e-8) simulate(++tick/60,1/60);
        const blend=clamp(1+target-tick,0,1);
        let index=0;
        for(const s of shoals) {
            for(const f of s.members) {
                const bank=f.lastBank+(f.bank-f.lastBank)*blend;
                s.motion.setW(f.index,bank);
                course.lerpVectors(f.lastForward,f.forward,blend).normalize();
                axis.crossVectors(course,up).normalize();
                lift.crossVectors(axis,course).addScaledVector(axis,bank+.04*sin(t+f.phase)).normalize();
                axis.crossVectors(course,lift);
                transform.makeBasis(course,lift,axis);
                transform.scale(pos.setScalar(f.scale*scale));
                transform.setPosition(pos.lerpVectors(f.lastPosition,f.p,blend));
                s.obj.setMatrixAt(f.index,transform);
                if(s.kind!==3) shadows.setMatrixAt(index++,transform);
            }
            s.motion.needsUpdate=true;
            s.obj.instanceMatrix.needsUpdate=true;
        }
        shadows.instanceMatrix.needsUpdate=true;
    });
}

// Each reef has a lateral position in the frame and a local coordinate
// system. Only its footprint shrinks on narrow screens.
const gardenVertex = water+`
    attribute vec4 detail;
    varying vec3 wp, N;
    varying vec4 surface;
    float breadth() { return clamp(aspect*.53+.095,.31,1.15); }
    void main(){
        surface=detail;
        wp=position;
        wp.x=position.x*breadth()+detail.x*aspect;
        N=normal;
        N.x/=breadth();
        #ifdef STONE
            if(detail.w>.0) wp.y+=sandLevel(vec2(detail.x*aspect,detail.w-12.));
        #endif
        #ifdef BLADE
            float flow=sin(wp.y*1.4+wp.x*.73+t*1.1+wp.z*.61);
            wp.x+=breadth()*detail.z*(.22*flow+.18*sin(t*.63+wp.z*.42+wp.y));
            wp.z+=.18*detail.z*cos(wp.x+wp.y*1.15+t*.82);
            N.x+=.3*flow*detail.z;
        #endif
        #ifdef SHADOW
            wp.y=sandLevel(wp.xz)+.014;
        #endif
        gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);
    }
`;
const gardenFragment=water+`
    varying vec3 wp, N;
    varying vec4 surface;
    void main(){
        vec3 diffuse;
        vec3 n=normalize(N);
        vec3 view=normalize(cameraPosition-wp);
        if(dot(n,view)<0.) n=-n;
        vec3 light=normalize(vec3(-.28,.92,.18));
        vec2 uv=wp.xz+wp.y*vec2(.39,.21);
        float sun=lace(uv*.16);
        #ifdef STONE
            vec2 v=wp.xy+.24*wp.z;
            vec4 tile=texture2D(atlas,v*.51);
            vec4 freckles=texture2D(atlas,(v*.32+wp.zy)*.19);
            float s=wave(.3*uv);
            vec3 facet=normalize(cross(dFdx(wp),dFdy(wp)));
            n=normalize(.54*n+.46*facet);
            float lit=max(0.,dot(light,n));
            float c=surface.y;
            vec3 rock=mix(vec3(.061,.053,.137),vec3(.136,.212,.276),c);
            float cover=smoothstep(.51,.81,n.y*.49+tile.g*.54+s*.43-.16);
            vec3 crust=mix(vec3(.081,.312,.26),vec3(.48,.355,.274),c);
            rock=mix(rock,crust,cover);
            float band=smoothstep(.08,.28,abs(tile.g-.5));
            float fleck=smoothstep(.66,.76,tile.g);
            rock+=.047*band+.051*(tile.b-.5)+.016*freckles.b;
            rock+=fleck*vec3(.13,.09,.04);
            diffuse=rock*(.71+.78*lit)*(.58+surface.z*.42);
            diffuse+=vec3(.07,.178,.211)*lit*lit*(.56+sun*1.61);
            diffuse+=vec3(.04,.18,.27)*pow(1.-max(0.,dot(n,view)),3.)*lit;
            diffuse*=.62+.38*smoothstep(.0,.63,wp.y);
        #endif
        #ifdef CORAL
            float seed=surface.y;
            float growth=surface.z;
            float tip=surface.w;
            vec3 dark=vec3(.206,.045,.194);
            vec3 pink=vec3(1.,.16,.305);
            vec3 amber=vec3(1.,.52,.068);
            vec3 purple=vec3(.622,.266,.943);
            vec3 mid=mix(pink,amber,smoothstep(.08,.34,seed));
            mid=mix(mid,purple,smoothstep(.39,.64,seed));
            vec3 fire=mix(vec3(1.,.72,.29),vec3(.28,.932,.965),smoothstep(.51,.75,seed));
            float shine=max(0.,dot(n,light));
            float speck=texture2D(atlas,wp.xy*.193).b;
            float lightness=.32+.42*shine+.48*growth+.14*speck;
            diffuse=mix(dark,mid,.34+.66*growth)*lightness;
            diffuse+=vec3(.24,.17,.21)*sun*shine;
            diffuse=mix(diffuse,fire,max(0.,tip));
            diffuse=mix(diffuse,vec3(.12,.019,.11),clamp(-1.5*tip,0.,1.));
            diffuse*=.48+.52*smoothstep(.01,.74,wp.y);
        #endif
        #ifdef BLADE
            float leaf=floor(surface.w);
            float age=fract(surface.w);
            float u=abs(surface.y);
            float edge=smoothstep(.74,1.,u);
            float thin=1.-smoothstep(.0,.116,u);
            float shine=abs(dot(n,light));
            float glow=pow(max(0.,age),1.7);
            float mixLeaf=clamp(.32+.46*age+.33*shine-.22*u,0.,1.);
            vec3 base=vec3(.012,.073,.15);
            vec3 tip=vec3(.06,.698,.423);
            if(leaf==1.) tip=vec3(.641,.84,.154);
            if(leaf==2.) tip=vec3(.091,.786,.632);
            if(leaf==3.) {base=vec3(.126,.054,.171); tip=vec3(.91,.281,.202);}
            if(leaf==4.) {base=vec3(.03,.07,.147); tip=vec3(.058,.379,.318);}
            diffuse=mix(base,tip,pow(mixLeaf,1.65)*(.51+.49*age));
            diffuse+=tip*(edge*.33+thin*.23)*(.36+age*.74);
            diffuse+=vec3(.25,.31,.19)*sun*(.38+shine*.62)*age;
            diffuse+=vec3(.22,.29,.12)*glow*shine*shine;
            diffuse*=.64+.36*smoothstep(.12,1.,wp.y);
        #endif
        #ifdef SHADOW
            vec2 q=surface.yz;
            float alpha=(1.-smoothstep(.12,1.,dot(q,q)))*surface.w;
            gl_FragColor=vec4(.026,.073,.146,alpha*(1.-haze(wp)));
            return;
        #endif
        // Silt close to the bottom softens distant contact edges.
        float silt=(1.-smoothstep(-.36,1.61,wp.y))*smoothstep(3.,11.,-wp.z);
        gl_FragColor=vec4(mist(wp,mix(diffuse,vec3(.047,.37,.49),silt)),1.);
    }
`;

function reef(env) {
    const {T,rng,mesh,material,tier}=env;
    const stone=new Surface(), shade=new Surface();
    const anchors=[];
    const rand=(lo,hi)=>lo+(hi-lo)*rng();
    function boulder(anchor,x,y,z,w,h,d,shadeValue,small=false) {
        const sides=small?6:12+tier*2;
        const layers=small?4:7;
        const seed=rng()*TAU, tilt=rand(-.36,.36);
        stone.patch(sides,layers,(u,v)=>{
            const a=u*TAU;
            const angle=a+seed+v*.24;
            const uneven=.94+.082*sin(3*a+seed+v)+.092*sin(5*a+seed-v*5)+.045*sin(8*a-11*v);
            const r=pow(max(0,sin(Math.PI*v)),small?.69:.64)*uneven;
            const dy=.5-.5*cos(v*Math.PI);
            const sx=cos(angle)*r, sz=sin(angle)*r;
            const sy=dy+.045*r*sin(3*a+seed)+sx*tilt*.31+.028*r*sin(7*a-9*v);
            return [x+w*(sx+(dy-.4)*tilt),y+h*sy,z+d*sz,anchor,shadeValue,dy,small?12+z:0];
        });
        if(z>-9 && y<.52) {
            const m=w<.4?1:6;
            shade.patch(m,m,(u,v)=>[x+(u-.46)*w*3.65,0,z+(v-.5)*d*3.51,
                anchor,2*u-1,2*v-1,.65]);
        }
        if(!small && z>-6 && w>.45) {
            const obstacle={p:new T.Vector3(), r:0};
            anchors.push({anchor,x,y,z,w,h,d,obstacle});
            env.obstacles.push(obstacle);
        }
    }
    env.resize.unshift(aspect=>{
        const scale=clamp(aspect*.53+.095,.31,1.15);
        for(const a of anchors) {
            a.obstacle.p.set(a.anchor*aspect+a.x*scale,a.y+a.h*.46,a.z);
            a.obstacle.r=max(a.d,a.w*scale,.52*a.h);
        }
    });

    // Far, drowned pinnacles. Leave a channel under the brightest shafts.
    for(let i=-9;i<=9;i++) {
        const x=i*.126+rand(-.04,.04);
        const z=rand(-21,-13);
        const h=rand(1.81,4.89)+pow(abs(x),1.3)*rand(3.,8.3);
        const anchor=x*.45*(12-z);
        boulder(anchor,0,-1,z,rand(2.1,4.4),h,rand(1.4,2.5),.03);
        for(let j=0;j<3;j++) boulder(anchor,rand(-3,3),-.8,z+1,rand(.64,1.78),rand(.35,1.16)*h,1.3,.07);
    }
    for(const side of [-1,1]) {
        const left=side<0;
        // reef wall, broken shelves, a nearer outcrop and beach
        for(const [x,z,w,h] of [
            [.94,-8.7,4.9,left?6.35:5.27],
            [.69,-9.8,2.5,left?2.8:3.86],
            [.52,-6.7,2.15,left?1.61:1.26],
            [.96,-4.2,3.1,left?3.56:4.88],
            [.76,-3.5,1.61,left?1.98:2.67],
            [.98,.4,2.12,left?2.36:1.81],
            [.79,.7,1.11,left?1.04:.89],
            [.99,3.4,1.59,left?1.38:1.22],
        ]) {
            const anchor=side*x*.45*(12-z);
            boulder(anchor,0,-.47,z,w,h+.47,w*.67,rand(.12,.8));
            for(let j=0;j<7;j++) {
                const a=rand(0,TAU);
                const r=rand(.22,.49);
                const dh=h*(.82-.33*sin(a));
                boulder(anchor,cos(a)*w*.85,-.49,z+sin(a)*w*.6,w*r,rand(.44,1.02)*dh+.49,w*r*.78,rand(.02,.96));
            }
        }
        for(let i=0;i<140+tier*30;i++) {
            const z=rand(-5,3.95);
            const offset=rand(.46,1);
            const anchor=side*offset*.45*(12-z);
            const r=rand(.016,.075)+pow(offset,4)*pow(rng(),2.)*.45;
            boulder(anchor,0,-r*.46,z,r,rand(.82,1.63)*r,r*.9,rand(.17,.97),true);
        }
    }
    mesh(stone.build(T),material(gardenVertex,gardenFragment,{defines:{STONE:1},side:T.DoubleSide}));
    mesh(shade.build(T),material(gardenVertex,gardenFragment,{defines:{SHADOW:1},transparent:true,
        side:T.DoubleSide,forceSinglePass:true,depthWrite:false})).renderOrder=1;
}

function plants(env) {
    const {T,rng,tier,material,mesh}=env;
    const leaves=new Surface();
    const rand=(lo,hi)=>lo+rng()*(hi-lo);
    function grass(at,z,y,h,w,num,tint,spread=1) {
        const anchor=at*(12-z)*.45;
        for(let i=0;i<num;i++) {
            const a=rng()*TAU, phase=rng()*TAU;
            const x=rand(-.38,.38)*spread, depth=z+rand(-.37,.37)*spread;
            const reach=rand(.26,.84)*h*spread;
            const height=h*rand(.38,1.17), width=w*rand(.66,1.25);
            const twist=rand(-2,2);
            const type=rng()<.82?tint:(tint===3?3:2);
            const steps=h>2.2?14+tier*3:6+tier;
            leaves.patch(2,steps,(u,v)=>{
                const side=(2*u-1);
                const bend=reach*v*v;
                const angle=a+twist*v;
                const r=width*side*pow(max(0,sin(3.14*pow(v,.77))),.73);
                const stem=(.03+.061*h)*v*sin(6*v+phase);
                const dy=height*(v-.28*v*v*v*abs(cos(a)));
                return [
                    x+stem+cos(a)*bend+r*sin(angle),
                    y+dy-.027*h*abs(side)*sin(v*3.14),
                    depth+sin(a)*bend+r*cos(angle),
                    anchor,side,v*min(1.6,h*.45),type+.05+.94*v
                ];
            });
        }
    }
    function frond(at,z,y,h,lean,tint) {
        const anchor=at*(12-z)*.45;
        const phase=rng()*TAU;
        const trace=v=>[v*lean+(sin(v*7+phase)-sin(phase))*.22, y+h*v, z+.35*sin(v*5.45)];
        const size=h*.15;
        const num=14+tier;
        leaves.patch(1,24,(u,v)=>{
            const [x,y,z]=trace(v);
            return [x+(u-.5)*.091*(1.-.71*v),y,z,anchor,2*u-1,v,tint+.74*v];
        });
        for(let i=0;i<num;i++) {
            const a=(i+1)/(num+1), [x,y,z]=trace(a);
            const direction=(i%2?1:-1)*rand(.71,1.02);
            const len=size*rand(.65,1.42)*(.24+sin(Math.PI*pow(a,1.3)));
            const depth=rand(-.68,.68);
            const turn=rand(-1.55,1.55);
            leaves.patch(2,6+tier,(u,v)=>{
                const edge=u*2-1;
                const breadth=edge*len*.162*pow(sin(3.14*v),.75);
                const dx=direction*len*pow(v,1.26);
                const dy=len*v*(.97-.49*v+.16*sin(v*4.1+i));
                return [x+dx-.49*breadth*direction,y+dy+breadth*cos(v*turn),
                    z+depth*len*v-abs(breadth)*.49+breadth*sin(v*turn),
                    anchor,edge,a+v*.24,tint+.13+.46*v+.39*a];
            });
        }
    }
    for(const s of [-1,1]) {
        const left=s<0;
        for(let i=0;i<5;i++) {
            grass(s*rand(.36,1.13),rand(-13,-9),.12,rand(3.4,8.2),.17,8,4,.62);
        }
        frond(s*.83,-6.41,.4,left?8.25:6.42,-s*1.2,4);
        frond(s*.66,-7,.13,left?4.1:6.08,-s*.7,2);
        grass(s*.91,-4.4,.25,left?7.4:5.9,.18,11,2,.52);
        grass(s*.54,-5.2,-.15,2.55,.13,11,0,.62);
        grass(s*.34,-8.3,-.35,2.43,.12,13,4,.76);

        frond(s*.987,-2.17,.1,left?6.63:7.88,-s*.77,left?0:1);
        frond(s*.837,-2.77,.17,left?4.28:5.4,-s*.66,left?1:0);
        grass(s*.95,-1.56,.02,left?3.42:5.2,.127,12,0,.54);
        grass(s*.748,-1.84,-.16,3.02,.104,9,1,.62);
        grass(s*.63,-1.35,-.26,1.32,.096,12,2,.71);
        grass(s*.95,1.86,.28,left?2.83:2.3,.163,14,2,.64);
        grass(s*.83,1.52,-.11,left?1.51:1.86,.092,13,1,.68);
        grass(s*.69,1.12,-.14,1.08,.075,10,0,.58);
        grass(s*.59,.86,-.19,1.46,.063,10,1,.83);
        grass(s*.81,3.13,-.14,1.99,.14,12,3,.71);
        grass(s*.68,3.14,-.16,.92,.094,9,2,.75);
        grass(s*.96,4.16,.19,1.72,.153,14,4,.82);
    }
    mesh(leaves.build(T),material(gardenVertex,gardenFragment,{defines:{BLADE:1},side:T.DoubleSide}));
}

// Tube sponges, sea fans and small gardens of luminous polyps.
function coral(env) {
    const {T,rng,material,mesh,tier}=env;
    const reef=new Surface(), lights=new Surface();
    function polyp(anchor,x,y,z,size,hue) {
        lights.patch(1,1,(u,v)=>[x,y,z,anchor,(2*u-1)*size,(2*v-1)*size,hue]);
    }
    const rand=(lo,hi)=>lo+rng()*(hi-lo);
    function fan(at,z,y,height,lean,hue) {
        const anchor=at*(12-z)*.45;
        const barrier={p:new T.Vector3(),r:height*.55};
        env.obstacles.push(barrier);
        env.resize.unshift(aspect=>{
            barrier.p.set(anchor*aspect,y+.52*height,z);
        });
        // Curving dichotomous branches, flattened into a broad fan.
        function branch(x,y,z,len,angle,depth,width,path) {
            const bend=rand(-.41,.41), dz=rand(-.29,.29)*len;
            const tip=depth===0;
            function trace(v) {
                const a=angle+bend*v;
                return [x+sin(a)*len*v,y+cos(a)*len*v,z+dz*v];
            }
            reef.patch(3,3,(u,v)=>{
                const [a,b,c]=trace(v);
                const r=width*(1.-(tip?.69:.23)*v);
                const dx=r*(u*2-1);
                return [a+cos(angle)*dx,b-sin(angle)*dx,c+r*sin(u*Math.PI),anchor,hue,
                    path+.15*v,tip?pow(v,3):0];
            });
            if(tip) {
                const [a,b,c]=trace(1.);
                polyp(anchor,a,b,c,width*5.4,hue);
                return;
            }
            const [a,b,c]=trace(.943);
            const dir=angle*.79+bend*.45;
            branch(a,b,c,len*rand(.69,.93),dir+rand(.21,.78),depth-1,width*.78,path+.14);
            branch(a,b,c,len*rand(.67,.95),dir-rand(.21,.78),depth-1,width*.78,path+.14);
            if(depth>2 && rng()<.66) {
                const [a,b,c]=trace(.57);
                branch(a,b,c,len*.65,dir+Math.sign(angle)*1.23,depth-2,width*.57,path+.24);
            }
        }
        for(let i=-1;i<=1;i++) branch(0,y,z,height*rand(.243,.334),i*.83+lean,4,height*.031,.06);
    }
    function bed(at,z,y,h,hue,num,tubes) {
        const anchor=at*(12-z)*.45;
        for(let i=0;i<num;i++) {
            const a=rng()*TAU, r=sqrt(rng());
            const x=h*r*cos(a)*.52, d=h*r*sin(a)*.39;
            const length=rand(.51,1.15)*h*(1.-.22*r);
            const width=(tubes?.157:.061)*h*rand(.67,1.18);
            const lean=r*rand(.28,.73);
            const phase=rng()*TAU;
            const color=hue+rand(0,.17);
            if(!tubes) {
                polyp(anchor,x+cos(a)*length*lean+.124*length*sin(phase+5.3),
                      y+length,z+d+sin(a)*length*lean,width*3.4,color);
            }
            reef.patch(tubes?10:6,tubes?7:8,(u,v,i,j)=>{
                let cap=0;
                let radius=width;
                if(tubes) {
                    v=[0,.36,.63,.92,1.,.98,.94,.64][j];
                    radius*=[.62,.73,.87,1.03,1.,.81,.62,.36][j];
                    cap=[0,0,0,.23,.95,.87,-.5,-1][j];
                } else {
                    v=[0,.23,.44,.62,.76,.86,.93,.98,1][j];
                    radius*=[1.15,.89,.72,.61,.61,.78,.91,.59,0][j];
                    cap=pow(v,4);
                }
                const angle=u*TAU, flex=length*v*v*lean;
                const wobble=(tubes?.064:.124)*length*v*sin(phase+v*5.3);
                radius*=1.+.06*sin(angle*3.+phase)+.065*sin(angle*4.-phase);
                return [x+cos(a)*flex+radius*cos(angle)+wobble,
                    y+v*length-radius*lean*cos(angle-a),
                    z+d+sin(a)*flex+radius*sin(angle),anchor,color,v,cap];
            });
        }
    }
    fan(-.764,-1.36,1.11,2.27,.18,.017);
    fan(.827,-1.79,1.17,2.94,-.23,.055);
    fan(.54,-5.28,.32,2.54,-.31,.66);
    fan(-.54,-4.84,.08,1.37,.22,.64);
    fan(-.88,1.88,.58,1.47,.39,.19);
    fan(.962,2.22,.51,1.82,-.28,.34);
    for(const s of [-1,1]) {
        bed(.66*s,-1.28,-.22,s===1?1.24:1.66,s===1?.01:.39,8,true);
        bed(.742*s,.81,.26,1.11,s===1?.59:.13,10,true);
        bed(.52*s,-.41,-.24,1.17,s===1?.1:.52,19+tier*3,false);
        bed(.94*s,1.08,.74,1.,.0,23+tier*4,false);
        bed(.72*s,2.17,-.06,s===1?1.55:1.17,s===1?.42:.65,11,true);
        bed(.58*s,2.54,-.33,1.21,s===1?.08:.23,25+tier*4,false);
        bed(.84*s,3.38,.48,1.07,s===1?.1:.35,27+tier*4,false);
        bed(.75*s,3.55,.16,.72,.62,9,true);
    }
    mesh(reef.build(T),material(gardenVertex,gardenFragment,{defines:{CORAL:1},side:T.DoubleSide}));
    mesh(lights.build(T),material(water+`
        attribute vec4 detail;
        varying vec2 disc;
        varying vec3 shine;
        void main(){
            vec3 p=position;
            p.x=p.x*clamp(aspect*.53+.095,.31,1.15)+detail.x*aspect;
            disc=sign(detail.yz);
            p.xy+=detail.yz;
            p.z+=abs(detail.y)*.23;
            float pulse=.692+.143*sin(.93*t+position.y*3.1+position.x);
            shine=mix(vec3(.96,.33,.115),vec3(.063,.76,1.),smoothstep(.39,.67,detail.w))
                *(1.-haze(p))*pulse;
            gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        }`,`
        varying vec2 disc;
        varying vec3 shine;
        void main(){
            float d=dot(disc,disc);
            float body=1.-smoothstep(.0,.039,d);
            float glow=exp(-6.2*d);
            gl_FragColor=vec4(shine*(body+.34*glow)+body*vec3(.19,.21,.15),1.);
        }`,{transparent:true,depthWrite:false,blending:T.AdditiveBlending})).renderOrder=4;
}

// Glassy bubbles above the reef vents and much finer suspended plankton.
function drift(env) {
    const {T,tier,rng,material,mesh}=env;
    const particles=new Surface();
    function particle(x,y,z,r,speed,phase,kind) {
        particles.patch(1,1,(u,v)=>[x,y,z,(u*2-1)*r,(v*2-1)*r,speed,phase+kind*10]);
    }
    for(const [x,z,n] of [[-.59,1.34,18],[.492,-.7,13],[.825,-3.7,14],[-.24,-6.,8]]) {
        for(let i=0;i<n+3*tier;i++) {
            const r=.021+.069*pow(rng(),2.22);
            particle(x+(rng()-.5)*.041,rng()*12,z+rng()*.53,r,.297+5.74*r,rng()*TAU,1);
        }
    }
    for(let i=0;i<406+tier*226;i++) {
        const z=-11+rng()*18.;
        const r=(.003+.024*rng()**3)*(1.1-z*.05);
        particle(rng()*2.36-1.18,rng()*14,z,z>5?r*2.8:r*1.28,.014+rng()*.071,rng()*TAU,0);
    }
    const mat=material(water+`
        attribute vec4 detail;
        varying vec2 q;
        varying vec3 shade;
        void main(){
            bool bubble=detail.w>9.;
            float phase=mod(detail.w,10.);
            float speed=detail.z;
            float h=mod(position.y+t*speed,bubble?12.:14.);
            float r=abs(detail.x);
            vec3 p=vec3(position.x*(12.-position.z)*aspect*.45,h,position.z);
            float fade=smoothstep(.38,1.22,h)*(1.-smoothstep(10.4,11.95,h));
            if(bubble) {
                p.x+=sin(h*1.42+t*.52)*.13+.09*cos(h*3.6+phase)+.04*sin(h*4.2+phase);
                p.z+=.17*cos(phase+t*.65);
                fade*=.95*(1.-haze(p)*.78);
                r*=.84+.045*h;
            } else {
                p.x+=.35*sin(t*.26+phase)+.38*cos(h+t*.11);
                p.y+=.12*cos(phase+t*.34);
                float bokeh=smoothstep(4.,6.,p.z);
                fade*=(.45+.25*sin(phase*32.+t*.51))*(1.-.8*bokeh);
                r*=1.+bokeh;
            }
            q=sign(detail.xy);
            shade=vec3(fade,detail.w,speed);
            p.xy+=r*q;
            gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        }`,`
        varying vec2 q;
        varying vec3 shade;
        void main(){
            float d=length(q);
            float aa=max(.018,fwidth(d)*.54);
            float opacity;
            vec3 c;
            if(shade.y>9.){
                float rim=1.-smoothstep(.0,.12+aa,abs(d-.819));
                float glint=1.-smoothstep(.037,.26+aa,length(q-vec2(-.34,.49)));
                float shine=1.-smoothstep(.0,.18+aa,length(q-vec2(.21,-.607)));
                float light=clamp(.35+q.y*.59-.29*q.x,0.,1.);
                c=mix(vec3(.01,.33,.56),vec3(.59,.98,1.),rim*.79+.28*light);
                c+=vec3(.66,.61,.42)*(glint*1.68+shine*.82+light*.39);
                opacity=(.105+rim*(.47+.32*light)+glint*1.63+.72*shine)*(1.-smoothstep(.89-aa,.96+aa,d));
            } else {
                c=mix(vec3(.32,.86,1.),vec3(1.,.97,.72),smoothstep(.025,.092,shade.z));
                opacity=1.-smoothstep(.0,1.,d);
            }
            gl_FragColor=vec4(c,min(1.,shade.x*opacity));
        }`,{transparent:true,depthWrite:false});
    mesh(particles.build(T),mat).renderOrder=3;
}
