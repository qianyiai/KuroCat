export const GROUND_POUND_DURATION_SEC = 2.72;
export const GROUND_POUND_SLAM_TIMES_SEC = [0.58, 1.34, 2.10] as const;

export interface GroundPoundPose {
  active: boolean;
  /** Whole-body vertical jump, including a smaller post-impact rebound (0..1). */
  hop: number;
  /** Front-paw raise; drops quickly to zero at the exact impact time (0..1). */
  pawLift: number;
  /** Short downward compression after contact (0..1). */
  impact: number;
}

const REST_POSE: GroundPoundPose = { active: false, hop: 0, pawLift: 0, impact: 0 };
const WINDUP_SEC = 0.46;

function smooth01(value: number): number {
  const u = Math.max(0, Math.min(1, value));
  return u * u * (3 - 2 * u);
}

/** Shared deterministic choreography keeps the 2D, 3D and OBS versions in lockstep. */
export function sampleGroundPound(elapsedSec: number): GroundPoundPose {
  if (!Number.isFinite(elapsedSec) || elapsedSec < 0 || elapsedSec >= GROUND_POUND_DURATION_SEC) {
    return REST_POSE;
  }

  let hop = 0;
  let pawLift = 0;
  let impact = 0;

  for (const slamAt of GROUND_POUND_SLAM_TIMES_SEC) {
    const sinceSlam = elapsedSec - slamAt;
    if (sinceSlam >= 0 && sinceSlam < 0.20) {
      const fade = 1 - sinceSlam / 0.20;
      impact = Math.max(impact, fade * fade);
      hop = Math.max(hop, Math.sin((sinceSlam / 0.20) * Math.PI) * 0.22);
    }

    const local = elapsedSec - (slamAt - WINDUP_SEC);
    if (local < 0 || local > WINDUP_SEC) continue;

    // A tiny crouch, a buoyant hop, then a deliberately fast two-paw strike.
    if (local < 0.12) {
      impact = Math.max(impact, Math.sin((local / 0.12) * Math.PI) * 0.28);
    }
    if (local >= 0.10) {
      hop = Math.max(hop, Math.sin(((local - 0.10) / (WINDUP_SEC - 0.10)) * Math.PI));
    }
    pawLift = Math.max(
      pawLift,
      local < 0.30
        ? smooth01(local / 0.30)
        : Math.max(0, 1 - ((local - 0.30) / (WINDUP_SEC - 0.30)) ** 2),
    );
  }

  return { active: true, hop, pawLift, impact };
}
