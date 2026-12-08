import type { ColormapId } from "../store/workspace-store";
import { buildColormapLUT } from "./colormaps";

const DENSITY_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
layout(location = 1) in float a_val;
uniform vec2 u_center;
uniform vec2 u_scale;
out float v_val;
void main() {
  vec2 ndc = (a_pos - u_center) * u_scale;
  gl_Position = vec4(ndc, 0.0, 1.0);
  v_val = a_val;
}
`;

const DENSITY_FS = `#version 300 es
precision highp float;
in float v_val;
uniform sampler2D u_lut;
uniform float u_min;
uniform float u_max;
out vec4 outColor;
void main() {
  float denom = max(1e-12, u_max - u_min);
  float t = clamp((v_val - u_min) / denom, 0.0, 1.0);
  outColor = texture(u_lut, vec2(t, 0.5));
}
`;

const LINE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
uniform vec2 u_center;
uniform vec2 u_scale;
void main() {
  vec2 ndc = (a_pos - u_center) * u_scale;
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

const LINE_FS = `#version 300 es
precision highp float;
uniform vec4 u_color;
out vec4 outColor;
void main() {
  outColor = u_color;
}
`;

const REGION_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec4 a_color;
uniform vec2 u_center;
uniform vec2 u_scale;
out vec4 v_color;
void main() {
  vec2 ndc = (a_pos - u_center) * u_scale;
  gl_Position = vec4(ndc, 0.0, 1.0);
  v_color = a_color;
}
`;

const REGION_FS = `#version 300 es
precision highp float;
in vec4 v_color;
out vec4 outColor;
void main() {
  outColor = v_color;
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`WebGL shader error: ${info}`);
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`WebGL program link error: ${gl.getProgramInfoLog(prog)}`);
  }
  return prog;
}

export class FemmWebGLRenderer {
  private gl: WebGL2RenderingContext;
  private densityProg: WebGLProgram;
  private lineProg: WebGLProgram;
  private regionProg: WebGLProgram;
  private lutTex: WebGLTexture;

  private densityVao: WebGLVertexArrayObject;
  private densityPosBuf: WebGLBuffer;
  private densityValBuf: WebGLBuffer;
  private densityVertCount = 0;

  private regionVao: WebGLVertexArrayObject;
  private regionPosBuf: WebGLBuffer;
  private regionColorBuf: WebGLBuffer;
  private regionVertCount = 0;

  private meshVao: WebGLVertexArrayObject;
  private meshBuf: WebGLBuffer;
  private meshVertCount = 0;

  private contourVao: WebGLVertexArrayObject;
  private contourBuf: WebGLBuffer;
  private contourVertCount = 0;

  private currentColormap: ColormapId | null = null;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", {
      antialias: true,
      alpha: true,
      premultipliedAlpha: true,
    });
    if (!gl) {
      throw new Error("WebGL2 is not supported in this browser");
    }
    this.gl = gl;
    this.densityProg = createProgram(gl, DENSITY_VS, DENSITY_FS);
    this.lineProg = createProgram(gl, LINE_VS, LINE_FS);
    this.regionProg = createProgram(gl, REGION_VS, REGION_FS);

    this.lutTex = gl.createTexture()!;
    this.setColormap("turbo");

    // Density VAO
    this.densityVao = gl.createVertexArray()!;
    this.densityPosBuf = gl.createBuffer()!;
    this.densityValBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.densityVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.densityPosBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.densityValBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);

    // Mesh VAO
    this.meshVao = gl.createVertexArray()!;
    this.meshBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.meshVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Contour VAO
    this.contourVao = gl.createVertexArray()!;
    this.contourBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.contourVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.contourBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Region Fill VAO
    this.regionVao = gl.createVertexArray()!;
    this.regionPosBuf = gl.createBuffer()!;
    this.regionColorBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.regionVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.regionPosBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.regionColorBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);

    gl.bindVertexArray(null);
  }

  setColormap(id: ColormapId) {
    if (this.currentColormap === id) return;
    this.currentColormap = id;
    const gl = this.gl;
    const lut = buildColormapLUT(id);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  uploadMesh(coords: Float32Array, triangles: Int32Array) {
    const gl = this.gl;
    const nEl = Math.floor(triangles.length / 3);
    const expandedPos = new Float32Array(nEl * 6);
    const wire = new Float32Array(nEl * 12);

    for (let e = 0; e < nEl; e++) {
      const i0 = triangles[e * 3];
      const i1 = triangles[e * 3 + 1];
      const i2 = triangles[e * 3 + 2];
      const x0 = coords[i0 * 2], y0 = coords[i0 * 2 + 1];
      const x1 = coords[i1 * 2], y1 = coords[i1 * 2 + 1];
      const x2 = coords[i2 * 2], y2 = coords[i2 * 2 + 1];

      const p = e * 6;
      expandedPos[p] = x0; expandedPos[p + 1] = y0;
      expandedPos[p + 2] = x1; expandedPos[p + 3] = y1;
      expandedPos[p + 4] = x2; expandedPos[p + 5] = y2;

      const w = e * 12;
      wire[w] = x0; wire[w + 1] = y0; wire[w + 2] = x1; wire[w + 3] = y1;
      wire[w + 4] = x1; wire[w + 5] = y1; wire[w + 6] = x2; wire[w + 7] = y2;
      wire[w + 8] = x2; wire[w + 9] = y2; wire[w + 10] = x0; wire[w + 11] = y0;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, this.densityPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, expandedPos, gl.STATIC_DRAW);
    this.densityVertCount = nEl * 3;

    gl.bindBuffer(gl.ARRAY_BUFFER, this.meshBuf);
    gl.bufferData(gl.ARRAY_BUFFER, wire, gl.STATIC_DRAW);
    this.meshVertCount = nEl * 6;
  }

  uploadFieldValues(values: Float32Array) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.densityValBuf);
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.DYNAMIC_DRAW);
  }

  uploadRegionFills(
    coords: Float32Array,
    triangles: Int32Array,
    regions: Int32Array,
    labelColors: Array<[number, number, number, number]>
  ) {
    const gl = this.gl;
    const nEl = Math.floor(triangles.length / 3);
    const pos = new Float32Array(nEl * 6);
    const col = new Float32Array(nEl * 12);
    let outVerts = 0;

    for (let e = 0; e < nEl; e++) {
      const regIdx = regions[e];
      const rgba = regIdx >= 0 && regIdx < labelColors.length ? labelColors[regIdx] : null;
      if (!rgba || rgba[3] <= 0.001) continue;

      const i0 = triangles[e * 3];
      const i1 = triangles[e * 3 + 1];
      const i2 = triangles[e * 3 + 2];

      const p = outVerts * 2;
      pos[p] = coords[i0 * 2];
      pos[p + 1] = coords[i0 * 2 + 1];
      pos[p + 2] = coords[i1 * 2];
      pos[p + 3] = coords[i1 * 2 + 1];
      pos[p + 4] = coords[i2 * 2];
      pos[p + 5] = coords[i2 * 2 + 1];

      const c = outVerts * 4;
      for (let k = 0; k < 3; k++) {
        col[c + k * 4] = rgba[0];
        col[c + k * 4 + 1] = rgba[1];
        col[c + k * 4 + 2] = rgba[2];
        col[c + k * 4 + 3] = rgba[3];
      }
      outVerts += 3;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, this.regionPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pos.subarray(0, outVerts * 2), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.regionColorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, col.subarray(0, outVerts * 4), gl.STATIC_DRAW);
    this.regionVertCount = outVerts;
  }

  clearRegionFills() {
    this.regionVertCount = 0;
  }

  uploadContours(
    coords: Float32Array,
    triangles: Int32Array,
    potential: Float32Array,
    minV: number,
    maxV: number,
    numLevels: number
  ) {
    const gl = this.gl;
    if (numLevels < 1 || maxV <= minV + 1e-15) {
      this.contourVertCount = 0;
      return;
    }

    const nEl = Math.floor(triangles.length / 3);
    const levels: number[] = [];
    for (let k = 1; k <= numLevels; k++) {
      levels.push(minV + ((maxV - minV) * k) / (numLevels + 1));
    }

    const segs: number[] = [];
    const ptsX = [0, 0];
    const ptsY = [0, 0];

    for (let e = 0; e < nEl; e++) {
      const i0 = triangles[e * 3];
      const i1 = triangles[e * 3 + 1];
      const i2 = triangles[e * 3 + 2];
      const v0 = potential[i0], v1 = potential[i1], v2 = potential[i2];
      const lo = Math.min(v0, v1, v2);
      const hi = Math.max(v0, v1, v2);
      if (hi <= lo) continue;

      const x0 = coords[i0 * 2], y0 = coords[i0 * 2 + 1];
      const x1 = coords[i1 * 2], y1 = coords[i1 * 2 + 1];
      const x2 = coords[i2 * 2], y2 = coords[i2 * 2 + 1];

      for (let li = 0; li < levels.length; li++) {
        const L = levels[li];
        if (L <= lo || L >= hi) continue;

        let count = 0;
        if ((v0 < L) !== (v1 < L)) {
          const t = (L - v0) / (v1 - v0);
          ptsX[count] = x0 + t * (x1 - x0);
          ptsY[count] = y0 + t * (y1 - y0);
          count++;
        }
        if ((v1 < L) !== (v2 < L)) {
          const t = (L - v1) / (v2 - v1);
          ptsX[count] = x1 + t * (x2 - x1);
          ptsY[count] = y1 + t * (y2 - y1);
          count++;
        }
        if (count < 2 && (v2 < L) !== (v0 < L)) {
          const t = (L - v2) / (v0 - v2);
          ptsX[count] = x2 + t * (x0 - x2);
          ptsY[count] = y2 + t * (y0 - y2);
          count++;
        }
        if (count === 2) {
          segs.push(ptsX[0], ptsY[0], ptsX[1], ptsY[1]);
        }
      }
    }

    const arr = new Float32Array(segs);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.contourBuf);
    gl.bufferData(gl.ARRAY_BUFFER, arr, gl.DYNAMIC_DRAW);
    this.contourVertCount = Math.floor(arr.length / 2);
  }

  render(opts: {
    width: number;
    height: number;
    cx: number;
    cy: number;
    zoom: number; // pixels per world unit
    colormap?: ColormapId;
    showRegions?: boolean;
    showDensity: boolean;
    minVal: number;
    maxVal: number;
    showMesh: boolean;
    meshColor: [number, number, number, number];
    showContours: boolean;
    contourColor: [number, number, number, number];
  }) {
    if (opts.colormap) {
      this.setColormap(opts.colormap);
    }
    const gl = this.gl;
    gl.viewport(0, 0, opts.width, opts.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA
    );

    const scaleX = (2 * opts.zoom) / Math.max(1, opts.width);
    const scaleY = (2 * opts.zoom) / Math.max(1, opts.height);

    if (opts.showRegions && this.regionVertCount > 0) {
      gl.useProgram(this.regionProg);
      gl.uniform2f(gl.getUniformLocation(this.regionProg, "u_center"), opts.cx, opts.cy);
      gl.uniform2f(gl.getUniformLocation(this.regionProg, "u_scale"), scaleX, scaleY);
      gl.bindVertexArray(this.regionVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.regionVertCount);
    }

    if (opts.showDensity && this.densityVertCount > 0) {
      gl.useProgram(this.densityProg);
      gl.uniform2f(gl.getUniformLocation(this.densityProg, "u_center"), opts.cx, opts.cy);
      gl.uniform2f(gl.getUniformLocation(this.densityProg, "u_scale"), scaleX, scaleY);
      gl.uniform1f(gl.getUniformLocation(this.densityProg, "u_min"), opts.minVal);
      gl.uniform1f(gl.getUniformLocation(this.densityProg, "u_max"), opts.maxVal);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
      gl.uniform1i(gl.getUniformLocation(this.densityProg, "u_lut"), 0);
      gl.bindVertexArray(this.densityVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.densityVertCount);
    }

    if (opts.showMesh && this.meshVertCount > 0) {
      gl.useProgram(this.lineProg);
      gl.uniform2f(gl.getUniformLocation(this.lineProg, "u_center"), opts.cx, opts.cy);
      gl.uniform2f(gl.getUniformLocation(this.lineProg, "u_scale"), scaleX, scaleY);
      gl.uniform4fv(gl.getUniformLocation(this.lineProg, "u_color"), opts.meshColor);
      gl.bindVertexArray(this.meshVao);
      gl.drawArrays(gl.LINES, 0, this.meshVertCount);
    }

    if (opts.showContours && this.contourVertCount > 0) {
      gl.useProgram(this.lineProg);
      gl.uniform2f(gl.getUniformLocation(this.lineProg, "u_center"), opts.cx, opts.cy);
      gl.uniform2f(gl.getUniformLocation(this.lineProg, "u_scale"), scaleX, scaleY);
      gl.uniform4fv(gl.getUniformLocation(this.lineProg, "u_color"), opts.contourColor);
      gl.bindVertexArray(this.contourVao);
      gl.drawArrays(gl.LINES, 0, this.contourVertCount);
    }

    gl.bindVertexArray(null);
  }

  destroy() {
    const gl = this.gl;
    gl.deleteBuffer(this.densityPosBuf);
    gl.deleteBuffer(this.densityValBuf);
    gl.deleteBuffer(this.regionPosBuf);
    gl.deleteBuffer(this.regionColorBuf);
    gl.deleteBuffer(this.meshBuf);
    gl.deleteBuffer(this.contourBuf);
    gl.deleteVertexArray(this.densityVao);
    gl.deleteVertexArray(this.regionVao);
    gl.deleteVertexArray(this.meshVao);
    gl.deleteVertexArray(this.contourVao);
    gl.deleteTexture(this.lutTex);
    gl.deleteProgram(this.densityProg);
    gl.deleteProgram(this.lineProg);
    gl.deleteProgram(this.regionProg);
  }
}
