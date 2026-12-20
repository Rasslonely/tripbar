import { Composition } from "remotion";
import { TripbarUserflow } from "./TripbarUserflow";
import { TOTAL_FRAMES, VIDEO_FPS, VIDEO_H, VIDEO_W } from "./theme";

export function RemotionRoot() {
  return (
    <Composition
      id="TripbarUserflow"
      component={TripbarUserflow}
      durationInFrames={TOTAL_FRAMES}
      fps={VIDEO_FPS}
      width={VIDEO_W}
      height={VIDEO_H}
    />
  );
}
