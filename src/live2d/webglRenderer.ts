import type { AvatarPose } from '../types';
import {
  clamp,
  evalCubicBezier1D,
  evalCubicBezierSurfaceOffset,
  lerp,
  smoothstep,
} from './bezierWarp';
import type { Live2DPhysicsOutput } from './physics';
import {
  FULL_BODY_CANVAS,
  LIVE2D_BODY_TEXTURES,
  type Live2DCameraState,
  type Live2DNeckOffset,
  type Live2DParams,
  type RigManifest,
  type RigPartManifest,
} from './types';

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_uv;

uniform vec2 u_camCenter;
uniform vec2 u_camHalfSpan;

out vec2 v_uv;

void main() {
  vec2 ndc;
  ndc.x = (a_pos.x - u_camCenter.x) / u_camHalfSpan.x;
  ndc.y = -(a_pos.y - u_camCenter.y) / u_camHalfSpan.y;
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

const BODY_POSE_KEYS: AvatarPose[] = ['normal', 'point', 'guts', 'think'];

// Bust-up body parts from rig.json that are replaced by the full-body neck-down mesh
const REPLACED_BUST_PART_IDS = new Set(['body_inner', 'arm_R', 'arm_L', 'chest_ribbon']);

// Calibrated attachment of 1024x1024 head rig pivot (512, 562) onto 832x1248 full-body neck
const BASE_HEAD_SCALE = 0.404;
const FULL_BODY_ANCHORS = {
  feet: { x: 416, y: 1210 },
  waist: { x: 416, y: 535 },
  collarBase: { x: 416, y: 286 },
  headAttach: { x: 416, y: 252 },
} as const;

interface CompiledPartMesh {
  spec: RigPartManifest;
  texture: WebGLTexture;
  vertexCount: number;
  triIndexCount: number;
  wireIndexCount: number;
  baseXY: Float32Array;
  uvs: Float32Array;
  vertexInterleaved: Float32Array;
  vbo: WebGLBuffer;
  triIbo: WebGLBuffer;
  wireIbo: WebGLBuffer;
  vao: WebGLVertexArrayObject;
}

interface FullBodyMesh {
  vertexCount: number;
  triIndexCount: number;
  wireIndexCount: number;
  baseXY: Float32Array; // world coords in 832x1248
  uvs: Float32Array;
  vertexInterleaved: Float32Array;
  vbo: WebGLBuffer;
  triIbo: WebGLBuffer;
  wireIbo: WebGLBuffer;
  vao: WebGLVertexArrayObject;
}

export interface HybridRenderOptions {
  bodyPose: AvatarPose;
  prevBodyPose: AvatarPose | null;
  bodyCrossfadeT: number; // 0..1 (1 = fully settled)
  posePopScale: number; // ~1.0
  posePopY: number; // full-body world px
  camera: Live2DCameraState;
  userScalePct: number; // 55..220
  userOffsetYPct: number; // -35..45
  neckOffset: Live2DNeckOffset;
  showWireframe: boolean;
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

function buildGridBuffers(
  gl: WebGL2RenderingContext,
  cols: number,
  rows: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  uvX0 = 0,
  uvY0 = 0,
  uvW = 1,
  uvH = 1,
) {
  const vxCount = (cols + 1) * (rows + 1);
  const baseXY = new Float32Array(vxCount * 2);
  const uvs = new Float32Array(vxCount * 2);
  const vertexInterleaved = new Float32Array(vxCount * 4);

  let vi = 0;
  for (let r = 0; r <= rows; r += 1) {
    const v = r / rows;
    const y = y0 + v * h;
    for (let c = 0; c <= cols; c += 1) {
      const u = c / cols;
      const x = x0 + u * w;
      baseXY[vi * 2] = x;
      baseXY[vi * 2 + 1] = y;
      uvs[vi * 2] = uvX0 + u * uvW;
      uvs[vi * 2 + 1] = uvY0 + v * uvH;
      vertexInterleaved[vi * 4] = x;
      vertexInterleaved[vi * 4 + 1] = y;
      vertexInterleaved[vi * 4 + 2] = uvs[vi * 2];
      vertexInterleaved[vi * 4 + 3] = uvs[vi * 2 + 1];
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

  return {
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
}

export class WebGL2Live2DRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly manifest: RigManifest;
  private readonly headMeshes: CompiledPartMesh[] = [];
  private readonly meshById = new Map<string, CompiledPartMesh>();
  private readonly fullBodyMesh: FullBodyMesh;
  private readonly bodyTextures: Record<AvatarPose, WebGLTexture>;

  private readonly uCamCenter: WebGLUniformLocation | null;
  private readonly uCamHalfSpan: WebGLUniformLocation | null;
  private readonly uTex: WebGLUniformLocation | null;
  private readonly uOpacity: WebGLUniformLocation | null;
  private readonly uMode: WebGLUniformLocation | null;
  private readonly uWireColor: WebGLUniformLocation | null;

  // Scratch buffers (zero per-frame GC)
  private readonly faceDxGrid = new Float32Array(16);
  private readonly faceDyGrid = new Float32Array(16);
  private readonly scratch2: [number, number] = [0, 0];
  private readonly scratchFull: [number, number] = [0, 0];
  private readonly liveHeadPivotFull: [number, number] = [
    FULL_BODY_ANCHORS.headAttach.x,
    FULL_BODY_ANCHORS.headAttach.y,
  ];
  private readonly liveCollarOrigin: [number, number] = [
    FULL_BODY_ANCHORS.collarBase.x,
    FULL_BODY_ANCHORS.collarBase.y,
  ];

  private disposed = false;

  private constructor(
    gl: WebGL2RenderingContext,
    program: WebGLProgram,
    manifest: RigManifest,
    headMeshes: CompiledPartMesh[],
    fullBodyMesh: FullBodyMesh,
    bodyTextures: Record<AvatarPose, WebGLTexture>,
  ) {
    this.gl = gl;
    this.program = program;
    this.manifest = manifest;
    this.headMeshes = headMeshes;
    this.fullBodyMesh = fullBodyMesh;
    this.bodyTextures = bodyTextures;
    for (const m of headMeshes) {
      this.meshById.set(m.spec.id, m);
    }

    this.uCamCenter = gl.getUniformLocation(program, 'u_camCenter');
    this.uCamHalfSpan = gl.getUniformLocation(program, 'u_camHalfSpan');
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
    const activeParts = [...manifest.parts]
      .filter((p) => !REPLACED_BUST_PART_IDS.has(p.id))
      .sort((a, b) => a.zIndex - b.zIndex);

    // Load all 35 high-res head/neck_shadow parts AND all 4 full-body pose textures in parallel
    const [headImages, bodyImages] = await Promise.all([
      Promise.all(activeParts.map((part) => loadImage(part.src))),
      Promise.all(BODY_POSE_KEYS.map((pose) => loadImage(LIVE2D_BODY_TEXTURES[pose]))),
    ]);

    const program = createProgram(gl);

    const headMeshes: CompiledPartMesh[] = activeParts.map((spec, idx) => {
      const cols = Math.max(1, spec.meshCols);
      const rows = Math.max(1, spec.meshRows);
      const grid = buildGridBuffers(
        gl,
        cols,
        rows,
        spec.bounds.x,
        spec.bounds.y,
        spec.bounds.w,
        spec.bounds.h,
      );
      const texture = createTextureFromImage(gl, headImages[idx]);
      return {
        spec,
        texture,
        ...grid,
      };
    });

    // High-density 16x36 Full-Body ArtMesh spanning neck (y=210) to boot soles (y=1236)
    const fbX0 = 112;
    const fbY0 = 216;
    const fbW = 608;
    const fbH = 1018;
    const fullBodyMesh: FullBodyMesh = buildGridBuffers(
      gl,
      16,
      36,
      fbX0,
      fbY0,
      fbW,
      fbH,
      fbX0 / FULL_BODY_CANVAS.width,
      fbY0 / FULL_BODY_CANVAS.height,
      fbW / FULL_BODY_CANVAS.width,
      fbH / FULL_BODY_CANVAS.height,
    );

    const bodyTextures = {} as Record<AvatarPose, WebGLTexture>;
    BODY_POSE_KEYS.forEach((pose, idx) => {
      bodyTextures[pose] = createTextureFromImage(gl, bodyImages[idx]);
    });

    return new WebGL2Live2DRenderer(gl, program, manifest, headMeshes, fullBodyMesh, bodyTextures);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    for (const m of this.headMeshes) {
      gl.deleteTexture(m.texture);
      gl.deleteBuffer(m.vbo);
      gl.deleteBuffer(m.triIbo);
      gl.deleteBuffer(m.wireIbo);
      gl.deleteVertexArray(m.vao);
    }
    gl.deleteBuffer(this.fullBodyMesh.vbo);
    gl.deleteBuffer(this.fullBodyMesh.triIbo);
    gl.deleteBuffer(this.fullBodyMesh.wireIbo);
    gl.deleteVertexArray(this.fullBodyMesh.vao);
    for (const pose of BODY_POSE_KEYS) {
      gl.deleteTexture(this.bodyTextures[pose]);
    }
    gl.deleteProgram(this.program);
  }

  /**
   * Unified Full-Body Deformation (832x1248 space):
   *  - Lower body gently grounded at feet (y=1210) with soft hip sway
   *  - Upper torso tilts smoothly around waist (y=535) with chest breathing
   *  - Skirt/hem region (y=490..750) sways organically via Physics3 cloth pendulums
   *  - Neck region (y=286..234) bends smoothly into head tilt (Body -> Neck -> Head FK!)
   */
  private evalFullBodyPoint(
    x: number,
    y: number,
    params: Live2DParams,
    phys: Live2DPhysicsOutput,
    popScale: number,
    popY: number,
    includeNeckBend: boolean,
    out: [number, number],
  ): void {
    const feet = FULL_BODY_ANCHORS.feet;
    const waist = FULL_BODY_ANCHORS.waist;

    let px = x;
    let py = y;

    // 1. Soft Physics3 pleated wrap skirt & hem cloth FFD wave (y: 490..750)
    if (y > 480 && y < 780) {
      const upperIn = smoothstep(480, 560, y);
      const lowerOut = 1 - smoothstep(690, 775, y);
      const skirtBand = upperIn * lowerOut;
      const tipProgress = smoothstep(505, 705, y);
      const lateralWave =
        (phys.skirtMid * 9.5 + phys.skirtTip * 14.5 * tipProgress) * skirtBand;
      // Subtle outward cloth flare when swaying
      const sideSign = clamp((x - 416) / 140, -1, 1);
      const flareX = sideSign * Math.abs(phys.skirtTip) * 5.5 * tipProgress * skirtBand;
      px += lateralWave + flareX;
      py += Math.abs(phys.skirtTip) * 2.2 * tipProgress * skirtBand;
    }

    // 2. Chest breathing expansion & subtle shoulder lift (upper torso y < 530)
    const torsoW = smoothstep(540, 320, y);
    const breathDelta = params.breath - 0.5;
    px = 416 + (px - 416) * (1 + breathDelta * 0.012 * torsoW);
    py -= breathDelta * 4.2 * torsoW;

    // 3. Upper-body tilt around waist pivot (y=535)
    const upperBendW = smoothstep(620, 440, y);
    if (upperBendW > 0.001) {
      const radUpper = (params.bodyAngleZ * 0.72 * upperBendW * Math.PI) / 180;
      const cu = Math.cos(radUpper);
      const su = Math.sin(radUpper);
      const rx = px - waist.x;
      const ry = py - waist.y;
      px = rx * cu - ry * su + waist.x + params.bodyAngleX * 1.15 * upperBendW;
      py = rx * su + ry * cu + waist.y;
    }

    // 4. Whole-body subtle lean grounded at feet pivot (y=1210) + pose-switch pop bounce
    const groundW = smoothstep(1215, 650, y);
    const radLower = (params.bodyAngleZ * 0.28 * groundW * Math.PI) / 180;
    const cl = Math.cos(radLower);
    const sl = Math.sin(radLower);
    const fx = (px - feet.x) * popScale;
    const fy = (py - feet.y) * popScale;
    px = fx * cl - fy * sl + feet.x + params.bodyAngleX * 0.45 * groundW;
    py = fx * sl + fy * cl + feet.y + popY * groundW;

    // 5. Smooth 3-tier Neck Bend above white stand collar (y < 286)
    if (includeNeckBend && y < FULL_BODY_ANCHORS.collarBase.y) {
      const collarY = FULL_BODY_ANCHORS.collarBase.y;
      const attachY = FULL_BODY_ANCHORS.headAttach.y;
      const rawT = clamp((collarY - y) / Math.max(1, collarY - attachY), 0, 1);
      const tierW = rawT < 0.5 ? rawT * 0.9 : 0.45 + (rawT - 0.5) * 1.1;
      const w = clamp(tierW, 0, 1);

      const dx = px - this.liveCollarOrigin[0];
      const dy = py - this.liveCollarOrigin[1];
      const neckRad = ((params.angleZ * 0.36 + params.bodyAngleZ * 0.12) * w * Math.PI) / 180;
      const cn = Math.cos(neckRad);
      const sn = Math.sin(neckRad);
      px = dx * cn - dy * sn + this.liveCollarOrigin[0] + params.angleX * 0.22 * w;
      py = dx * sn + dy * cn + this.liveCollarOrigin[1] + params.angleY * 0.16 * w;
    }

    out[0] = px;
    out[1] = py;
  }

  private deformAndUploadFullBody(
    params: Live2DParams,
    phys: Live2DPhysicsOutput,
    popScale: number,
    popY: number,
  ): void {
    const mesh = this.fullBodyMesh;
    const base = mesh.baseXY;
    const dst = mesh.vertexInterleaved;
    for (let i = 0; i < mesh.vertexCount; i += 1) {
      this.evalFullBodyPoint(
        base[i * 2],
        base[i * 2 + 1],
        params,
        phys,
        popScale,
        popY,
        true,
        this.scratchFull,
      );
      dst[i * 4] = this.scratchFull[0];
      dst[i * 4 + 1] = this.scratchFull[1];
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, dst);
  }

  /**
   * 2.5D Head transform in 1024x1024 rig space -> mapped seamlessly onto liveHeadPivotFull
   * in 832x1248 full-body world space (free of diagonal eye shear!).
   */
  private applyHeadToWorld(
    x1024: number,
    y1024: number,
    parallax: number,
    params: Live2DParams,
    headScale: number,
    out: [number, number],
  ): void {
    const hp = this.manifest.anchors.headPivot;
    const fc = this.manifest.anchors.faceCenter;

    const yawRad = (clamp(params.angleX, -24, 24) * Math.PI) / 180;
    const pitchRad = (clamp(params.angleY, -16, 16) * Math.PI) / 180;
    const rollRad = (clamp(params.angleZ + params.bodyAngleZ * 0.45, -18, 18) * Math.PI) / 180;

    const relFaceX = x1024 - fc.x;
    const relFaceY = y1024 - fc.y;
    const yawCompress = 0.88 + 0.12 * Math.cos(yawRad);
    const pitchCompress = 0.92 + 0.08 * Math.cos(pitchRad);
    const arcY = (1 - Math.cos(yawRad)) * 6.5 * (relFaceY / 180);

    const px = fc.x + relFaceX * yawCompress + params.angleX * (0.9 + parallax * 0.65);
    const py = fc.y + relFaceY * pitchCompress + params.angleY * (0.62 + parallax * 0.32) + arcY;

    const rx = (px - hp.x) * headScale;
    const ry = (py - hp.y) * headScale;
    const c = Math.cos(rollRad);
    const s = Math.sin(rollRad);

    out[0] = rx * c - ry * s + this.liveHeadPivotFull[0];
    out[1] = rx * s + ry * c + this.liveHeadPivotFull[1];
  }

  private updateFaceBezierGrid(params: Live2DParams): void {
    this.faceDxGrid.fill(0);
    this.faceDyGrid.fill(0);

    const puff = clamp(params.cheekPuff, 0, 1);
    const jawDrop = clamp(params.mouthOpenY, 0, 1) * 9.5;
    const smileCheek = clamp(params.mouthForm, 0, 1) * 3.5;

    this.faceDxGrid[8] = -puff * 15;
    this.faceDxGrid[9] = -puff * 6;
    this.faceDxGrid[10] = puff * 6;
    this.faceDxGrid[11] = puff * 15;

    this.faceDyGrid[8] = -smileCheek;
    this.faceDyGrid[11] = -smileCheek;

    this.faceDxGrid[12] = -puff * 6;
    this.faceDxGrid[15] = puff * 6;
    this.faceDyGrid[13] = jawDrop;
    this.faceDyGrid[14] = jawDrop;
    this.faceDyGrid[12] = jawDrop * 0.45;
    this.faceDyGrid[15] = jawDrop * 0.45;
  }

  private deformAndUploadHeadPart(
    mesh: CompiledPartMesh,
    params: Live2DParams,
    phys: Live2DPhysicsOutput,
    headScale: number,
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

      if (id === 'neck_shadow') {
        // Map jaw shadow softly onto upper full-body neck cylinder (clipped to full-body Stencil ref=4!)
        const hp = anchors.headPivot;
        const sx = (x - hp.x + params.angleX * 0.7) * headScale * 0.92;
        const sy = (y - hp.y + params.angleY * 0.55 + 14) * headScale * 0.85;
        dst[i * 4] = this.liveHeadPivotFull[0] + sx;
        dst[i * 4 + 1] = this.liveHeadPivotFull[1] + sy;
        continue;
      }

      if (id === 'face_base') {
        evalCubicBezierSurfaceOffset(u, v, this.faceDxGrid, this.faceDyGrid, this.scratch2);
        x += this.scratch2[0];
        y += this.scratch2[1];
      } else if (id === 'back_hair') {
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
        const piv = spec.pivotCanvas;
        const rad = (phys.hatTilt * 2.2 * Math.PI) / 180;
        const dx = x - piv.x;
        const dy = y - piv.y;
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        x = dx * c - dy * s + piv.x;
        y = dx * s + dy * c + piv.y + phys.hatBounceY * 7.5;
      } else if (id === 'earring_R' || id === 'earring_L') {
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
        const browY = id === 'brow_R' ? params.browRY : params.browLY;
        const innerToOuter = id === 'brow_R' ? 1 - u : u;
        const form = params.browForm;
        const curveDy = evalCubicBezier1D(
          innerToOuter,
          -form * 4.5,
          form * 6.0,
          form * 4.2,
          -form * 1.5,
        );
        y += -browY * 14 + curveDy;
      } else if (isEye) {
        const smileLift = params.eyeSmile * 4.6;
        if (id.endsWith('_sclera')) {
          const dy = y - eyeCenter.y;
          const compressedY = eyeCenter.y + dy * lerp(0.08, 1.0, eyeOpen);
          const lowerWeight = smoothstep(0.45, 1.0, v);
          y = compressedY - smileLift * lowerWeight;
        } else if (id.endsWith('_iris')) {
          x += params.eyeBallX * 14.5 + phys.eyeJellyX * 3.2;
          y += params.eyeBallY * 10.5 + phys.eyeJellyY * 2.8;
          const jScale = 1 + clamp(phys.eyeJellyY * 0.04, -0.04, 0.05);
          y = eyeCenter.y + (y - eyeCenter.y) * jScale;
        } else if (id.endsWith('_highlight_main')) {
          x += params.eyeBallX * 14.5 + phys.eyeJellyX * 6.8;
          y += params.eyeBallY * 10.5 + phys.eyeJellyY * 6.2;
        } else if (id.endsWith('_highlight_sub')) {
          x += params.eyeBallX * 14.5 + phys.eyeJellyX * 5.2;
          y += params.eyeBallY * 10.5 + phys.eyeJellyY * 4.8;
        } else if (id.endsWith('_lashes_upper')) {
          const closeShift = (1 - eyeOpen) * 32;
          const outerW = eyeSign < 0 ? 1 - u : u;
          const wingBounce = phys.lashWiggle * 4.2 * smoothstep(0.55, 1.0, outerW);
          const archFlatten = evalCubicBezier1D(u, 0, -4 * (1 - eyeOpen), -4 * (1 - eyeOpen), 0);
          y += closeShift + wingBounce - archFlatten;
        } else if (id.endsWith('_lashes_lower')) {
          y -= smileLift;
        } else if (id.endsWith('_crease')) {
          y += (1 - eyeOpen) * 21;
        } else if (id.endsWith('_closed')) {
          y -= params.eyeSmile * 2.5;
        }
      } else if (id.startsWith('mouth_')) {
        const mc = anchors.mouthCenter;
        const openY = clamp(params.mouthOpenY, 0, 1);
        const form = clamp(params.mouthForm, -1, 1);

        if (id === 'mouth_closed') {
          const cornerU = Math.abs(u * 2 - 1);
          const cornerLift = -form * 7.5 * (cornerU * cornerU);
          x = mc.x + (x - mc.x) * (1 + form * 0.14);
          y += cornerLift;
        } else {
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

      this.applyHeadToWorld(x, y, spec.parallax, params, headScale, this.scratch2);
      dst[i * 4] = this.scratch2[0];
      dst[i * 4 + 1] = this.scratch2[1];
    }

    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, dst);
  }

  private drawMeshTriangles(
    vao: WebGLVertexArrayObject,
    triIbo: WebGLBuffer,
    triIndexCount: number,
    texture: WebGLTexture,
    mode: number,
    opacity: number,
  ): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.uTex, 0);
    gl.uniform1i(this.uMode, mode);
    gl.uniform1f(this.uOpacity, opacity);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triIbo);
    gl.drawElements(gl.TRIANGLES, triIndexCount, gl.UNSIGNED_SHORT, 0);
  }

  private drawMeshWireframe(
    vao: WebGLVertexArrayObject,
    wireIbo: WebGLBuffer,
    wireIndexCount: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ): void {
    const gl = this.gl;
    gl.uniform1i(this.uMode, 2);
    gl.uniform4f(this.uWireColor, r, g, b, a);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireIbo);
    gl.drawElements(gl.LINES, wireIndexCount, gl.UNSIGNED_SHORT, 0);
  }

  render(
    params: Live2DParams,
    phys: Live2DPhysicsOutput,
    opts: HybridRenderOptions,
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

    // Compute distortion-free GPU camera uniforms matching any canvas aspect (9:16 or 16:9)
    const userZoom = clamp(opts.userScalePct / 100, 0.5, 2.4);
    const visH = opts.camera.visibleWorldH / userZoom;
    const halfH = visH * 0.5;
    const halfW = halfH * (cw / ch);
    const camCenterX = FULL_BODY_CANVAS.width * 0.5;
    const camCenterY = opts.camera.focusY - (opts.userOffsetYPct / 100) * visH;

    gl.uniform2f(this.uCamCenter, camCenterX, camCenterY);
    gl.uniform2f(this.uCamHalfSpan, halfW, halfH);

    // 1. Evaluate Unified Full-Body -> Neck -> Head FK anchors ONCE per frame
    this.evalFullBodyPoint(
      FULL_BODY_ANCHORS.collarBase.x,
      FULL_BODY_ANCHORS.collarBase.y,
      params,
      phys,
      opts.posePopScale,
      opts.posePopY,
      false,
      this.liveCollarOrigin,
    );
    this.evalFullBodyPoint(
      FULL_BODY_ANCHORS.headAttach.x + opts.neckOffset.x,
      FULL_BODY_ANCHORS.headAttach.y + opts.neckOffset.y,
      params,
      phys,
      opts.posePopScale,
      opts.posePopY,
      true,
      this.liveHeadPivotFull,
    );

    const headScale = BASE_HEAD_SCALE * clamp(opts.neckOffset.headScalePct / 100, 0.85, 1.15);
    this.updateFaceBezierGrid(params);

    const openEyeROpacity = smoothstep(0.14, 0.28, params.eyeROpen);
    const closedEyeROpacity = 1 - smoothstep(0.14, 0.26, params.eyeROpen);
    const openEyeLOpacity = smoothstep(0.14, 0.28, params.eyeLOpen);
    const closedEyeLOpacity = 1 - smoothstep(0.14, 0.26, params.eyeLOpen);
    const openMouthOpacity = smoothstep(0.05, 0.14, params.mouthOpenY);
    const closedMouthOpacity = 1 - smoothstep(0.04, 0.12, params.mouthOpenY);

    // 2. Draw `back_hair` FIRST (strictly BEHIND the full-body neck & stand collar!)
    const backHairMesh = this.meshById.get('back_hair');
    if (backHairMesh) {
      this.deformAndUploadHeadPart(backHairMesh, params, phys, headScale);
      gl.disable(gl.STENCIL_TEST);
      this.drawMeshTriangles(
        backHairMesh.vao,
        backHairMesh.triIbo,
        backHairMesh.triIndexCount,
        backHairMesh.texture,
        0,
        1.0,
      );
    }

    // 3. Draw Full-Body Neck-Down Pose Mesh (16x36 ArtMesh, writing Stencil ref=4 for neck_shadow!)
    this.deformAndUploadFullBody(params, phys, opts.posePopScale, opts.posePopY);
    const fb = this.fullBodyMesh;
    const isCrossfading =
      opts.prevBodyPose !== null &&
      opts.prevBodyPose !== opts.bodyPose &&
      opts.bodyCrossfadeT < 0.999;

    gl.enable(gl.STENCIL_TEST);
    gl.stencilMask(0xff);
    gl.stencilFunc(gl.ALWAYS, 4, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);

    if (isCrossfading && opts.prevBodyPose) {
      const p = clamp(opts.bodyCrossfadeT, 0, 1);
      this.drawMeshTriangles(
        fb.vao,
        fb.triIbo,
        fb.triIndexCount,
        this.bodyTextures[opts.prevBodyPose],
        1,
        1 - p,
      );
      this.drawMeshTriangles(
        fb.vao,
        fb.triIbo,
        fb.triIndexCount,
        this.bodyTextures[opts.bodyPose],
        1,
        p,
      );
    } else {
      this.drawMeshTriangles(
        fb.vao,
        fb.triIbo,
        fb.triIndexCount,
        this.bodyTextures[opts.bodyPose],
        1,
        1.0,
      );
    }
    gl.disable(gl.STENCIL_TEST);

    // 4. Draw all remaining 34 Live2D head/neck_shadow parts in exact zIndex order
    for (const mesh of this.headMeshes) {
      const { id, stencilRole, stencilRef } = mesh.spec;
      if (id === 'back_hair') continue; // Already drawn behind full body

      let opacity = 1.0;
      if (id === 'eye_R_closed') opacity = closedEyeROpacity;
      else if (id === 'eye_L_closed') opacity = closedEyeLOpacity;
      else if (id.startsWith('eye_R_') && !id.endsWith('_crease')) opacity = openEyeROpacity;
      else if (id.startsWith('eye_L_') && !id.endsWith('_crease')) opacity = openEyeLOpacity;
      else if (id === 'mouth_closed') opacity = closedMouthOpacity;
      else if (id.startsWith('mouth_')) opacity = openMouthOpacity;

      if (opacity <= 0.005) continue;

      this.deformAndUploadHeadPart(mesh, params, phys, headScale);

      if (stencilRole === 'write' && stencilRef > 0) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilMask(0xff);
        gl.stencilFunc(gl.ALWAYS, stencilRef, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        this.drawMeshTriangles(mesh.vao, mesh.triIbo, mesh.triIndexCount, mesh.texture, 1, opacity);
        gl.disable(gl.STENCIL_TEST);
      } else if (stencilRole === 'clip' && stencilRef > 0) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilMask(0x00);
        gl.stencilFunc(gl.EQUAL, stencilRef, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        this.drawMeshTriangles(mesh.vao, mesh.triIbo, mesh.triIndexCount, mesh.texture, 0, opacity);
        gl.disable(gl.STENCIL_TEST);
      } else {
        gl.disable(gl.STENCIL_TEST);
        this.drawMeshTriangles(mesh.vao, mesh.triIbo, mesh.triIndexCount, mesh.texture, 0, opacity);
      }

      // Dynamic Bangs Cast Shadow on Forehead clipped to face_base Stencil ref=5
      if (id === 'face_base') {
        const bangsMesh = this.meshById.get('hair_bangs');
        if (bangsMesh) {
          this.deformAndUploadHeadPart(
            bangsMesh,
            params,
            phys,
            headScale,
            params.angleX * 0.28,
            11 + params.angleY * 0.25,
          );
          gl.enable(gl.STENCIL_TEST);
          gl.stencilMask(0x00);
          gl.stencilFunc(gl.EQUAL, 5, 0xff);
          gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
          this.drawMeshTriangles(
            bangsMesh.vao,
            bangsMesh.triIbo,
            bangsMesh.triIndexCount,
            bangsMesh.texture,
            3,
            0.24,
          );
          gl.disable(gl.STENCIL_TEST);
        }
      }
    }

    // 5. Authentic Anime Conventions over bangs: 透眉 (68%) & 透眼 (28%)
    gl.disable(gl.STENCIL_TEST);
    for (const browId of ['brow_R', 'brow_L']) {
      const browMesh = this.meshById.get(browId);
      if (browMesh) {
        this.drawMeshTriangles(
          browMesh.vao,
          browMesh.triIbo,
          browMesh.triIndexCount,
          browMesh.texture,
          0,
          0.68,
        );
      }
    }

    for (const [lashId, op] of [
      ['eye_R_lashes_upper', openEyeROpacity],
      ['eye_L_lashes_upper', openEyeLOpacity],
    ] as const) {
      if (op > 0.05) {
        const lashMesh = this.meshById.get(lashId);
        if (lashMesh) {
          this.drawMeshTriangles(
            lashMesh.vao,
            lashMesh.triIbo,
            lashMesh.triIndexCount,
            lashMesh.texture,
            0,
            0.28 * op,
          );
        }
      }
    }

    // 6. Optional ArtMesh Wireframe Overlay (full body + 35 head meshes)
    if (opts.showWireframe) {
      gl.disable(gl.STENCIL_TEST);
      this.drawMeshWireframe(fb.vao, fb.wireIbo, fb.wireIndexCount, 0.98, 0.62, 0.78, 0.5);
      for (const mesh of this.headMeshes) {
        const id = mesh.spec.id;
        if (id.endsWith('_closed') && openEyeROpacity > 0.5) continue;
        if (id.startsWith('mouth_') && id !== 'mouth_closed' && openMouthOpacity < 0.1) continue;
        this.drawMeshWireframe(mesh.vao, mesh.wireIbo, mesh.wireIndexCount, 0.32, 0.94, 0.68, 0.58);
      }
    }

    gl.bindVertexArray(null);
  }
}
