import {
  clamp,
  evalCubicBezier1D,
  evalCubicBezierSurfaceOffset,
  lerp,
  smoothstep,
} from './bezierWarp';
import type { Live2DPhysicsOutput } from './physics';
import type { Live2DParams, RigManifest, RigPartManifest } from './types';

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_uv;

uniform vec2 u_canvasSize;
uniform vec2 u_viewScale;
uniform vec2 u_viewOffset;

out vec2 v_uv;

void main() {
  // Map rig canvas [0..W, 0..H] (top-left origin) -> NDC [-1..1] (bottom-left origin)
  vec2 norm = (a_pos / u_canvasSize) * 2.0 - 1.0;
  norm.y = -norm.y;
  vec2 ndc = norm * u_viewScale + u_viewOffset;
  gl_Position = vec4(ndc, 0.0, 1.0);
  v_uv = a_uv;
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;

uniform sampler2D u_tex;
uniform float u_opacity;
uniform int u_mode; // 0=normal, 1=stencil-mask-write, 2=wireframe, 3=bangs-forehead-shadow
uniform vec4 u_wireColor;

out vec4 outColor;

void main() {
  if (u_mode == 2) {
    outColor = u_wireColor;
    return;
  }

  vec4 tex = texture(u_tex, v_uv);

  if (u_mode == 1) {
    if (tex.a < 0.08) discard;
    float a = tex.a * u_opacity;
    outColor = vec4(tex.rgb * a, a);
    return;
  }

  if (u_mode == 3) {
    if (tex.a < 0.04) discard;
    // Soft anime cool-mauve bangs cast shadow on forehead
    float a = tex.a * u_opacity;
    vec3 shadowTint = vec3(0.42, 0.31, 0.40);
    outColor = vec4(shadowTint * a, a);
    return;
  }

  float a = tex.a * u_opacity;
  if (a < 0.004) discard;
  outColor = vec4(tex.rgb * a, a);
}
`;

interface CompiledPartMesh {
  spec: RigPartManifest;
  texture: WebGLTexture;
  vertexCount: number;
  triIndexCount: number;
  wireIndexCount: number;
  baseXY: Float32Array; // [x, y] in 1024x1024 canvas pixels
  uvs: Float32Array; // [u, v] in [0..1]
  vertexInterleaved: Float32Array; // [x, y, u, v] updated every frame
  vbo: WebGLBuffer;
  triIbo: WebGLBuffer;
  wireIbo: WebGLBuffer;
  vao: WebGLVertexArrayObject;
}

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to create WebGL2 shader');
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader compile failed: ${info}`);
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Failed to create WebGL2 program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || 'Unknown link error';
    gl.deleteProgram(prog);
    throw new Error(`WebGL2 program link failed: ${info}`);
  }
  return prog;
}

function createTextureFromImage(gl: WebGL2RenderingContext, img: HTMLImageElement): WebGLTexture {
  const tex = gl.createTexture();
  if (!tex) throw new Error('Failed to create WebGL2 texture');
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load Live2D texture: ${src}`));
    img.src = src;
  });
}

export class WebGL2Live2DRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly manifest: RigManifest;
  private readonly meshes: CompiledPartMesh[] = [];
  private readonly meshById = new Map<string, CompiledPartMesh>();

  private readonly uCanvasSize: WebGLUniformLocation | null;
  private readonly uViewScale: WebGLUniformLocation | null;
  private readonly uViewOffset: WebGLUniformLocation | null;
  private readonly uTex: WebGLUniformLocation | null;
  private readonly uOpacity: WebGLUniformLocation | null;
  private readonly uMode: WebGLUniformLocation | null;
  private readonly uWireColor: WebGLUniformLocation | null;

  // Scratch buffers (zero per-frame GC allocations)
  private readonly faceDxGrid = new Float32Array(16);
  private readonly faceDyGrid = new Float32Array(16);
  private readonly scratch2: [number, number] = [0, 0];
  private readonly scratchBody: [number, number] = [0, 0];
  private readonly scratchNeck: [number, number] = [0, 0];
  private readonly liveHeadPivot: [number, number] = [512, 562];
  private readonly liveNeckOrigin: [number, number] = [512, 642];

  private disposed = false;

  private constructor(
    gl: WebGL2RenderingContext,
    program: WebGLProgram,
    manifest: RigManifest,
    meshes: CompiledPartMesh[],
  ) {
    this.gl = gl;
    this.program = program;
    this.manifest = manifest;
    this.meshes = meshes;
    for (const m of meshes) {
      this.meshById.set(m.spec.id, m);
    }

    this.uCanvasSize = gl.getUniformLocation(program, 'u_canvasSize');
    this.uViewScale = gl.getUniformLocation(program, 'u_viewScale');
    this.uViewOffset = gl.getUniformLocation(program, 'u_viewOffset');
    this.uTex = gl.getUniformLocation(program, 'u_tex');
    this.uOpacity = gl.getUniformLocation(program, 'u_opacity');
    this.uMode = gl.getUniformLocation(program, 'u_mode');
    this.uWireColor = gl.getUniformLocation(program, 'u_wireColor');
  }

  static async create(
    canvas: HTMLCanvasElement,
    rigUrl: string,
  ): Promise<WebGL2Live2DRenderer> {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      stencil: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      throw new Error('お使いのブラウザまたは環境は WebGL2 に対応していません。');
    }

    const res = await fetch(rigUrl);
    if (!res.ok) {
      throw new Error(`Live2D リグ定義の読み込みに失敗しました (HTTP ${res.status})`);
    }
    const manifest = (await res.json()) as RigManifest;
    const sortedParts = [...manifest.parts].sort((a, b) => a.zIndex - b.zIndex);

    // Load all 39 textures in parallel
    const images = await Promise.all(sortedParts.map((part) => loadImage(part.src)));
    const program = createProgram(gl);

    const meshes: CompiledPartMesh[] = sortedParts.map((spec, idx) => {
      const cols = Math.max(1, spec.meshCols);
      const rows = Math.max(1, spec.meshRows);
      const vxCount = (cols + 1) * (rows + 1);
      const baseXY = new Float32Array(vxCount * 2);
      const uvs = new Float32Array(vxCount * 2);
      const vertexInterleaved = new Float32Array(vxCount * 4);

      let vi = 0;
      for (let r = 0; r <= rows; r += 1) {
        const v = r / rows;
        const y = spec.bounds.y + v * spec.bounds.h;
        for (let c = 0; c <= cols; c += 1) {
          const u = c / cols;
          const x = spec.bounds.x + u * spec.bounds.w;
          baseXY[vi * 2] = x;
          baseXY[vi * 2 + 1] = y;
          uvs[vi * 2] = u;
          uvs[vi * 2 + 1] = v;
          vertexInterleaved[vi * 4] = x;
          vertexInterleaved[vi * 4 + 1] = y;
          vertexInterleaved[vi * 4 + 2] = u;
          vertexInterleaved[vi * 4 + 3] = v;
          vi += 1;
        }
      }

      const triIndices: number[] = [];
      const wireIndices: number[] = [];
      const stride = cols + 1;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const tl = r * stride + c;
          const tr = tl + 1;
          const bl = (r + 1) * stride + c;
          const br = bl + 1;
          triIndices.push(tl, bl, tr, tr, bl, br);
          wireIndices.push(tl, tr, tl, bl, tr, bl);
          if (c === cols - 1) wireIndices.push(tr, br);
          if (r === rows - 1) wireIndices.push(bl, br);
        }
      }

      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      const triIbo = gl.createBuffer();
      const wireIbo = gl.createBuffer();
      if (!vao || !vbo || !triIbo || !wireIbo) {
        throw new Error('Failed to allocate WebGL2 buffers');
      }

      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, vertexInterleaved, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triIbo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(triIndices), gl.STATIC_DRAW);

      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireIbo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(wireIndices), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

      const texture = createTextureFromImage(gl, images[idx]);

      return {
        spec,
        texture,
        vertexCount: vxCount,
        triIndexCount: triIndices.length,
        wireIndexCount: wireIndices.length,
        baseXY,
        uvs,
        vertexInterleaved,
        vbo,
        triIbo,
        wireIbo,
        vao,
      };
    });

    return new WebGL2Live2DRenderer(gl, program, manifest, meshes);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    for (const m of this.meshes) {
      gl.deleteTexture(m.texture);
      gl.deleteBuffer(m.vbo);
      gl.deleteBuffer(m.triIbo);
      gl.deleteBuffer(m.wireIbo);
      gl.deleteVertexArray(m.vao);
    }
    gl.deleteProgram(this.program);
  }

  /**
   * Unified torso transform shared by body_inner, arms, chest_ribbon, and neck base.
   */
  private evalBodyPoint(x: number, y: number, params: Live2DParams, out: [number, number]): void {
    const bp = this.manifest.anchors.bodyPivot;
    const rx = x - bp.x;
    const ry = y - bp.y;

    // Gentle torso sway & breathing expansion around hip/waist anchor
    const radZ = (params.bodyAngleZ * Math.PI) / 180;
    const cosZ = Math.cos(radZ);
    const sinZ = Math.sin(radZ);

    const breathScaleY = 1 + (params.breath - 0.5) * 0.016;
    const breathScaleX = 1 + (params.breath - 0.5) * 0.008;
    const bx = rx * breathScaleX;
    const by = ry * breathScaleY;

    const tx = bx * cosZ - by * sinZ + bp.x + params.bodyAngleX * 1.45;
    const ty = bx * sinZ + by * cosZ + bp.y - (params.breath - 0.5) * 4.5;

    out[0] = tx;
    out[1] = ty;
  }

  /**
   * 3-tier smooth neck bend (0% -> 45% -> 100%) from neckPivot up to headPivot.
   * Ensures high-density body_inner neck and liveHeadPivot remain locked with zero detachment.
   */
  private applyNeckDeform(
    x: number,
    y: number,
    baseY: number,
    params: Live2DParams,
    out: [number, number],
  ): void {
    const np = this.manifest.anchors.neckPivot;
    const hp = this.manifest.anchors.headPivot;
    if (baseY >= np.y) {
      out[0] = x;
      out[1] = y;
      return;
    }

    // Smooth weight from 0 at collar/neck base (y=642) -> 1 at head pivot (y=562)
    const rawT = clamp((np.y - baseY) / Math.max(1, np.y - hp.y), 0, 1);
    const tierW = rawT < 0.5 ? rawT * 0.9 : 0.45 + (rawT - 0.5) * 1.1;
    const w = clamp(tierW, 0, 1);

    const dx = x - this.liveNeckOrigin[0];
    const dy = y - this.liveNeckOrigin[1];

    const bendRad = ((params.angleZ * 0.42 + params.bodyAngleZ * 0.15) * w * Math.PI) / 180;
    const c = Math.cos(bendRad);
    const s = Math.sin(bendRad);

    const nx = dx * c - dy * s + this.liveNeckOrigin[0] + params.angleX * 0.52 * w;
    const ny = dx * s + dy * c + this.liveNeckOrigin[1] + params.angleY * 0.36 * w;

    out[0] = nx;
    out[1] = ny;
  }

  /**
   * 2.5D Head transform anchored strictly to liveHeadPivot.
   * Explicitly free of diagonal eye shear (tiltShearY) to prevent uncanny warping on AngleX+AngleY.
   */
  private applyHeadTransform(
    x: number,
    y: number,
    parallax: number,
    params: Live2DParams,
    out: [number, number],
  ): void {
    const hp = this.manifest.anchors.headPivot;
    const fc = this.manifest.anchors.faceCenter;

    const yawRad = (clamp(params.angleX, -24, 24) * Math.PI) / 180;
    const pitchRad = (clamp(params.angleY, -16, 16) * Math.PI) / 180;
    const rollRad = (clamp(params.angleZ, -14, 14) * Math.PI) / 180;

    // Symmetric horizontal foreshortening (cos(yaw)) + depth-weighted parallax shift
    const relFaceX = x - fc.x;
    const relFaceY = y - fc.y;
    const yawCompress = 0.88 + 0.12 * Math.cos(yawRad);
    const pitchCompress = 0.92 + 0.08 * Math.cos(pitchRad);

    // Subtle 2.5D perspective arc (purely symmetric, zero diagonal shear!)
    const arcY = (1 - Math.cos(yawRad)) * 6.5 * (relFaceY / 180);

    const px = fc.x + relFaceX * yawCompress + params.angleX * (0.9 + parallax * 0.65);
    const py = fc.y + relFaceY * pitchCompress + params.angleY * (0.62 + parallax * 0.32) + arcY;

    // Roll cleanly around headPivot and anchor directly onto liveHeadPivot
    const rx = px - hp.x;
    const ry = py - hp.y;
    const c = Math.cos(rollRad);
    const s = Math.sin(rollRad);

    out[0] = rx * c - ry * s + this.liveHeadPivot[0];
    out[1] = rx * s + ry * c + this.liveHeadPivot[1];
  }

  /** Build the 4x4 Cubic Bézier FFD displacement grid for organic cheek puff & jaw drop */
  private updateFaceBezierGrid(params: Live2DParams): void {
    this.faceDxGrid.fill(0);
    this.faceDyGrid.fill(0);

    const puff = clamp(params.cheekPuff, 0, 1);
    const jawDrop = clamp(params.mouthOpenY, 0, 1) * 9.5;
    const smileCheek = clamp(params.mouthForm, 0, 1) * 3.5;

    // Row 2 (cheeks): expand outward on cheekPuff, lift subtly on bright smile
    this.faceDxGrid[8] = -puff * 15;
    this.faceDxGrid[9] = -puff * 6;
    this.faceDxGrid[10] = puff * 6;
    this.faceDxGrid[11] = puff * 15;

    this.faceDyGrid[8] = -smileCheek;
    this.faceDyGrid[11] = -smileCheek;

    // Row 3 (jaw & chin): lower smoothly on mouthOpenY
    this.faceDxGrid[12] = -puff * 6;
    this.faceDxGrid[15] = puff * 6;
    this.faceDyGrid[13] = jawDrop;
    this.faceDyGrid[14] = jawDrop;
    this.faceDyGrid[12] = jawDrop * 0.45;
    this.faceDyGrid[15] = jawDrop * 0.45;
  }

  private deformAndUploadPart(
    mesh: CompiledPartMesh,
    params: Live2DParams,
    phys: Live2DPhysicsOutput,
    shadowOffsetX = 0,
    shadowOffsetY = 0,
  ): void {
    const spec = mesh.spec;
    const id = spec.id;
    const vCount = mesh.vertexCount;
    const base = mesh.baseXY;
    const uvs = mesh.uvs;
    const dst = mesh.vertexInterleaved;
    const anchors = this.manifest.anchors;

    const isEyeR = id.startsWith('eye_R_');
    const isEyeL = id.startsWith('eye_L_');
    const isEye = isEyeR || isEyeL;
    const eyeCenter = isEyeR ? anchors.eyeRCenter : anchors.eyeLCenter;
    const eyeOpen = isEyeR ? params.eyeROpen : params.eyeLOpen;
    const eyeSign = isEyeR ? -1 : 1;

    for (let i = 0; i < vCount; i += 1) {
      let x = base[i * 2];
      let y = base[i * 2 + 1];
      const u = uvs[i * 2];
      const v = uvs[i * 2 + 1];

      // --- 1. Local ArtMesh Deformation ---
      if (id === 'body_inner') {
        this.evalBodyPoint(x, y, params, this.scratchBody);
        this.applyNeckDeform(this.scratchBody[0], this.scratchBody[1], y, params, this.scratchNeck);
        dst[i * 4] = this.scratchNeck[0];
        dst[i * 4 + 1] = this.scratchNeck[1];
        continue;
      }

      if (id === 'arm_R' || id === 'arm_L') {
        const sign = id === 'arm_R' ? -1 : 1;
        const piv = spec.pivotCanvas;
        const armAng =
          ((params.bodyAngleZ * 0.55 + sign * (params.breath - 0.5) * 2.4 + phys.ribbonSway * 2.2) *
            Math.PI) /
          180;
        const dx = x - piv.x;
        const dy = y - piv.y;
        const c = Math.cos(armAng);
        const s = Math.sin(armAng);
        this.evalBodyPoint(dx * c - dy * s + piv.x, dx * s + dy * c + piv.y, params, this.scratchBody);
        dst[i * 4] = this.scratchBody[0];
        dst[i * 4 + 1] = this.scratchBody[1];
        continue;
      }

      if (id === 'chest_ribbon') {
        // Gentle depth parallax + bouncy ribbon sway anchored on torso
        const swayX = phys.ribbonSway * 10.5 * v * v + params.bodyAngleX * 0.6;
        const swayY = Math.abs(phys.ribbonSway) * 2.2 * v;
        this.evalBodyPoint(x + swayX, y + swayY, params, this.scratchBody);
        dst[i * 4] = this.scratchBody[0];
        dst[i * 4 + 1] = this.scratchBody[1];
        continue;
      }

      if (id === 'neck_shadow') {
        // Shift jaw shadow with head pitch/yaw, anchored onto neck
        const sx = x + params.angleX * 0.72;
        const sy = y + params.angleY * 0.55;
        this.evalBodyPoint(sx, sy, params, this.scratchBody);
        this.applyNeckDeform(this.scratchBody[0], this.scratchBody[1], y, params, this.scratchNeck);
        dst[i * 4] = this.scratchNeck[0];
        dst[i * 4 + 1] = this.scratchNeck[1];
        continue;
      }

      if (id === 'face_base') {
        evalCubicBezierSurfaceOffset(u, v, this.faceDxGrid, this.faceDyGrid, this.scratch2);
        x += this.scratch2[0];
        y += this.scratch2[1];
      } else if (id === 'back_hair') {
        // 2-link coupled S-wave pendulum across lower back hair
        const wMid = smoothstep(0.18, 0.72, v);
        const wTip = smoothstep(0.45, 1.0, v);
        x += phys.hairBackMid * 18 * wMid + phys.hairBackTip * 22 * wTip;
        y += Math.abs(phys.hairBackTip) * 4.5 * wTip;
      } else if (id === 'hair_side_R' || id === 'hair_side_L') {
        const wMid = smoothstep(0.1, 0.65, v);
        const wTip = smoothstep(0.4, 1.0, v);
        const sideFlare = (id === 'hair_side_R' ? -1 : 1) * Math.max(0, params.cheekPuff) * 6 * wMid;
        x += phys.hairSideMid * 15 * wMid + phys.hairSideTip * 19 * wTip + sideFlare;
        y += Math.abs(phys.hairSideTip) * 4 * wTip;
      } else if (id === 'hair_bangs') {
        const w = smoothstep(0.25, 1.0, v);
        x += phys.hairBangs * 12 * w + shadowOffsetX;
        y += Math.abs(phys.hairBangs) * 2.2 * w + shadowOffsetY;
      } else if (id === 'jockey_hat') {
        // Headgear spring bounce & slight inertia tilt
        const piv = spec.pivotCanvas;
        const rad = (phys.hatTilt * 2.2 * Math.PI) / 180;
        const dx = x - piv.x;
        const dy = y - piv.y;
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        x = dx * c - dy * s + piv.x;
        y = dx * s + dy * c + piv.y + phys.hatBounceY * 7.5;
      } else if (id === 'earring_R' || id === 'earring_L') {
        // Dangling pearl earring pendulum rotating around earlobe pivot!
        const piv = spec.pivotCanvas;
        const swing = id === 'earring_R' ? phys.earringR : phys.earringL;
        const rad = (clamp(swing * 16, -24, 24) * Math.PI) / 180;
        const dx = x - piv.x;
        const dy = y - piv.y;
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        x = dx * c - dy * s + piv.x;
        y = dx * s + dy * c + piv.y;
      } else if (id === 'brow_R' || id === 'brow_L') {
        // 1D Cubic Bézier Brow Deformer (Y height + Arch/Furrow Form)
        const browY = id === 'brow_R' ? params.browRY : params.browLY;
        const innerToOuter = id === 'brow_R' ? 1 - u : u;
        const form = params.browForm; // -1 furrowed .. +1 happy arch
        const curveDy = evalCubicBezier1D(
          innerToOuter,
          -form * 4.5, // inner brow dips when furrowed, lifts when cheerful
          form * 6.0,
          form * 4.2,
          -form * 1.5,
        );
        y += -browY * 14 + curveDy;
      } else if (isEye) {
        const smileLift = params.eyeSmile * 4.6;
        if (id.endsWith('_sclera')) {
          // Vertical eyelid closure + synchronized lower-lid smile lift
          const dy = y - eyeCenter.y;
          const compressedY = eyeCenter.y + dy * lerp(0.08, 1.0, eyeOpen);
          const lowerWeight = smoothstep(0.45, 1.0, v);
          y = compressedY - smileLift * lowerWeight;
        } else if (id.endsWith('_iris')) {
          x += params.eyeBallX * 14.5 + phys.eyeJellyX * 3.2;
          y += params.eyeBallY * 10.5 + phys.eyeJellyY * 2.8;
          // Gentle jelly squash on rapid gaze change
          const jScale = 1 + clamp(phys.eyeJellyY * 0.04, -0.04, 0.05);
          y = eyeCenter.y + (y - eyeCenter.y) * jScale;
        } else if (id.endsWith('_highlight_main')) {
          // Higher jelly amplitude on main glossy highlight!
          x += params.eyeBallX * 14.5 + phys.eyeJellyX * 6.8;
          y += params.eyeBallY * 10.5 + phys.eyeJellyY * 6.2;
        } else if (id.endsWith('_highlight_sub')) {
          x += params.eyeBallX * 14.5 + phys.eyeJellyX * 5.2;
          y += params.eyeBallY * 10.5 + phys.eyeJellyY * 4.8;
        } else if (id.endsWith('_lashes_upper')) {
          // 1D Bézier upper lash arc descending smoothly on blink + outer wing micro-wiggle
          const closeShift = (1 - eyeOpen) * 32;
          const outerW = eyeSign < 0 ? 1 - u : u;
          const wingBounce = phys.lashWiggle * 4.2 * smoothstep(0.55, 1.0, outerW);
          const archFlatten = evalCubicBezier1D(u, 0, -4 * (1 - eyeOpen), -4 * (1 - eyeOpen), 0);
          y += closeShift + wingBounce - archFlatten;
        } else if (id.endsWith('_lashes_lower')) {
          // Lower lash lifts smoothly (-4.2px) on happy smile
          y -= smileLift;
        } else if (id.endsWith('_crease')) {
          // Double eyelid crease follows upper eyelid at 68%
          y += (1 - eyeOpen) * 21;
        } else if (id.endsWith('_closed')) {
          // Gentle joyful lift on closed smiling eye
          y -= params.eyeSmile * 2.5;
        }
      } else if (id.startsWith('mouth_')) {
        const mc = anchors.mouthCenter;
        const openY = clamp(params.mouthOpenY, 0, 1);
        const form = clamp(params.mouthForm, -1, 1);

        if (id === 'mouth_closed') {
          // 1D Bézier smile/frown corner curve on closed mouth
          const cornerU = Math.abs(u * 2 - 1);
          const cornerLift = -form * 7.5 * (cornerU * cornerU);
          x = mc.x + (x - mc.x) * (1 + form * 0.14);
          y += cornerLift;
        } else {
          // AIUEO open mouth scaling (wide on smile/E/I, narrower on O/pout)
          const scaleX = lerp(0.74, 1.16, (form + 1) * 0.5);
          const scaleY = lerp(0.18, 1.08, openY);
          const dx = (x - mc.x) * scaleX;
          const dy = (y - (mc.y - 14)) * scaleY;
          const cornerLift = -form * 4.5 * Math.pow(Math.abs(u * 2 - 1), 2);
          x = mc.x + dx;
          y = mc.y - 14 + dy + cornerLift;
          if (id === 'mouth_tongue') {
            y += (1 - openY) * 6;
          }
        }
      }

      // --- 2. Unified Head 2.5D Projection anchored to liveHeadPivot ---
      this.applyHeadTransform(x, y, spec.parallax, params, this.scratch2);
      dst[i * 4] = this.scratch2[0];
      dst[i * 4 + 1] = this.scratch2[1];
    }

    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, dst);
  }

  private drawPartTriangles(mesh: CompiledPartMesh, mode: number, opacity: number): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, mesh.texture);
    gl.uniform1i(this.uTex, 0);
    gl.uniform1i(this.uMode, mode);
    gl.uniform1f(this.uOpacity, opacity);
    gl.bindVertexArray(mesh.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.triIbo);
    gl.drawElements(gl.TRIANGLES, mesh.triIndexCount, gl.UNSIGNED_SHORT, 0);
  }

  private drawPartWireframe(mesh: CompiledPartMesh): void {
    const gl = this.gl;
    gl.uniform1i(this.uMode, 2);
    gl.uniform4f(this.uWireColor, 0.32, 0.94, 0.68, 0.58);
    gl.bindVertexArray(mesh.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.wireIbo);
    gl.drawElements(gl.LINES, mesh.wireIndexCount, gl.UNSIGNED_SHORT, 0);
  }

  render(
    params: Live2DParams,
    phys: Live2DPhysicsOutput,
    showWireframe: boolean,
  ): void {
    if (this.disposed) return;
    const gl = this.gl;
    const cw = gl.canvas.width;
    const ch = gl.canvas.height;
    if (cw <= 0 || ch <= 0) return;

    gl.viewport(0, 0, cw, ch);
    gl.clearColor(0, 0, 0, 0);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);

    // Maintain exact 1:1 rig aspect ratio inside any canvas size
    const rigW = this.manifest.canvas.width;
    const rigH = this.manifest.canvas.height;
    const canvasAspect = cw / ch;
    const rigAspect = rigW / rigH;
    let scaleX = 1;
    let scaleY = 1;
    if (canvasAspect > rigAspect) {
      scaleX = rigAspect / canvasAspect;
    } else {
      scaleY = canvasAspect / rigAspect;
    }

    gl.uniform2f(this.uCanvasSize, rigW, rigH);
    gl.uniform2f(this.uViewScale, scaleX, scaleY);
    gl.uniform2f(this.uViewOffset, 0, 0);

    // Compute unified Body -> Neck -> Head FK anchors ONCE per frame
    const np = this.manifest.anchors.neckPivot;
    const hp = this.manifest.anchors.headPivot;
    this.evalBodyPoint(np.x, np.y, params, this.liveNeckOrigin);
    this.evalBodyPoint(hp.x, hp.y, params, this.scratchBody);
    this.applyNeckDeform(
      this.scratchBody[0],
      this.scratchBody[1],
      hp.y,
      params,
      this.liveHeadPivot,
    );

    this.updateFaceBezierGrid(params);

    const openEyeROpacity = smoothstep(0.14, 0.28, params.eyeROpen);
    const closedEyeROpacity = 1 - smoothstep(0.14, 0.26, params.eyeROpen);
    const openEyeLOpacity = smoothstep(0.14, 0.28, params.eyeLOpen);
    const closedEyeLOpacity = 1 - smoothstep(0.14, 0.26, params.eyeLOpen);

    const openMouthOpacity = smoothstep(0.05, 0.14, params.mouthOpenY);
    const closedMouthOpacity = 1 - smoothstep(0.04, 0.12, params.mouthOpenY);

    // Main zIndex pass (0..38) with Hardware Stencil Masking
    for (const mesh of this.meshes) {
      const { id, stencilRole, stencilRef } = mesh.spec;

      // Determine per-part opacity for crisp blink & mouth crossfade
      let opacity = 1.0;
      if (id === 'eye_R_closed') opacity = closedEyeROpacity;
      else if (id === 'eye_L_closed') opacity = closedEyeLOpacity;
      else if (id.startsWith('eye_R_') && !id.endsWith('_crease')) opacity = openEyeROpacity;
      else if (id.startsWith('eye_L_') && !id.endsWith('_crease')) opacity = openEyeLOpacity;
      else if (id === 'mouth_closed') opacity = closedMouthOpacity;
      else if (id.startsWith('mouth_')) opacity = openMouthOpacity;

      if (opacity <= 0.005) continue;

      this.deformAndUploadPart(mesh, params, phys);

      if (stencilRole === 'write' && stencilRef > 0) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilMask(0xff);
        gl.stencilFunc(gl.ALWAYS, stencilRef, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        this.drawPartTriangles(mesh, 1, opacity);
        gl.disable(gl.STENCIL_TEST);
      } else if (stencilRole === 'clip' && stencilRef > 0) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilMask(0x00);
        gl.stencilFunc(gl.EQUAL, stencilRef, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        this.drawPartTriangles(mesh, 0, opacity);
        gl.disable(gl.STENCIL_TEST);
      } else {
        gl.disable(gl.STENCIL_TEST);
        this.drawPartTriangles(mesh, 0, opacity);
      }

      // Dynamic Bangs Cast Shadow on Forehead right after face_base (clipped to face_base Stencil ref=5)
      if (id === 'face_base') {
        const bangsMesh = this.meshById.get('hair_bangs');
        if (bangsMesh) {
          this.deformAndUploadPart(
            bangsMesh,
            params,
            phys,
            params.angleX * 0.28,
            11 + params.angleY * 0.25,
          );
          gl.enable(gl.STENCIL_TEST);
          gl.stencilMask(0x00);
          gl.stencilFunc(gl.EQUAL, 5, 0xff);
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
          this.drawPartTriangles(bangsMesh, 3, 0.24);
          gl.disable(gl.STENCIL_TEST);
        }
      }
    }

    // Authentic Anime Conventions (over bangs):
    // 1. 透眉 (Translucent Brows Over Bangs) at 68% alpha
    gl.disable(gl.STENCIL_TEST);
    for (const browId of ['brow_R', 'brow_L']) {
      const browMesh = this.meshById.get(browId);
      if (browMesh) {
        this.drawPartTriangles(browMesh, 0, 0.68);
      }
    }

    // 2. 透眼 (Translucent Upper Lashes Over Bangs) at 28% alpha
    for (const [lashId, op] of [
      ['eye_R_lashes_upper', openEyeROpacity],
      ['eye_L_lashes_upper', openEyeLOpacity],
    ] as const) {
      if (op > 0.05) {
        const lashMesh = this.meshById.get(lashId);
        if (lashMesh) {
          this.drawPartTriangles(lashMesh, 0, 0.28 * op);
        }
      }
    }

    // Optional ArtMesh Wireframe Overlay
    if (showWireframe) {
      gl.disable(gl.STENCIL_TEST);
      for (const mesh of this.meshes) {
        const id = mesh.spec.id;
        if (id.endsWith('_closed') && openEyeROpacity > 0.5) continue;
        if (id.startsWith('mouth_') && id !== 'mouth_closed' && openMouthOpacity < 0.1) continue;
        this.drawPartWireframe(mesh);
      }
    }

    gl.bindVertexArray(null);
  }
}
