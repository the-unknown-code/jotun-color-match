// A Float32Array is sent as an array of vec4.
export type Uniforms = Record<string, number | number[] | Float32Array>

export function createProgram(gl: WebGL2RenderingContext, vertexShader: string, fragmentShader: string) {
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertexShader],
    [gl.FRAGMENT_SHADER, fragmentShader],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, `#version 300 es\nprecision highp float;\n${source}`)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    const logs = gl.getAttachedShaders(program)?.map((shader) => gl.getShaderInfoLog(shader))
    throw new Error(`Shader failed: ${gl.getProgramInfoLog(program)} ${logs?.join(' ')}`)
  }

  const locations = new Map<string, WebGLUniformLocation | null>()
  const locate = (name: string) => {
    if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name))
    return locations.get(name)!
  }

  return {
    use(uniforms: Uniforms) {
      gl.useProgram(program)
      for (const [name, value] of Object.entries(uniforms)) {
        const location = locate(name)
        if (typeof value === 'number') gl.uniform1f(location, value)
        else if (value instanceof Float32Array) gl.uniform4fv(location, value)
        else if (value.length === 2) gl.uniform2fv(location, value)
        else if (value.length === 3) gl.uniform3fv(location, value)
        else if (value.length === 4) gl.uniform4fv(location, value)
        else gl.uniformMatrix4fv(location, false, value)
      }
    },
    // Tell a sampler which texture unit to read.
    sampler(name: string, unit: number) {
      gl.useProgram(program)
      gl.uniform1i(locate(name), unit)
    },
    dispose: () => gl.deleteProgram(program),
  }
}

// Interleaved float attributes, bound to locations 0, 1, 2… in order.
export function createVertices(gl: WebGL2RenderingContext, sizes: number[]) {
  const array = gl.createVertexArray()
  const buffer = gl.createBuffer()
  const stride = sizes.reduce((sum, size) => sum + size, 0) * 4
  gl.bindVertexArray(array)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  let offset = 0
  sizes.forEach((size, location) => {
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset)
    offset += size * 4
  })
  return {
    upload(data: Float32Array) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    },
    draw(count: number, mode: number = gl.POINTS) {
      gl.bindVertexArray(array)
      gl.drawArrays(mode, 0, count)
    },
    dispose() {
      gl.deleteVertexArray(array)
      gl.deleteBuffer(buffer)
    },
  }
}
