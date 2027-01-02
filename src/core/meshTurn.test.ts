import { describe, expect, it } from 'bun:test'
import { FACING_TURN } from './meshSettings'
import {
  atSide,
  atView,
  framing,
  LIGHT,
  nearestView,
  QUESTION_SIDES,
  shownView,
  stepView,
  sunDirection,
  turnBy,
  turnCamera,
  zoomAt,
} from './meshTurn'

const degrees = Math.PI / 180

describe('turning a mesh', () => {
  it('starts at a view with the whole mesh showing', () => {
    expect(atView(1)).toEqual({
      azimuth: 90 * degrees,
      elevation: 0,
      zoom: 1,
      x: 0,
      y: 0,
      view: 1,
    })
  })

  it('turns all the way round, and up and down as far as straight above and below', () => {
    const turned = turnBy(atView(0), 7, 9)
    expect(turned.azimuth).toBeCloseTo(-7)
    expect(turned.elevation).toBeCloseTo(Math.PI / 2)
    expect(turned.view).toBeNull()
    expect(turnBy(turned, 0, -20).elevation).toBeCloseTo(-Math.PI / 2)
  })

  it('takes the camera against the drag, so the mesh follows it', () => {
    // Dragged right: the camera goes left. Dragged down: the camera goes up, to see from above.
    const turned = turnBy(atView(0), 0.5, 0.5)
    expect(turned.azimuth).toBeLessThan(0)
    expect(turned.elevation).toBeGreaterThan(0)
  })

  it('looks from the sides the stills were rendered from', () => {
    const front = turnCamera(atView(0))
    // Rounded, with no -0.
    const whole = (value: number) => Math.round(value) + 0
    expect(front.toCamera.map(whole)).toEqual([0, 0, 1])
    expect(front.right.map(whole)).toEqual([1, 0, 0])
    expect(front.up.map(whole)).toEqual([0, 1, 0])
    const left = turnCamera(atView(1))
    expect(left.toCamera[0]).toBeCloseTo(1)
    expect(left.right[2]).toBeCloseTo(-1)
    // From straight above it is still upright: the front is at the bottom.
    const above = turnCamera(turnBy(atView(0), 0, 9))
    expect(above.up[2]).toBeCloseTo(-1)
  })

  it('zooms where the pointer is, from the whole mesh to six times as close', () => {
    const close = zoomAt(atView(0), 2, 0.25, -0.25)
    expect(close).toMatchObject({ zoom: 2, x: -0.25, y: 0.25, view: 0 })
    expect(zoomAt(close, 100, 0, 0).zoom).toBe(6)
    expect(zoomAt(close, 0.01, 0.5, 0.5)).toMatchObject({ zoom: 1, x: 0, y: 0 })
  })

  it('cannot move the picture past its edges', () => {
    const corner = zoomAt(atView(0), 3, 0.9, 0.9)
    expect(corner.x).toBe(-1)
    expect(corner.y).toBe(-1)
  })

  it('counts from the view nearest a turned mesh', () => {
    const turned = turnBy(atView(0), -80 * degrees, 0.3)
    expect(nearestView(turned)).toBe(1)
    expect(shownView(turned)).toBe(1)
    expect(stepView(turned, 1)).toEqual(atView(2))
    expect(stepView(turned, -1)).toEqual(atView(0))
    // Round the back of the circle.
    expect(nearestView(turnBy(atView(0), 2 * Math.PI + 0.1, 0))).toBe(0)
    expect(stepView(atView(0), -1)).toEqual(atView(3))
  })

  it('frames a mesh as its stills do', () => {
    expect(framing([-1, 0, -2], [1, 2, 2])).toEqual({
      centre: [0, 1, 0],
      size: Math.hypot(2, 2, 4) * 1.05,
    })
  })
})

describe('the light of a mesh', () => {
  const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i]!, 0)
  const lit = (turn: ReturnType<typeof atView>) => {
    const { toCamera, right } = turnCamera(turn)
    const sun = sunDirection(turn)
    return { facing: dot(sun, toCamera), aside: dot(sun, right), up: sun[1] }
  }

  it('looks down on Three-quarter from 45 degrees, from the same side', () => {
    expect(atView(3)).toMatchObject({ azimuth: 35 * degrees, elevation: 45 * degrees, view: 3 })
    expect([0, 1, 2].map((view) => atView(view).elevation)).toEqual([0, 0, 0])
  })

  it('stands the sun high over the left shoulder on every side', () => {
    for (const view of [0, 1, 2]) {
      const { facing, aside, up } = lit(atView(view))
      expect(up).toBeCloseTo(Math.sin(55 * degrees))
      expect(aside).toBeCloseTo(-Math.cos(55 * degrees) * Math.sin(30 * degrees))
      expect(facing).toBeCloseTo(Math.cos(55 * degrees) * Math.cos(30 * degrees))
    }
    expect(lit(atView(3)).up).toBeCloseTo(Math.sin(55 * degrees))
  })

  it('keeps the side facing the person lit from straight below too', () => {
    expect(lit(turnBy(atView(0), 0, -9)).facing).toBeGreaterThan(0.5)
  })

  it('is the light the stills are rendered in', async () => {
    const sheet = await Bun.file('blender/sheet.py').text()
    const number = (name: string) => Number(new RegExp(`^${name} = ([\\d.]+)`, 'm').exec(sheet)![1])
    expect(number('SUN_HEIGHT')).toBe(LIGHT.sunHeight)
    expect(number('SUN_ASIDE')).toBe(LIGHT.sunAside)
    expect(number('FILL_GREY')).toBe(LIGHT.fillGrey)
    expect(number('FILL_STRENGTH')).toBe(LIGHT.fillStrength)
    expect(number('SHEEN')).toBe(LIGHT.sheen)
  })
})

describe('asking which side is the front', () => {
  it('looks level at a side', () => {
    expect(atSide(270)).toEqual({
      azimuth: 270 * degrees,
      elevation: 0,
      zoom: 1,
      x: 0,
      y: 0,
      view: null,
    })
  })

  // The side pressed is the mesh's front, so turning by what the press means must bring it round.
  it('turns the side pressed to face the viewer', () => {
    for (const { degrees: round, facing } of QUESTION_SIDES) {
      const [x, , z] = turnCamera(atSide(round)).toCamera
      const by = FACING_TURN[facing] * degrees
      // Counter-clockwise from above, about the up axis.
      expect(x * Math.cos(by) + z * Math.sin(by)).toBeCloseTo(0, 6)
      expect(-x * Math.sin(by) + z * Math.cos(by)).toBeCloseTo(1, 6)
    }
    expect(QUESTION_SIDES.map((side) => side.name)).toEqual(['Left', 'Back', 'Right'])
  })
})
