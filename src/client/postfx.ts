import * as THREE from 'three';

const VS = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const DOWN_FS = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold; uniform float uFirst;
varying vec2 vUv;
void main(){
  vec2 t = uTexel;
  vec3 s = texture2D(tSrc, vUv + vec2(-t.x, -t.y)).rgb + texture2D(tSrc, vUv + vec2(t.x, -t.y)).rgb
         + texture2D(tSrc, vUv + vec2(-t.x, t.y)).rgb + texture2D(tSrc, vUv + vec2(t.x, t.y)).rgb;
  s *= 0.25;
  if (uFirst > 0.5) {
    float br = max(s.r, max(s.g, s.b));
    s *= smoothstep(uThreshold, uThreshold + 0.75, br);
    s = min(s, vec3(24.0));
  }
  gl_FragColor = vec4(s, 1.0);
}`;

const UP_FS = /* glsl */ `
uniform sampler2D tLow, tHigh; uniform vec2 uTexel; uniform float uRadius;
varying vec2 vUv;
void main(){
  vec2 t = uTexel * uRadius;
  vec3 s = texture2D(tLow, vUv).rgb * 4.0;
  s += (texture2D(tLow, vUv + vec2(t.x, 0.0)).rgb + texture2D(tLow, vUv - vec2(t.x, 0.0)).rgb
      + texture2D(tLow, vUv + vec2(0.0, t.y)).rgb + texture2D(tLow, vUv - vec2(0.0, t.y)).rgb) * 2.0;
  s += texture2D(tLow, vUv + t).rgb + texture2D(tLow, vUv - t).rgb
     + texture2D(tLow, vUv + vec2(t.x, -t.y)).rgb + texture2D(tLow, vUv + vec2(-t.x, t.y)).rgb;
  gl_FragColor = vec4(texture2D(tHigh, vUv).rgb + s / 16.0, 1.0);
}`;

const COMP_FS = /* glsl */ `
uniform sampler2D tScene, tBloom;
uniform float uBloom, uExposure, uVignette, uCA, uGrain, uTime;
uniform float uFlash, uDamage, uDesat, uFade;
uniform vec3 uFlashCol, uTint;
uniform vec2 uRes;
varying vec2 vUv;

float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

void main(){
  vec2 uv = vUv;
  vec2 c = uv - 0.5;
  float r2 = dot(c, c);
  float ca = uCA + r2 * 0.0022;
  vec2 off = c * ca;
  vec3 col;
  col.r = texture2D(tScene, uv + off).r;
  col.g = texture2D(tScene, uv).g;
  col.b = texture2D(tScene, uv - off).b;

  vec3 bloom = texture2D(tBloom, uv).rgb;
  col += bloom * uBloom;
  col *= uExposure * uTint;

  col = aces(col);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, 1.0 - uDesat);

  // damage vignette: pulsing dark red at screen edges
  float edge = smoothstep(0.16, 0.72, r2 * 1.65);
  col = mix(col, col * vec3(0.55, 0.18, 0.16) + vec3(0.18, 0.01, 0.01), uDamage * edge);
  col *= 1.0 - uVignette * smoothstep(0.10, 0.72, r2 * 1.5);

  col = pow(max(col, 0.0), vec3(1.0 / 2.2));
  col = mix(col, uFlashCol, clamp(uFlash, 0.0, 1.0));
  col += (h12(uv * uRes + fract(uTime * 7.3) * 113.0) - 0.5) * uGrain;
  col = mix(col, vec3(0.04, 0.035, 0.045), clamp(uFade, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}`;

export interface PostFXOptions {
  bloomLevels?: number;
  samples?: number;
}

export class PostFX {
  readonly renderer: THREE.WebGLRenderer;
  readonly levels: number;
  readonly rtScene: THREE.WebGLRenderTarget;
  readonly down: THREE.WebGLRenderTarget[] = [];
  readonly up: THREE.WebGLRenderTarget[] = [];
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly quad: THREE.Mesh;
  readonly mDown: THREE.ShaderMaterial;
  readonly mUp: THREE.ShaderMaterial;
  readonly mComp: THREE.ShaderMaterial;
  readonly u: {
    tScene: { value: THREE.Texture | null };
    tBloom: { value: THREE.Texture | null };
    uBloom: { value: number };
    uExposure: { value: number };
    uVignette: { value: number };
    uCA: { value: number };
    uGrain: { value: number };
    uTime: { value: number };
    uFlash: { value: number };
    uFlashCol: { value: THREE.Color };
    uDamage: { value: number };
    uDesat: { value: number };
    uFade: { value: number };
    uTint: { value: THREE.Vector3 };
    uRes: { value: THREE.Vector2 };
  };
  w = 4;
  h = 4;

  constructor(renderer: THREE.WebGLRenderer, opts: PostFXOptions = {}) {
    this.renderer = renderer;
    this.levels = Math.max(1, opts.bloomLevels ?? 4);
    const hf: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    };
    this.rtScene = new THREE.WebGLRenderTarget(4, 4, {
      ...hf,
      depthBuffer: true,
      samples: opts.samples ?? 0,
    });
    for (let i = 0; i < this.levels; i++) this.down.push(new THREE.WebGLRenderTarget(4, 4, hf));
    for (let i = 0; i < this.levels - 1; i++) this.up.push(new THREE.WebGLRenderTarget(4, 4, hf));

    this.mDown = new THREE.ShaderMaterial({
      vertexShader: VS,
      fragmentShader: DOWN_FS,
      uniforms: {
        tSrc: { value: null },
        uTexel: { value: new THREE.Vector2() },
        uThreshold: { value: 1.05 },
        uFirst: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.mUp = new THREE.ShaderMaterial({
      vertexShader: VS,
      fragmentShader: UP_FS,
      uniforms: {
        tLow: { value: null },
        tHigh: { value: null },
        uTexel: { value: new THREE.Vector2() },
        uRadius: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.u = {
      tScene: { value: this.rtScene.texture },
      tBloom: { value: null },
      uBloom: { value: 0.35 },
      uExposure: { value: 1.08 },
      uVignette: { value: 0.45 },
      uCA: { value: 0.0012 },
      uGrain: { value: 0.022 },
      uTime: { value: 0 },
      uFlash: { value: 0 },
      uFlashCol: { value: new THREE.Color(1, 1, 1) },
      uDamage: { value: 0 },
      uDesat: { value: 0 },
      uFade: { value: 0 },
      uTint: { value: new THREE.Vector3(1.02, 1.0, 0.96) },
      uRes: { value: new THREE.Vector2(1, 1) },
    };
    this.mComp = new THREE.ShaderMaterial({
      vertexShader: VS,
      fragmentShader: COMP_FS,
      uniforms: this.u,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mComp);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  setSize(w: number, h: number): void {
    this.w = Math.max(2, w);
    this.h = Math.max(2, h);
    this.rtScene.setSize(this.w, this.h);
    let cw = this.w;
    let ch = this.h;
    for (let i = 0; i < this.levels; i++) {
      cw = Math.max(1, cw >> 1);
      ch = Math.max(1, ch >> 1);
      this.down[i]!.setSize(cw, ch);
      if (i < this.levels - 1) this.up[i]!.setSize(cw, ch);
    }
    this.u.uRes.value.set(this.w, this.h);
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, time: number): void {
    const r = this.renderer;
    r.setRenderTarget(this.rtScene);
    r.clear();
    r.render(scene, camera);

    let src: THREE.Texture = this.rtScene.texture;
    let sw = this.w;
    let sh = this.h;
    for (let i = 0; i < this.levels; i++) {
      this.mDown.uniforms.tSrc!.value = src;
      this.mDown.uniforms.uTexel!.value.set(1 / sw, 1 / sh);
      this.mDown.uniforms.uFirst!.value = i === 0 ? 1 : 0;
      this.pass(this.mDown, this.down[i]!);
      src = this.down[i]!.texture;
      sw = this.down[i]!.width;
      sh = this.down[i]!.height;
    }
    let low: THREE.WebGLRenderTarget = this.down[this.levels - 1]!;
    for (let i = this.levels - 2; i >= 0; i--) {
      this.mUp.uniforms.tLow!.value = low.texture;
      this.mUp.uniforms.tHigh!.value = this.down[i]!.texture;
      this.mUp.uniforms.uTexel!.value.set(1 / low.width, 1 / low.height);
      this.pass(this.mUp, this.up[i]!);
      low = this.up[i]!;
    }
    this.u.tBloom.value = low.texture;
    this.u.uTime.value = time;
    this.pass(this.mComp, null);
  }

  flash(color: [number, number, number] = [1, 1, 1], strength = 0.5): void {
    this.u.uFlash.value = Math.max(this.u.uFlash.value, strength);
    this.u.uFlashCol.value.setRGB(color[0], color[1], color[2]);
  }
}
