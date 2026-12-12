export interface IllusFrame {
  cap: string;
  svg: string;
}
export interface Illus {
  h: number;
  alt: string;
  frames: IllusFrame[];
}
/** Lesson illustrations, keyed `<concept id>:<section index>`. SVG strings drawn from the lesson text. */
export const ILLUS: Record<string, Illus>;
