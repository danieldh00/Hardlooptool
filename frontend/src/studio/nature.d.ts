interface Tones {
  bark: string
  bark2: string
  leaf: string[]
}
export function tree(c: CanvasRenderingContext2D, kind: 'pine' | 'spruce' | 'leafy' | 'poplar', tones: Tones, seed: number, x: number, y: number, height: number): void
export function grass(c: CanvasRenderingContext2D, W: number, y: number, height: number, shift: number, tones: string[]): void
export function cloud(c: CanvasRenderingContext2D, x: number, y: number, width: number, alpha: number, seed: number): void
