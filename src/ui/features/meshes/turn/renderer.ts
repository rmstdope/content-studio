import type { GlbMesh } from '../../../../core/glb'
import { LIGHT, framing, sunDirection, turnCamera, type Turn } from '../../../../core/meshTurn'

/** A mesh got ready to be turned: its shape and its picture. */
export interface LoadedMesh {
  mesh: GlbMesh
  picture: ImageBitmap | null
}

/** Draws a mesh on a canvas as it is turned. */
export interface TurnRenderer {
  /** Takes the mesh to draw; the one already taken is kept. */
  show(loaded: LoadedMesh): void
  /** Puts the corners of the mesh shown where it has moved to, with the ways they face. */
  move(positions: Float32Array, normals: Float32Array): void
  draw(turn: Turn): void
  dispose(): void
}

/** The grey behind a mesh in its stills. */
const GREY = 188 / 255

const VERTEX = `#version 300 es
in vec3 position;
in vec3 normal;
in vec2 uv;
uniform mat3 camera;
uniform vec3 centre;
uniform float size;
uniform float zoom;
uniform vec2 pan;
out vec3 facing;
out vec2 place;
void main() {
  vec3 at = transpose(camera) * (position - centre);
  facing = normal;
  place = uv;
  vec2 onSquare = at.xy / (size * 0.5) * zoom + vec2(pan.x, -pan.y) * 2.0;
  gl_Position = vec4(onSquare, -at.z / size, 1.0);
}`

// The light of the stills (`LIGHT`, and `blender/sheet.py`), in the mesh's own axes.
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 facing;
in vec2 place;
uniform sampler2D picture;
uniform vec3 colour;
uniform vec3 sun;
uniform float fill;
uniform float sheen;
out vec4 pixel;
vec3 stored(vec3 linear) {
  vec3 c = clamp(linear, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
void main() {
  vec3 n = normalize(facing);
  if (!gl_FrontFacing) n = -n;
  vec3 albedo = texture(picture, place).rgb * colour;
  pixel = vec4(stored(albedo * (fill + max(dot(n, sun), 0.0)) + sheen), 1.0);
}`

/** A stored grey as linear light. */
const linear = (value: number) => ((value + 0.055) / 1.055) ** 2.4

/** A renderer on the canvas; throws when the browser cannot draw there. */
export function createTurnRenderer(canvas: HTMLCanvasElement): TurnRenderer {
  const context = canvas.getContext('webgl2', { antialias: true })
  if (!context) throw new Error('no WebGL2')
  const gl = context

  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'the shaders did not link')
  }
  const uniform = (name: string) => gl.getUniformLocation(program, name)

  let current: LoadedMesh | null = null
  let buffers: WebGLBuffer[] = []
  // The buffers a moving mesh is written to again.
  const moving: { position?: WebGLBuffer; normal?: WebGLBuffer } = {}
  let textures: WebGLTexture[] = []
  let array: WebGLVertexArrayObject | null = null

  const clear = () => {
    buffers.forEach((b) => gl.deleteBuffer(b))
    textures.forEach((t) => gl.deleteTexture(t))
    gl.deleteVertexArray(array)
    buffers = []
    textures = []
    current = null
  }

  /** A mesh's picture, or plain white without one. */
  const texture = (image: ImageBitmap | null) => {
    const made = gl.createTexture()
    textures.push(made)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, made)
    // Read as linear light.
    const format = gl.SRGB8_ALPHA8
    if (image) gl.texImage2D(gl.TEXTURE_2D, 0, format, gl.RGBA, gl.UNSIGNED_BYTE, image)
    else {
      const white = new Uint8Array([255, 255, 255, 255])
      gl.texImage2D(gl.TEXTURE_2D, 0, format, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, white)
    }
    // A mesh's corners may reach past its picture.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.generateMipmap(gl.TEXTURE_2D)
  }

  const attribute = (name: string, data: Float32Array, width: number) => {
    const buffer = gl.createBuffer()
    buffers.push(buffer)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    const at = gl.getAttribLocation(program, name)
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, width, gl.FLOAT, false, 0, 0)
    return buffer
  }

  return {
    show(loaded) {
      if (loaded === current) return
      clear()
      array = gl.createVertexArray()
      gl.bindVertexArray(array)
      moving.position = attribute('position', loaded.mesh.positions, 3)
      moving.normal = attribute('normal', loaded.mesh.normals, 3)
      attribute('uv', loaded.mesh.uvs, 2)
      const indices = gl.createBuffer()
      buffers.push(indices)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, loaded.mesh.indices, gl.STATIC_DRAW)
      texture(loaded.picture)
      current = loaded
    },
    move(positions, normals) {
      if (!current || !moving.position || !moving.normal) return
      gl.bindBuffer(gl.ARRAY_BUFFER, moving.position)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, positions)
      gl.bindBuffer(gl.ARRAY_BUFFER, moving.normal)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, normals)
    },
    draw(turn) {
      if (!current) return
      const side = Math.round(canvas.clientWidth * window.devicePixelRatio) || 512
      if (canvas.width !== side) canvas.width = canvas.height = side
      gl.viewport(0, 0, side, side)
      gl.clearColor(GREY, GREY, GREY, 1)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.enable(gl.DEPTH_TEST)
      gl.useProgram(program)
      const { right, up, toCamera } = turnCamera(turn)
      const { centre, size } = framing(current.mesh.min, current.mesh.max)
      gl.uniformMatrix3fv(uniform('camera'), false, [...right, ...up, ...toCamera])
      gl.uniform3fv(uniform('centre'), centre)
      gl.uniform1f(uniform('size'), size)
      gl.uniform1f(uniform('zoom'), turn.zoom)
      gl.uniform2f(uniform('pan'), turn.x, turn.y)
      gl.uniform3fv(uniform('colour'), current.mesh.colour)
      gl.uniform1i(uniform('picture'), 0)
      gl.uniform3fv(uniform('sun'), sunDirection(turn))
      gl.uniform1f(uniform('fill'), linear(LIGHT.fillGrey) * LIGHT.fillStrength)
      gl.uniform1f(uniform('sheen'), LIGHT.sheen)
      gl.bindVertexArray(array)
      gl.drawElements(gl.TRIANGLES, current.mesh.indices.length, gl.UNSIGNED_INT, 0)
    },
    dispose() {
      clear()
      gl.deleteProgram(program)
    },
  }
}
