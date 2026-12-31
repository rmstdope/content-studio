import type { GlbMesh } from '../../../../core/glb'
import { framing, turnCamera, type Turn } from '../../../../core/meshTurn'

/** A mesh got ready to be turned: its shape, its picture, and the light of the stills. */
export interface LoadedMesh {
  mesh: GlbMesh
  picture: ImageBitmap | null
  /** `light.png` and `view.png`, as `blender/turn_light.py` writes them. */
  light: ImageBitmap
  view: ImageBitmap
}

/** Draws a mesh on a canvas as it is turned. */
export interface TurnRenderer {
  /** Takes the mesh to draw; the one already taken is kept. */
  show(loaded: LoadedMesh): void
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
  facing = transpose(camera) * normal;
  place = uv;
  vec2 onSquare = at.xy / (size * 0.5) * zoom + vec2(pan.x, -pan.y) * 2.0;
  gl_Position = vec4(onSquare, -at.z / size, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;
in vec3 facing;
in vec2 place;
uniform sampler2D picture;
uniform sampler2D light;
uniform sampler2D view;
uniform vec3 colour;
out vec4 pixel;
vec3 shown(vec3 linear) {
  vec3 at = sqrt(clamp(linear, 0.0, 1.0)) * 32.0;
  float low = floor(at.b);
  float high = min(low + 1.0, 32.0);
  vec2 cell = vec2((at.r + 0.5) / 1089.0, (at.g + 0.5) / 33.0);
  vec3 a = texture(view, cell + vec2(low / 33.0, 0.0)).rgb;
  vec3 b = texture(view, cell + vec2(high / 33.0, 0.0)).rgb;
  return mix(a, b, at.b - low);
}
void main() {
  vec3 n = normalize(facing);
  if (!gl_FrontFacing) n = -n;
  vec2 ball = vec2(n.x * 0.49 + 0.5, 0.5 - n.y * 0.49);
  vec3 share = texture(light, vec2(ball.x * 0.5, ball.y)).rgb;
  vec3 added = texture(light, vec2(ball.x * 0.5 + 0.5, ball.y)).rgb;
  vec3 albedo = texture(picture, place).rgb * colour;
  pixel = vec4(shown(albedo * share + added), 1.0);
}`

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

  /**
   * A picture on a unit of its own, or plain white without one. `srgb` pictures are read as
   * linear light; `repeats` is for a mesh's own picture, which its corners may reach past.
   */
  const texture = (unit: number, image: ImageBitmap | null, srgb: boolean, repeats = false) => {
    const made = gl.createTexture()
    textures.push(made)
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, made)
    const format = srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8
    if (image) gl.texImage2D(gl.TEXTURE_2D, 0, format, gl.RGBA, gl.UNSIGNED_BYTE, image)
    else {
      const white = new Uint8Array([255, 255, 255, 255])
      gl.texImage2D(gl.TEXTURE_2D, 0, format, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, white)
    }
    const wrap = repeats ? gl.REPEAT : gl.CLAMP_TO_EDGE
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
    const smaller = repeats ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smaller)
    if (repeats) gl.generateMipmap(gl.TEXTURE_2D)
  }

  const attribute = (name: string, data: Float32Array, width: number) => {
    const buffer = gl.createBuffer()
    buffers.push(buffer)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    const at = gl.getAttribLocation(program, name)
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, width, gl.FLOAT, false, 0, 0)
  }

  return {
    show(loaded) {
      if (loaded === current) return
      clear()
      array = gl.createVertexArray()
      gl.bindVertexArray(array)
      attribute('position', loaded.mesh.positions, 3)
      attribute('normal', loaded.mesh.normals, 3)
      attribute('uv', loaded.mesh.uvs, 2)
      const indices = gl.createBuffer()
      buffers.push(indices)
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, loaded.mesh.indices, gl.STATIC_DRAW)
      texture(0, loaded.picture, true, true)
      texture(1, loaded.light, true)
      texture(2, loaded.view, false)
      current = loaded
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
      gl.uniform1i(uniform('light'), 1)
      gl.uniform1i(uniform('view'), 2)
      gl.bindVertexArray(array)
      gl.drawElements(gl.TRIANGLES, current.mesh.indices.length, gl.UNSIGNED_INT, 0)
    },
    dispose() {
      clear()
      gl.deleteProgram(program)
    },
  }
}
