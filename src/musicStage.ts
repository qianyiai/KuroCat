import './musicStage.css';
import { singFrame, type Sample, type Singer } from './musicMode';

export interface CatRig { setSinging(singer: Singer | null): void }

// One caption lane and one active rig per window. Sample inside the engine's own
// FPS-capped update, so idle pages never start an extra animation loop.
export class MusicStage {
  private target: CatRig | null = null;
  private readonly bubble = document.getElementById('lyric-bubble')!;
  private readonly caption = document.getElementById('lyric-text')!;
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly sample: () => Sample;
  private readonly layout: () => void;
  private readonly onChange: () => void;

  constructor(sample: () => Sample, layout: () => void, onChange: () => void) {
    this.sample = sample;
    this.layout = layout;
    this.onChange = onChange;
  }

  get active(): boolean { return this.target !== null; }
  get visible(): boolean { return !this.bubble.hidden; }

  private frame: Singer = () => {
    const frame = singFrame(this.sample());
    if (this.reduced.matches) {
      frame.pose = { ...frame.pose, sway: 0, nod: 0, roll: 0, flick: 0 };
    }
    return frame;
  };

  update(target: CatRig | null, caption: string): void {
    if (this.target !== target) {
      this.target?.setSinging(null);
      this.target = target;
      target?.setSinging(this.frame);
      this.onChange();
    }
    const text = target ? caption : '';
    if (this.caption.textContent === text) return;
    this.caption.textContent = text;
    this.bubble.hidden = !text;
    this.layout();
  }
}
